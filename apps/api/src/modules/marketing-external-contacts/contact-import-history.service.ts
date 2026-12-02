import { Injectable } from '@nestjs/common';
import type { ImportDetailView, ImportListQuery, ImportReviewBody, ImportSummaryView } from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { ExternalContactError } from './external-contact-errors';
import { toImportDetail, toImportSummary } from './import-views';

/**
 * M5.2-S2 (D-MKT-57/58) — History of imports and ADMIN review of the evidence. The history keeps counters and structured codes only
 * (no file, no personal values). The whole team sees the summaries; row-level codes only the owner and ADMIN.
 * La aprobación de evidencia por ADMIN autoriza PEDIR confirmación; no es consentimiento comercial.
 */
@Injectable()
export class ContactImportHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: RateLimiterService,
    private readonly audit: MarketingAudit,
  ) {}

  async list(ctx: MarketingContext, query: ImportListQuery): Promise<{ items: ImportSummaryView[]; page: number; limit: number; total: number }> {
    await this.limiter.enforce(RATE_RULES.IMPORT_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    const where = {
      tenantId: ctx.tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.review ? { evidenceReviewStatus: query.review } : {}),
      ...(query.owner === 'mine' ? { createdByUserId: ctx.userId } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.contactImport.findMany({ where, orderBy: [{ createdAt: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.contactImport.count({ where }),
    ]);
    return { items: rows.map((r) => toImportSummary(r, ctx)), page: query.page, limit: query.limit, total };
  }

  async get(ctx: MarketingContext, id: string): Promise<ImportDetailView> {
    await this.limiter.enforce(RATE_RULES.IMPORT_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    const row = await this.prisma.contactImport.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!row) throw new ExternalContactError('IMPORT_NOT_FOUND');
    return toImportDetail(row, ctx);
  }

  /** ADMIN only. One decision per import; it cannot be changed afterwards (trigger). Covers exactly the contacts of that import. */
  async review(ctx: MarketingContext, id: string, body: ImportReviewBody): Promise<ImportDetailView> {
    if (ctx.role !== 'ADMIN') throw new ExternalContactError('FORBIDDEN_ROLE');
    await this.limiter.enforce(RATE_RULES.IMPORT_REVIEW, { tenantId: ctx.tenantId, subject: ctx.userId });
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contactImport.findFirst({ where: { id, tenantId: ctx.tenantId } });
      if (!row) throw new ExternalContactError('IMPORT_NOT_FOUND');
      if (row.evidenceReviewStatus === 'NOT_REQUIRED') throw new ExternalContactError('IMPORT_NOT_REVIEWABLE');
      if (row.evidenceReviewStatus !== 'PENDING') throw new ExternalContactError('IMPORT_ALREADY_REVIEWED');
      // The evidence covers the rows that were actually imported: the import must be finished.
      if (row.status !== 'COMPLETED' && row.status !== 'PARTIAL') throw new ExternalContactError('IMPORT_NOT_REVIEWABLE');
      const res = await tx.contactImport.updateMany({
        where: { id, tenantId: ctx.tenantId, evidenceReviewStatus: 'PENDING' },
        data: {
          evidenceReviewStatus: body.decision,
          reviewedAt: new Date(),
          reviewedByUserId: ctx.userId,
          reviewedByRole: 'ADMIN',
          reviewReasonCode: body.decision === 'REJECTED' ? (body.reasonCode ?? 'NOT_VERIFIABLE') : null,
        },
      });
      if (res.count !== 1) throw new ExternalContactError('IMPORT_ALREADY_REVIEWED');
      await this.audit.record(ctx, { action: 'MARKETING_IMPORT_EVIDENCE_REVIEWED', entityType: 'ContactImport', entityId: id, metadata: { decision: body.decision } }, tx);
      const fresh = await tx.contactImport.findFirst({ where: { id, tenantId: ctx.tenantId } });
      return toImportDetail(fresh as NonNullable<typeof fresh>, ctx);
    });
  }
}
