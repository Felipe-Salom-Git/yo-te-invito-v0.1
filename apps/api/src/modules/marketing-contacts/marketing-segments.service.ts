import { Injectable } from '@nestjs/common';
import { Prisma, type MarketingSegment } from '@prisma/client';
import {
  MARKETING_SEGMENTS_MAX_PER_TENANT,
  SEGMENT_FILTERS_VERSION,
  activeFilterKeys,
  segmentFiltersSchema,
  segmentNameKey,
  type ContactFilters,
  type CreateSegmentBody,
  type SegmentListResponse,
  type SegmentPreview,
  type SegmentView,
  type UpdateSegmentBody,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { MarketingAudit } from './marketing-audit';
import { MarketingContactsError } from './marketing-contacts.errors';
import { MarketingContactsService } from './marketing-contacts.service';

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/**
 * M4-S4 (D-MKT-33, D-MKT-35) — Saved segments: SHARED inside the tenant and DYNAMIC (only filters are stored; counts are computed
 * on demand and never persisted).
 *
 * Permissions (also enforced here, not only in the UI): everybody of the Marketing area reads and uses every segment of its
 * tenant; ADMIN edits/deletes any; MARKETING only the ones it created. Deletion is logical. Every write and its audit entry share
 * ONE transaction: if the audit fails, the write is rolled back. The creator reference is `SET NULL` with a role/name snapshot, so
 * suspending, revoking or deleting a Marketing account never removes or blocks a shared segment.
 */
@Injectable()
export class MarketingSegmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly contacts: MarketingContactsService,
  ) {}

  private toView(ctx: MarketingContext, s: MarketingSegment): SegmentView {
    const parsed = segmentFiltersSchema.safeParse(s.filters);
    return {
      id: s.id,
      name: s.name,
      description: s.description,
      filtersVersion: s.filtersVersion,
      filters: parsed.success ? parsed.data : null,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
      createdBy: { role: s.createdByRole === 'ADMIN' ? 'ADMIN' : 'MARKETING', name: s.createdByName, isYou: s.createdByUserId === ctx.userId },
      canEdit: this.canModify(ctx, s),
    };
  }

  private canModify(ctx: MarketingContext, s: Pick<MarketingSegment, 'createdByUserId'>): boolean {
    return ctx.role === 'ADMIN' || (ctx.role === 'MARKETING' && s.createdByUserId !== null && s.createdByUserId === ctx.userId);
  }

  private async findActive(ctx: MarketingContext, id: string, db: Pick<PrismaService, 'marketingSegment'> = this.prisma): Promise<MarketingSegment> {
    const row = await db.marketingSegment.findFirst({ where: { id, tenantId: ctx.tenantId, deletedAt: null } });
    if (!row) throw new MarketingContactsError('SEGMENT_NOT_FOUND');
    return row;
  }

  async list(ctx: MarketingContext): Promise<SegmentListResponse> {
    const rows = await this.prisma.marketingSegment.findMany({
      where: { tenantId: ctx.tenantId, deletedAt: null },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      take: MARKETING_SEGMENTS_MAX_PER_TENANT,
    });
    return { items: rows.map((r) => this.toView(ctx, r)) };
  }

  async get(ctx: MarketingContext, id: string): Promise<SegmentView> {
    return this.toView(ctx, await this.findActive(ctx, id));
  }

  /** Validated filters of a segment, ready to be used by listings and recipients. */
  async filtersOf(ctx: MarketingContext, id: string): Promise<ContactFilters> {
    const row = await this.findActive(ctx, id);
    const parsed = segmentFiltersSchema.safeParse(row.filters);
    if (!parsed.success) throw new MarketingContactsError('SEGMENT_INVALID');
    return parsed.data;
  }

  async create(ctx: MarketingContext, body: CreateSegmentBody): Promise<SegmentView> {
    const name = body.name.trim();
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const active = await tx.marketingSegment.count({ where: { tenantId: ctx.tenantId, deletedAt: null } });
        if (active >= MARKETING_SEGMENTS_MAX_PER_TENANT) throw new MarketingContactsError('SEGMENT_LIMIT');
        const row = await tx.marketingSegment.create({
          data: {
            tenantId: ctx.tenantId,
            name,
            activeNameKey: segmentNameKey(name),
            description: body.description?.trim() || null,
            filtersVersion: SEGMENT_FILTERS_VERSION,
            filters: body.filters as Prisma.InputJsonObject,
            createdByUserId: ctx.userId,
            createdByRole: ctx.role,
            createdByName: `${ctx.firstName} ${ctx.lastName}`.trim().slice(0, 120) || null,
            updatedByUserId: ctx.userId,
          },
        });
        await this.audit.record(
          ctx,
          { action: 'MARKETING_SEGMENT_CREATED', entityType: 'MarketingSegment', entityId: row.id, metadata: { segmentId: row.id, role: ctx.role, filterKeys: activeFilterKeys(body.filters) } },
          tx,
        );
        return row;
      });
      return this.toView(ctx, created);
    } catch (e) {
      if (isUniqueViolation(e)) throw new MarketingContactsError('SEGMENT_NAME_TAKEN');
      throw e;
    }
  }

  async update(ctx: MarketingContext, id: string, body: UpdateSegmentBody): Promise<SegmentView> {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        const current = await this.findActive(ctx, id, tx);
        if (!this.canModify(ctx, current)) throw new MarketingContactsError('SEGMENT_FORBIDDEN');
        const data: Prisma.MarketingSegmentUncheckedUpdateManyInput = { updatedByUserId: ctx.userId };
        if (body.name !== undefined) {
          data.name = body.name.trim();
          data.activeNameKey = segmentNameKey(body.name);
        }
        if (body.description !== undefined) data.description = body.description === null ? null : body.description.trim() || null;
        if (body.filters !== undefined) {
          data.filters = body.filters as Prisma.InputJsonObject;
          data.filtersVersion = SEGMENT_FILTERS_VERSION;
        }
        // `deletedAt: null` in the condition: a segment deleted meanwhile is never resurrected by an update.
        const res = await tx.marketingSegment.updateMany({ where: { id, tenantId: ctx.tenantId, deletedAt: null }, data });
        if (res.count !== 1) throw new MarketingContactsError('SEGMENT_NOT_FOUND');
        const row = await this.findActive(ctx, id, tx);
        // Names of the changed FIELDS only (never their values).
        const changed = (['name', 'description', 'filters'] as const).filter((k) => body[k] !== undefined) as string[];
        await this.audit.record(
          ctx,
          {
            action: 'MARKETING_SEGMENT_UPDATED',
            entityType: 'MarketingSegment',
            entityId: id,
            metadata: { segmentId: id, role: ctx.role, changed },
          },
          tx,
        );
        return row;
      });
      return this.toView(ctx, updated);
    } catch (e) {
      if (isUniqueViolation(e)) throw new MarketingContactsError('SEGMENT_NAME_TAKEN');
      throw e;
    }
  }

  /** Logical deletion: the name is released and the row stays for traceability. */
  async remove(ctx: MarketingContext, id: string): Promise<{ deleted: true }> {
    await this.prisma.$transaction(async (tx) => {
      const current = await this.findActive(ctx, id, tx);
      if (!this.canModify(ctx, current)) throw new MarketingContactsError('SEGMENT_FORBIDDEN');
      const res = await tx.marketingSegment.updateMany({
        where: { id, tenantId: ctx.tenantId, deletedAt: null },
        data: { deletedAt: new Date(), deletedByUserId: ctx.userId, activeNameKey: null },
      });
      if (res.count !== 1) throw new MarketingContactsError('SEGMENT_NOT_FOUND');
      await this.audit.record(ctx, { action: 'MARKETING_SEGMENT_DELETED', entityType: 'MarketingSegment', entityId: id, metadata: { segmentId: id, role: ctx.role } }, tx);
    });
    return { deleted: true };
  }

  /** Counts of the segment RIGHT NOW (dynamic). Incomplete calculations are reported, never replaced by zero. */
  async preview(ctx: MarketingContext, id: string, referenceDate?: Date): Promise<SegmentPreview> {
    const filters = await this.filtersOf(ctx, id);
    const order = { sort: 'createdAt', direction: 'desc' } as const;
    const matching = await this.contacts.resolve(ctx.tenantId, filters, order, 0, 0, referenceDate);
    const generatedAt = (referenceDate ?? new Date()).toISOString();
    if (!matching.complete) {
      return { segmentId: id, generatedAt, calculation: { complete: false, reason: matching.reason, limit: matching.limit }, matching: null, eligibleEmail: null };
    }
    // Eligible ⊆ matching. A segment that already asks for «not eligible» has, by definition, no eligible contact.
    if (filters.eligibleEmail === false) {
      return { segmentId: id, generatedAt, calculation: { complete: true }, matching: matching.total, eligibleEmail: 0 };
    }
    const eligible = await this.contacts.resolve(ctx.tenantId, { ...filters, eligibleEmail: true }, order, 0, 0, referenceDate);
    if (!eligible.complete) {
      return { segmentId: id, generatedAt, calculation: { complete: false, reason: eligible.reason, limit: eligible.limit }, matching: matching.total, eligibleEmail: null };
    }
    return { segmentId: id, generatedAt, calculation: { complete: true }, matching: matching.total, eligibleEmail: eligible.total };
  }
}
