import { Injectable } from '@nestjs/common';
import type { CampaignMetrics } from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { MarketingCampaignsService } from './marketing-campaigns.service';

export interface RecipientRowView {
  id: string;
  /** Masked e-mail (never the full address). */
  target: string;
  status: string;
  skipReason: string | null;
  failureCode: string | null;
  lastResult: string | null;
  attempts: number;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  sentAt: string | null;
  resendCount: number;
  unsubscribed: boolean;
}

/**
 * M5-S5 — Operational metrics, ONLY from verifiable data of the recipients table: expected, eligible, excluded, pending,
 * processed, ACCEPTED BY SMTP (not «delivered»), failed, uncertain, skipped, cancelled, retries and unsubscribes through the link.
 * There are no opens, clicks, conversions or deliverability figures (M7). Métricas operativas con datos verificables.
 */
@Injectable()
export class CampaignMetricsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: RateLimiterService,
    private readonly campaigns: MarketingCampaignsService,
  ) {}

  async metrics(ctx: MarketingContext, campaignId: string): Promise<CampaignMetrics> {
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    const c = await this.campaigns.require(ctx, campaignId);
    const rows = await this.prisma.marketingCampaignRecipient.findMany({ where: { tenantId: ctx.tenantId, campaignId }, take: 5001 });
    const n = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).length;
    const waiting = (r: (typeof rows)[number]) => r.status === 'PENDING' || r.status === 'SENDING' || (r.status === 'UNCERTAIN' && r.nextAttemptAt !== null);
    return {
      expected: c.matchingCount,
      eligible: c.eligibleCount,
      excluded: c.excludedCount,
      pending: n(waiting),
      processed: n((r) => !waiting(r)),
      smtpAccepted: n((r) => r.status === 'SENT'),
      failed: n((r) => r.status === 'FAILED'),
      uncertain: n((r) => r.status === 'UNCERTAIN' && r.nextAttemptAt === null),
      skipped: n((r) => r.status === 'SKIPPED'),
      cancelled: n((r) => r.status === 'CANCELLED'),
      retries: rows.reduce((sum, r) => sum + Math.max(0, r.attempts - 1), 0),
      unsubscribed: n((r) => r.unsubscribedAt !== null),
      note: 'SMTP_ACCEPTED_IS_NOT_DELIVERY',
    };
  }

  async recipients(ctx: MarketingContext, campaignId: string, q: { status?: string; page: number; limit: number }) {
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    await this.campaigns.require(ctx, campaignId);
    const where = { tenantId: ctx.tenantId, campaignId, ...(q.status ? { status: q.status as never } : {}) };
    const [total, rows] = await Promise.all([
      this.prisma.marketingCampaignRecipient.count({ where }),
      this.prisma.marketingCampaignRecipient.findMany({ where, orderBy: { createdAt: 'asc' }, skip: (q.page - 1) * q.limit, take: q.limit }),
    ]);
    const iso = (d: Date | null) => (d ? d.toISOString() : null);
    const items: RecipientRowView[] = rows.map((r) => ({
      id: r.id,
      target: r.targetHint,
      status: r.status,
      skipReason: r.skipReason,
      failureCode: r.failureCode,
      lastResult: r.lastResult,
      attempts: r.attempts,
      lastAttemptAt: iso(r.lastAttemptAt),
      nextAttemptAt: iso(r.nextAttemptAt),
      sentAt: iso(r.sentAt),
      resendCount: r.resendCount,
      unsubscribed: r.unsubscribedAt !== null,
    }));
    return { items, page: q.page, limit: q.limit, total };
  }
}
