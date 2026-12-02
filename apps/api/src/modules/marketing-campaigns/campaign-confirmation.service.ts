import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  CAMPAIGN_MAX_RECIPIENTS,
  MAX_SCHEDULE_AHEAD_MS,
  MIN_SCHEDULE_LEAD_MS,
  activeFilterKeys,
  confirmableContentSchema,
  type CampaignBlock,
  type CampaignDetailView,
  type ConfirmCampaignBody,
  type ConfirmationPreviewQuery,
  type ConfirmationSummary,
  type FrozenContent,
} from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CampaignAudienceEstimateService } from './campaign-audience-estimate.service';
import { CampaignAudienceService } from './campaign-audience.service';
import { CampaignConfigService, sendingBlockers } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { assertAllowedUrls, assertMarketingWriter, assertOwner, assertSubjectHasNoVariables, contentHashOf, displayName } from './campaign-policy';
import { audienceOf, toDetail } from './campaign-views';
import { MarketingCampaignsService } from './marketing-campaigns.service';
import { MarketingSendersService } from './marketing-senders.service';
import { PublicationResolverService } from './publication-resolver.service';

interface Plan {
  summary: Omit<ConfirmationSummary, 'warnings' | 'expectedUpdatedAt'>;
  scheduledAt: Date;
  blocks: CampaignBlock[];
  subject: string;
  preheader: string | null;
  filters: ReturnType<CampaignAudienceEstimateService['resolveFilters']> extends Promise<infer R> ? R : never;
  sender: { id: string; name: string; fromName: string; fromAddress: string; replyTo: string | null };
  warnings: string[];
}

/**
 * M5-S3 (D-MKT-40) — Explicit confirmation by the person who starts or schedules a campaign (replaces any approval by another user).
 * `preview` shows what will happen (subject, sender, audience, counts, schedule, warnings); `confirm` freezes content, filters and
 * sender (hashes) and records WHO confirmed and WHEN. If the campaign changed since the person saw the summary the confirmation is
 * rejected. No real send can be scheduled while the engine gates are closed. Confirmación explícita de quien envía.
 */
@Injectable()
export class CampaignConfirmationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly limiter: RateLimiterService,
    private readonly cfg: CampaignConfigService,
    private readonly senders: MarketingSendersService,
    private readonly audiences: CampaignAudienceEstimateService,
    private readonly publications: PublicationResolverService,
    private readonly campaigns: MarketingCampaignsService,
    /** M5.1: exclusion reasons for the summary (same function as the estimate and the materialisation). */
    private readonly audienceReasons: CampaignAudienceService,
  ) {}

  private schedule(mode: 'NOW' | 'AT', scheduledAt: string | undefined, now: Date): Date {
    if (mode === 'NOW') return now;
    const at = new Date(scheduledAt ?? '');
    const delta = at.getTime() - now.getTime();
    if (Number.isNaN(at.getTime()) || delta < MIN_SCHEDULE_LEAD_MS || delta > MAX_SCHEDULE_AHEAD_MS) throw new CampaignError('SCHEDULE_INVALID');
    return at;
  }

  private async plan(ctx: MarketingContext, row: Awaited<ReturnType<MarketingCampaignsService['require']>>, mode: 'NOW' | 'AT', scheduledAt: string | undefined, timezone: string | undefined, now: Date, withReasons = false): Promise<Plan> {
    if (row.status !== 'DRAFT') throw new CampaignError('INVALID_STATE');
    const parsed = confirmableContentSchema.safeParse({ subject: row.subject, preheader: row.preheader, blocks: row.blocks });
    if (!parsed.success) throw new CampaignError('INVALID_CONTENT', { issues: parsed.error.issues.slice(0, 5).map((i) => i.path.join('.')) });
    assertSubjectHasNoVariables(parsed.data.subject);
    assertAllowedUrls(parsed.data.blocks, this.cfg.get());
    if (!row.senderId) throw new CampaignError('SENDER_REQUIRED');
    const sender = await this.senders.requireUsable(ctx.tenantId, row.senderId);
    const stored = audienceOf(row);
    if (!stored) throw new CampaignError('AUDIENCE_REQUIRED');
    const filters = await this.audiences.resolveFilters(ctx.tenantId, { segmentId: row.segmentId, filters: row.filters });
    const estimate = await this.audiences.estimate(ctx.tenantId, filters.filters, now);
    // M5.1: the reasons come from the SAME function the estimate and the materialisation use (counts only; null when not computable).
    const excludedReasons = withReasons ? (estimate.excluded > 0 ? await this.audienceReasons.excludedReasonsFor(ctx.tenantId, filters.filters, now) : {}) : null;
    const at = this.schedule(mode, scheduledAt, now);
    const publications = await this.publications.availability(ctx.tenantId, parsed.data.blocks);
    const config = this.cfg.get();
    const warnings: string[] = [];
    const blockers = sendingBlockers(config);
    if (blockers.length > 0) warnings.push(`SENDING_BLOCKED:${blockers.join(',')}`);
    if (estimate.eligible === 0) warnings.push('AUDIENCE_EMPTY');
    if (estimate.excluded > 0) warnings.push('SOME_CONTACTS_EXCLUDED');
    if (config.dailyBudget > 0 && estimate.eligible > config.dailyBudget) warnings.push('AUDIENCE_EXCEEDS_DAILY_BUDGET');
    if (publications.some((p) => !p.available)) warnings.push('PUBLICATION_UNAVAILABLE');
    return {
      summary: {
        subject: parsed.data.subject,
        sender: { name: sender.name, fromName: sender.fromName, fromAddress: sender.fromAddress },
        audience: { kind: filters.segmentRef ? 'SEGMENT' : 'FILTERS', segmentName: filters.segmentRef?.name ?? null, filterKeys: activeFilterKeys(filters.filters) },
        mode,
        scheduledAt: at.toISOString(),
        timezone: timezone ?? row.timezone,
        estimatedMatching: estimate.matching,
        estimatedEligible: estimate.eligible,
        estimatedExcluded: estimate.excluded,
        excludedReasons,
        publications,
      },
      scheduledAt: at,
      blocks: parsed.data.blocks,
      subject: parsed.data.subject,
      preheader: parsed.data.preheader,
      filters,
      sender,
      warnings,
    };
  }

  async preview(ctx: MarketingContext, id: string, query: ConfirmationPreviewQuery): Promise<ConfirmationSummary> {
    assertMarketingWriter(ctx);
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_AUDIENCE_PREVIEW, { tenantId: ctx.tenantId, subject: ctx.userId });
    const row = await this.campaigns.require(ctx, id);
    assertOwner(ctx, row);
    const p = await this.plan(ctx, row, query.mode, query.scheduledAt, query.timezone, new Date(), true);
    return { ...p.summary, warnings: p.warnings, expectedUpdatedAt: row.updatedAt.toISOString() };
  }

  async confirm(ctx: MarketingContext, id: string, body: ConfirmCampaignBody): Promise<CampaignDetailView> {
    assertMarketingWriter(ctx);
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_CONFIRM, { tenantId: ctx.tenantId, subject: ctx.userId });
    const row = await this.campaigns.require(ctx, id);
    assertOwner(ctx, row);
    // The person confirms THE VERSION they saw.
    if (row.updatedAt.toISOString() !== new Date(body.expectedUpdatedAt).toISOString()) throw new CampaignError('STALE_CONFIRMATION');
    const now = new Date();
    const config = this.cfg.get();
    const blockers = sendingBlockers(config);
    if (blockers.length > 0) throw new CampaignError('SENDING_BLOCKED', { blockers });
    const p = await this.plan(ctx, row, body.mode, body.scheduledAt, body.timezone, now);
    if (p.summary.estimatedEligible === 0) throw new CampaignError('AUDIENCE_EMPTY');
    if ((p.summary.estimatedEligible ?? 0) > CAMPAIGN_MAX_RECIPIENTS) throw new CampaignError('AUDIENCE_TOO_LARGE');
    if (p.summary.publications.some((x) => !x.available)) throw new CampaignError('PUBLICATION_UNAVAILABLE');

    const frozen: FrozenContent = { schemaVersion: row.schemaVersion, subject: p.subject, preheader: p.preheader, blocks: await this.publications.freezeBlocks(ctx.tenantId, p.blocks) };
    const frozenFilters = p.filters.filters as unknown as Prisma.InputJsonObject;
    const senderSnapshot = { id: p.sender.id, name: p.sender.name, fromName: p.sender.fromName, fromAddress: p.sender.fromAddress, replyTo: p.sender.replyTo };
    const updated = await this.prisma.$transaction(async (tx) => {
      const res = await tx.marketingCampaign.updateMany({
        where: { id, tenantId: ctx.tenantId, status: 'DRAFT', createdByUserId: ctx.userId, updatedAt: row.updatedAt },
        data: {
          status: 'SCHEDULED',
          scheduledAt: p.scheduledAt,
          timezone: body.timezone ?? row.timezone,
          confirmedAt: now,
          confirmedByUserId: ctx.userId,
          confirmedByName: displayName(ctx),
          frozenContent: frozen as unknown as Prisma.InputJsonValue,
          contentHash: contentHashOf(frozen),
          frozenFilters,
          filtersHash: contentHashOf(p.filters.filters),
          segmentRef: (p.filters.segmentRef ?? { id: null }) as unknown as Prisma.InputJsonValue,
          senderSnapshot: senderSnapshot as unknown as Prisma.InputJsonValue,
          confirmationSummary: { mode: body.mode, matching: p.summary.estimatedMatching, eligible: p.summary.estimatedEligible, excluded: p.summary.estimatedExcluded, warnings: p.warnings } as Prisma.InputJsonValue,
          matchingCount: p.summary.estimatedMatching,
          eligibleCount: p.summary.estimatedEligible,
          excludedCount: p.summary.estimatedExcluded,
          blockedReason: null,
        },
      });
      // Someone changed the draft (or another request confirmed it) after the summary was read: nothing is confirmed.
      if (res.count !== 1) throw new CampaignError('STALE_CONFIRMATION');
      await this.audit.record(
        ctx,
        {
          action: 'MARKETING_CAMPAIGN_CONFIRMED',
          entityType: 'MarketingCampaign',
          entityId: id,
          metadata: { role: ctx.role, mode: body.mode, scheduledAt: p.scheduledAt.toISOString(), eligible: p.summary.estimatedEligible, matching: p.summary.estimatedMatching, contentHash: contentHashOf(frozen) },
        },
        tx,
      );
      return tx.marketingCampaign.findFirst({ where: { id, tenantId: ctx.tenantId } });
    });
    return toDetail(updated!, ctx);
  }
}
