import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  CAMPAIGN_CALENDAR_MAX_ITEMS,
  CAMPAIGN_MAX_RECIPIENTS,
  DEFAULT_CAMPAIGN_TIMEZONE,
  campaignDraftBlocksSchema,
  type AudienceEstimateBody,
  type AudienceEstimateResponse,
  type CampaignBlock,
  type CampaignCalendarQuery,
  type CampaignCalendarResponse,
  type CampaignCapabilities,
  type CampaignPreviewBody,
  type CampaignPreviewResponse,
  type FrozenContent,
} from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { getDefaultSupportEmail } from '../../email/templates/email-template.util';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CampaignAudienceEstimateService } from './campaign-audience-estimate.service';
import { CampaignAudienceService } from './campaign-audience.service';
import { CampaignConfigService, isSendingOpen } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { assertAllowedUrls, assertMarketingWriter } from './campaign-policy';
import { renderCampaignEmail } from './campaign-renderer';
import { MarketingCampaignsService } from './marketing-campaigns.service';
import { PublicationResolverService } from './publication-resolver.service';

/** Sample greeting for previews: a neutral word, NEVER a real contact's name (D-MKT-44). */
export const PREVIEW_SAMPLE_FIRST_NAME = 'Nombre';

/**
 * M5.1 (D-MKT-48) — Additive reads for the visual portal: operational capabilities (no secrets), calendar by range, audience
 * estimate and e-mail preview. NO business rule is duplicated: the estimate uses the M4/M5 services, the preview uses the single
 * server renderer, and the capabilities come from the same gate the engine checks. Lecturas aditivas para el portal visual.
 */
@Injectable()
export class CampaignPlanningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly limiter: RateLimiterService,
    private readonly cfg: CampaignConfigService,
    private readonly campaigns: MarketingCampaignsService,
    private readonly estimates: CampaignAudienceEstimateService,
    private readonly audience: CampaignAudienceService,
    private readonly publications: PublicationResolverService,
  ) {}

  private throttleRead(ctx: MarketingContext) {
    return this.limiter.enforce(RATE_RULES.CAMPAIGN_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
  }

  /** What the UI may offer. Booleans and a generic reason only: never the budget, the lists, the secret or the variables. */
  async capabilities(ctx: MarketingContext): Promise<CampaignCapabilities> {
    await this.throttleRead(ctx);
    const open = isSendingOpen(this.cfg.get());
    return {
      role: ctx.role === 'ADMIN' ? 'ADMIN' : 'MARKETING',
      canWrite: ctx.role === 'MARKETING',
      sendingAvailable: open,
      unavailableReason: open ? null : 'DISABLED_BY_CONFIGURATION',
      maxRecipients: CAMPAIGN_MAX_RECIPIENTS,
      defaultTimezone: DEFAULT_CAMPAIGN_TIMEZONE,
    };
  }

  /** Campaigns with a REAL lifecycle date inside [from, to). A draft has none and never appears (no invented dates). */
  async calendar(ctx: MarketingContext, q: CampaignCalendarQuery): Promise<CampaignCalendarResponse> {
    await this.throttleRead(ctx);
    const range = { gte: new Date(q.from), lt: new Date(q.to) };
    const where: Prisma.MarketingCampaignWhereInput = {
      tenantId: ctx.tenantId,
      archivedAt: null,
      OR: [{ scheduledAt: range }, { startedAt: range }, { completedAt: range }],
    };
    const rows = await this.prisma.marketingCampaign.findMany({ where, orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }], take: CAMPAIGN_CALENDAR_MAX_ITEMS + 1 });
    const truncated = rows.length > CAMPAIGN_CALENDAR_MAX_ITEMS;
    return {
      truncated,
      items: rows.slice(0, CAMPAIGN_CALENDAR_MAX_ITEMS).map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        scheduledAt: r.scheduledAt ? r.scheduledAt.toISOString() : null,
        startedAt: r.startedAt ? r.startedAt.toISOString() : null,
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
        timezone: r.timezone,
        mine: r.createdByUserId === ctx.userId,
        createdByName: r.createdByName,
        objective: r.objective,
      })),
    };
  }

  /** Matching vs eligible vs excluded (+ reasons as counts) with the SAME services as the confirmation. Incomplete ⇒ error, never partial. */
  async estimateAudience(ctx: MarketingContext, body: AudienceEstimateBody): Promise<AudienceEstimateResponse> {
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_AUDIENCE_PREVIEW, { tenantId: ctx.tenantId, subject: ctx.userId });
    const a = body.audience;
    const resolved = await this.estimates.resolveFilters(ctx.tenantId, a.kind === 'SEGMENT' ? { segmentId: a.segmentId, filters: null } : { segmentId: null, filters: a.filters });
    const now = new Date();
    const e = await this.estimates.estimate(ctx.tenantId, resolved.filters, now);
    const excludedReasons = e.excluded > 0 ? await this.audience.excludedReasonsFor(ctx.tenantId, resolved.filters, now) : {};
    return { matching: e.matching, eligible: e.eligible, excluded: e.excluded, excludedReasons, limit: CAMPAIGN_MAX_RECIPIENTS };
  }

  /**
   * HTML/text of the e-mail exactly as the server will render it (single renderer). A saved campaign (by id; ADMIN may read) or the
   * draft blocks the editor holds (MARKETING only). The unsubscribe link is a sample without token; nothing is sent or stored.
   */
  async preview(ctx: MarketingContext, body: CampaignPreviewBody): Promise<CampaignPreviewResponse> {
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_PREVIEW, { tenantId: ctx.tenantId, subject: ctx.userId });
    const config = this.cfg.get();
    let subject: string;
    let preheader: string | null;
    let blocks: FrozenContent['blocks'];
    const warnings: string[] = [];
    if ('campaignId' in body) {
      const row = await this.campaigns.require(ctx, body.campaignId);
      const frozen = row.frozenContent as unknown as FrozenContent | null;
      if (frozen && row.status !== 'DRAFT') {
        // A confirmed campaign shows what was FROZEN, never a re-resolution.
        ({ subject, preheader, blocks } = frozen);
      } else {
        const parsed = campaignDraftBlocksSchema.safeParse(row.blocks);
        if (!parsed.success) throw new CampaignError('INVALID_CONTENT');
        const r = await this.publications.previewBlocks(ctx.tenantId, parsed.data);
        subject = row.subject;
        preheader = row.preheader;
        blocks = r.blocks;
        warnings.push(...r.warnings);
        this.urlWarning(parsed.data, warnings);
      }
    } else {
      assertMarketingWriter(ctx);
      const r = await this.publications.previewBlocks(ctx.tenantId, body.blocks);
      subject = body.subject ?? '';
      preheader = body.preheader ?? null;
      blocks = r.blocks;
      warnings.push(...r.warnings);
      this.urlWarning(body.blocks, warnings);
    }
    const rendered = renderCampaignEmail({
      content: { schemaVersion: 1, subject: subject || '(sin asunto)', preheader, blocks },
      firstName: PREVIEW_SAMPLE_FIRST_NAME,
      unsubscribeUrl: `${config.webBaseUrl}/baja-promos`,
      supportEmail: getDefaultSupportEmail(),
      viewport: body.viewport,
    });
    return { subject: rendered.subject, html: rendered.html, text: rendered.text, viewport: body.viewport, warnings };
  }

  private urlWarning(blocks: readonly CampaignBlock[], warnings: string[]) {
    try {
      assertAllowedUrls(blocks, this.cfg.get());
    } catch {
      warnings.push('URL_HOST_NOT_ALLOWED');
    }
  }
}
