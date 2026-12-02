import { Injectable } from '@nestjs/common';
import { isCancellableCampaignStatus, isRunningCampaignStatus, type CampaignDetailView, type CancelCampaignBody } from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CampaignError } from './campaign-errors';
import { assertAdmin, assertMarketingWriter, assertOwner } from './campaign-policy';
import { toDetail } from './campaign-views';
import { MarketingCampaignsService } from './marketing-campaigns.service';

/**
 * M5-S3 (D-MKT-39) — Cancel (owner, MARKETING) and stop (ADMIN, operational or security reasons). Before the campaign starts the
 * state changes to CANCELLED at once; while it is PREPARING/SENDING a cancellation is REQUESTED and the worker honours it before
 * every attempt (it never interrupts a send already handed to SMTP). Idempotent. Cancelar (dueño) y detener (ADMIN).
 */
@Injectable()
export class CampaignCancelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly limiter: RateLimiterService,
    private readonly campaigns: MarketingCampaignsService,
  ) {}

  private async apply(ctx: MarketingContext, id: string, reason: string, action: 'MARKETING_CAMPAIGN_CANCELLED' | 'MARKETING_CAMPAIGN_STOPPED', allowDraft: boolean): Promise<CampaignDetailView> {
    const current = await this.campaigns.require(ctx, id);
    if (!isCancellableCampaignStatus(current.status) || (current.status === 'DRAFT' && !allowDraft)) throw new CampaignError('INVALID_STATE');
    const now = new Date();
    const running = isRunningCampaignStatus(current.status);
    if (running && current.cancelRequestedAt) return toDetail(current, ctx); // idempotent: already requested
    const row = await this.prisma.$transaction(async (tx) => {
      const res = await tx.marketingCampaign.updateMany({
        where: { id, tenantId: ctx.tenantId, status: current.status },
        data: running
          ? { cancelRequestedAt: now, cancelRequestedByUserId: ctx.userId, cancelRequestedByRole: ctx.role }
          : { status: 'CANCELLED', completedAt: now, cancelRequestedAt: now, cancelRequestedByUserId: ctx.userId, cancelRequestedByRole: ctx.role },
      });
      // The state moved meanwhile (e.g. the scheduler started it): the caller retries and now gets a cancellation REQUEST.
      if (res.count !== 1) throw new CampaignError('INVALID_STATE');
      await this.audit.record(ctx, { action, entityType: 'MarketingCampaign', entityId: id, metadata: { role: ctx.role, from: current.status, reason, requested: running } }, tx);
      return tx.marketingCampaign.findFirst({ where: { id, tenantId: ctx.tenantId } });
    });
    return toDetail(row!, ctx);
  }

  async cancel(ctx: MarketingContext, id: string, body: CancelCampaignBody): Promise<CampaignDetailView> {
    assertMarketingWriter(ctx);
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_CANCEL, { tenantId: ctx.tenantId, subject: ctx.userId });
    const row = await this.campaigns.require(ctx, id);
    assertOwner(ctx, row);
    return this.apply(ctx, id, body.reason, 'MARKETING_CAMPAIGN_CANCELLED', true);
  }

  /** ADMIN supervision: stops a campaign that is scheduled or running. It does not create, edit or send anything. */
  async stop(ctx: MarketingContext, id: string, body: CancelCampaignBody): Promise<CampaignDetailView> {
    assertAdmin(ctx);
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_CANCEL, { tenantId: ctx.tenantId, subject: ctx.userId });
    return this.apply(ctx, id, body.reason === 'OTHER' ? 'OPERATIONAL' : body.reason, 'MARKETING_CAMPAIGN_STOPPED', false);
  }
}
