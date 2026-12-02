import { Injectable } from '@nestjs/common';
import { RESEND_MAX_CAMPAIGN_SHARE, RESEND_MAX_PER_RECIPIENT, RESEND_MIN_CAMPAIGN_ALLOWANCE, type ResendBody } from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CampaignConfigService, sendingBlockers } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { assertMarketingWriter, assertOwner, sha256 } from './campaign-policy';
import { MarketingCampaignsService } from './marketing-campaigns.service';

export interface ResendResult {
  requested: number;
  queued: number;
  /** The same request key was already processed: nothing changed. */
  replayed: boolean;
  /** Recipients that were not queued (and why) — never an e-mail address. */
  rejected: Array<{ recipientId: string; reason: string }>;
  warning: 'POSSIBLE_DUPLICATES';
}

const RESENDABLE_CAMPAIGN = ['SENDING', 'COMPLETED', 'PARTIAL', 'FAILED'];

/**
 * M5-S5 (D-MKT-43) — Backend contract of the manual «resend». Only FAILED or UNCERTAIN recipients whose retries are exhausted can be
 * queued again (never one the provider ACCEPTED: to talk to those again, duplicate the campaign). It needs an explicit
 * acknowledgement of possible duplicates, an idempotent request key, per-recipient and per-campaign limits, a Redis limit and an
 * audit. The recipients go back to PENDING and then follow the SAME path as any attempt: gates, daily budget, eligibility
 * re-evaluation, suppressions and unsubscribes. A resend can never reactivate an ineligible contact.
 * Reenvío manual: solo fallidos o inciertos, idempotente y acotado; pasa por la misma ruta que cualquier intento.
 */
@Injectable()
export class CampaignResendService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly limiter: RateLimiterService,
    private readonly cfg: CampaignConfigService,
    private readonly campaigns: MarketingCampaignsService,
  ) {}

  async request(ctx: MarketingContext, campaignId: string, body: ResendBody, now: Date = new Date()): Promise<ResendResult> {
    assertMarketingWriter(ctx);
    const campaign = await this.campaigns.require(ctx, campaignId);
    assertOwner(ctx, campaign);
    if (!RESENDABLE_CAMPAIGN.includes(campaign.status)) throw new CampaignError('INVALID_STATE');
    const blockers = sendingBlockers(this.cfg.get());
    if (blockers.length > 0) throw new CampaignError('SENDING_BLOCKED', { blockers });
    const who = { tenantId: ctx.tenantId, subject: ctx.userId };
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_RESEND, who);
    const reservation = await this.limiter.enforce(RATE_RULES.CAMPAIGN_RESEND_RECIPIENTS, who, body.recipientIds.length);

    const rows = await this.prisma.marketingCampaignRecipient.findMany({ where: { tenantId: ctx.tenantId, campaignId, id: { in: body.recipientIds } } });
    const keyHash = sha256(`${campaignId}:${body.requestKey}`).slice(0, 32);
    // Idempotency: every selected recipient already carries this request key ⇒ it was processed.
    if (rows.length === body.recipientIds.length && rows.every((r) => r.lastResendRequestKey === keyHash)) {
      await this.limiter.release(reservation);
      return { requested: body.recipientIds.length, queued: 0, replayed: true, rejected: [], warning: 'POSSIBLE_DUPLICATES' };
    }

    const total = await this.prisma.marketingCampaignRecipient.count({ where: { tenantId: ctx.tenantId, campaignId } });
    const used = (await this.prisma.marketingCampaignRecipient.findMany({ where: { tenantId: ctx.tenantId, campaignId, resendCount: { gt: 0 } } })).reduce((sum, r) => sum + r.resendCount, 0);
    const allowance = Math.max(RESEND_MIN_CAMPAIGN_ALLOWANCE, Math.floor(total * RESEND_MAX_CAMPAIGN_SHARE));

    const rejected: ResendResult['rejected'] = [];
    const found = new Map(rows.map((r) => [r.id, r]));
    for (const id of body.recipientIds) if (!found.has(id)) rejected.push({ recipientId: id, reason: 'NOT_FOUND' });
    let queued = 0;
    let budgetLeft = allowance - used;
    for (const r of rows) {
      if (r.lastResendRequestKey === keyHash) continue; // already queued by this very request (partial replay)
      const reason = this.notResendable(r);
      if (reason) {
        rejected.push({ recipientId: r.id, reason });
        continue;
      }
      if (budgetLeft <= 0) {
        rejected.push({ recipientId: r.id, reason: 'CAMPAIGN_RESEND_LIMIT' });
        continue;
      }
      // Optimistic, atomic per recipient: only one of two concurrent requests can move it back to PENDING.
      const res = await this.prisma.marketingCampaignRecipient.updateMany({
        where: { id: r.id, tenantId: ctx.tenantId, campaignId, status: r.status, resendCount: r.resendCount, attempts: r.attempts },
        data: { status: 'PENDING', attempts: 0, nextAttemptAt: now, resendCount: r.resendCount + 1, lastResendRequestKey: keyHash, lastResendAt: now, failureCode: null, skipReason: null },
      });
      if (res.count === 1) {
        queued += 1;
        budgetLeft -= 1;
      } else rejected.push({ recipientId: r.id, reason: 'CONCURRENT_CHANGE' });
    }
    if (queued < body.recipientIds.length) await this.limiter.settle(reservation, queued);
    await this.audit.record(ctx, {
      action: 'MARKETING_CAMPAIGN_RESEND_REQUESTED',
      entityType: 'MarketingCampaign',
      entityId: campaignId,
      metadata: { role: ctx.role, requested: body.recipientIds.length, queued, rejected: rejected.length, requestKey: keyHash },
    });
    return { requested: body.recipientIds.length, queued, replayed: false, rejected, warning: 'POSSIBLE_DUPLICATES' };
  }

  private notResendable(r: { status: string; resendCount: number; unsubscribedAt: Date | null; lastResult: string | null; nextAttemptAt: Date | null }): string | null {
    if (r.status === 'SENT') return 'ALREADY_ACCEPTED';
    if (r.status !== 'FAILED' && r.status !== 'UNCERTAIN') return 'NOT_FAILED_OR_UNCERTAIN';
    if (r.nextAttemptAt) return 'RETRY_IN_PROGRESS';
    if (r.unsubscribedAt) return 'UNSUBSCRIBED';
    // A confirmed permanent rejection of the identity is never retried.
    if (r.lastResult === 'PERMANENT_RECIPIENT') return 'PERMANENT_REJECTION';
    if (r.resendCount >= RESEND_MAX_PER_RECIPIENT) return 'RECIPIENT_RESEND_LIMIT';
    return null;
  }
}
