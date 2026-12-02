import { Body, Controller, Get, Header, HttpCode, HttpStatus, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  audienceEstimateBodySchema,
  campaignCalendarQuerySchema,
  campaignListQuerySchema,
  campaignPreviewBodySchema,
  publicationSnapshotQuerySchema,
  cancelCampaignBodySchema,
  confirmCampaignBodySchema,
  confirmationPreviewQuerySchema,
  createCampaignBodySchema,
  createSenderBodySchema,
  createTemplateBodySchema,
  publicationSearchQuerySchema,
  recipientListQuerySchema,
  resendBodySchema,
  updateCampaignBodySchema,
  updateSenderBodySchema,
  updateTemplateBodySchema,
  type AudienceEstimateBody,
  type CampaignCalendarQuery,
  type CampaignPreviewBody,
  type CampaignListQuery,
  type CancelCampaignBody,
  type ConfirmCampaignBody,
  type ConfirmationPreviewQuery,
  type ResendBody,
  type CreateCampaignBody,
  type CreateSenderBody,
  type CreateTemplateBody,
  type UpdateCampaignBody,
  type UpdateSenderBody,
  type UpdateTemplateBody,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { CampaignCancelService } from './campaign-cancel.service';
import { CampaignConfirmationService } from './campaign-confirmation.service';
import { CampaignMetricsService } from './campaign-metrics.service';
import { CampaignPlanningService } from './campaign-planning.service';
import { CampaignResendService } from './campaign-resend.service';
import { campaignErrorToHttp } from './campaign-errors';
import { MarketingCampaignsService } from './marketing-campaigns.service';
import { MarketingSendersService } from './marketing-senders.service';
import { MarketingTemplatesService } from './marketing-templates.service';
import { PublicationResolverService } from './publication-resolver.service';

/** Marketing data: never stored by browsers, proxies or shared caches. */
const NO_STORE = 'private, no-store';
const idParam = new ZodValidationPipe(z.string().min(1).max(64));

async function run<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    throw campaignErrorToHttp(error);
  }
}

/**
 * M5-S3 — Marketing campaigns API. Guards: authenticated + Marketing area (MARKETING or ADMIN). The WRITE rules (MARKETING-only,
 * owner-only) live in the services, so they hold for every caller. Tenant, owner and role come from the guard, never from the body.
 */
@Controller('marketing/campaigns')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingCampaignsController {
  constructor(
    private readonly campaigns: MarketingCampaignsService,
    private readonly confirmation: CampaignConfirmationService,
    private readonly cancellation: CampaignCancelService,
    private readonly metrics: CampaignMetricsService,
    private readonly resend: CampaignResendService,
    private readonly planning: CampaignPlanningService,
  ) {}

  // M5.1 (D-MKT-48): fixed routes are declared BEFORE `:id` so they are never read as an id.
  @Get('capabilities')
  @Header('Cache-Control', NO_STORE)
  capabilities(@CurrentMarketingContext() ctx: MarketingContext) {
    return run(() => this.planning.capabilities(ctx));
  }

  @Get('calendar')
  @Header('Cache-Control', NO_STORE)
  calendar(@CurrentMarketingContext() ctx: MarketingContext, @Query(new ZodValidationPipe(campaignCalendarQuerySchema)) q: CampaignCalendarQuery) {
    return run(() => this.planning.calendar(ctx, q));
  }

  @Post('audience-estimate')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  audienceEstimate(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(audienceEstimateBodySchema)) body: AudienceEstimateBody) {
    return run(() => this.planning.estimateAudience(ctx, body));
  }

  @Post('preview')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  previewEmail(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(campaignPreviewBodySchema)) body: CampaignPreviewBody) {
    return run(() => this.planning.preview(ctx, body));
  }

  @Get()
  @Header('Cache-Control', NO_STORE)
  list(@CurrentMarketingContext() ctx: MarketingContext, @Query(new ZodValidationPipe(campaignListQuerySchema)) q: CampaignListQuery) {
    return run(() => this.campaigns.list(ctx, q));
  }

  @Post()
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(createCampaignBodySchema)) body: CreateCampaignBody) {
    return run(() => this.campaigns.create(ctx, body));
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  get(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.campaigns.get(ctx, id));
  }

  @Patch(':id')
  @Header('Cache-Control', NO_STORE)
  update(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(updateCampaignBodySchema)) body: UpdateCampaignBody) {
    return run(() => this.campaigns.update(ctx, id, body));
  }

  @Post(':id/duplicate')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.CREATED)
  duplicate(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.campaigns.duplicate(ctx, id));
  }

  @Post(':id/reopen')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  reopen(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.campaigns.reopen(ctx, id));
  }

  @Post(':id/archive')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  archive(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.campaigns.archive(ctx, id));
  }

  @Get(':id/confirmation-preview')
  @Header('Cache-Control', NO_STORE)
  preview(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Query(new ZodValidationPipe(confirmationPreviewQuerySchema)) q: ConfirmationPreviewQuery) {
    return run(() => this.confirmation.preview(ctx, id, q));
  }

  @Post(':id/confirm')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  confirm(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(confirmCampaignBodySchema)) body: ConfirmCampaignBody) {
    return run(() => this.confirmation.confirm(ctx, id, body));
  }

  @Post(':id/cancel')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(cancelCampaignBodySchema)) body: CancelCampaignBody) {
    return run(() => this.cancellation.cancel(ctx, id, body));
  }

  @Get(':id/metrics')
  @Header('Cache-Control', NO_STORE)
  metricsOf(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.metrics.metrics(ctx, id));
  }

  @Get(':id/recipients')
  @Header('Cache-Control', NO_STORE)
  recipients(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Query(new ZodValidationPipe(recipientListQuerySchema)) q: z.infer<typeof recipientListQuerySchema>) {
    return run(() => this.metrics.recipients(ctx, id, q));
  }

  /** Manual resend of FAILED / UNCERTAIN recipients (explicit acknowledgement of possible duplicates; owner only; enforced in the service). */
  @Post(':id/resend')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  resendRecipients(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(resendBodySchema)) body: ResendBody) {
    return run(() => this.resend.request(ctx, id, body));
  }

  /** ADMIN supervision only (enforced in the service). */
  @Post(':id/stop')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  stop(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(cancelCampaignBodySchema)) body: CancelCampaignBody) {
    return run(() => this.cancellation.stop(ctx, id, body));
  }
}

@Controller('marketing/templates')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingTemplatesController {
  constructor(private readonly templates: MarketingTemplatesService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  list(@CurrentMarketingContext() ctx: MarketingContext) {
    return run(() => this.templates.list(ctx));
  }

  @Post()
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(createTemplateBodySchema)) body: CreateTemplateBody) {
    return run(() => this.templates.create(ctx, body));
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  get(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.templates.get(ctx, id));
  }

  @Patch(':id')
  @Header('Cache-Control', NO_STORE)
  update(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(updateTemplateBodySchema)) body: UpdateTemplateBody) {
    return run(() => this.templates.update(ctx, id, body));
  }

  @Get(':id/versions')
  @Header('Cache-Control', NO_STORE)
  versions(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.templates.versions(ctx, id));
  }

  @Post(':id/archive')
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.OK)
  archive(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string) {
    return run(() => this.templates.archive(ctx, id));
  }
}

@Controller('marketing/senders')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingSendersController {
  constructor(private readonly senders: MarketingSendersService) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  list(@CurrentMarketingContext() ctx: MarketingContext) {
    return run(() => this.senders.list(ctx));
  }

  /** ADMIN only (enforced in the service). */
  @Post()
  @Header('Cache-Control', NO_STORE)
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(createSenderBodySchema)) body: CreateSenderBody) {
    return run(() => this.senders.create(ctx, body));
  }

  @Patch(':id')
  @Header('Cache-Control', NO_STORE)
  update(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', idParam) id: string, @Body(new ZodValidationPipe(updateSenderBodySchema)) body: UpdateSenderBody) {
    return run(() => this.senders.update(ctx, id, body));
  }
}

/** Selector of existing public content for PUBLICATION blocks (read only; ids and titles, nothing private). */
@Controller('marketing/publications')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingPublicationsController {
  constructor(
    private readonly publications: PublicationResolverService,
    private readonly limiter: RateLimiterService,
  ) {}

  @Get()
  @Header('Cache-Control', NO_STORE)
  async search(@CurrentMarketingContext() ctx: MarketingContext, @Query(new ZodValidationPipe(publicationSearchQuerySchema)) q: z.infer<typeof publicationSearchQuerySchema>) {
    await this.limiter.enforce(RATE_RULES.PUBLICATION_SEARCH, { tenantId: ctx.tenantId, subject: ctx.userId });
    return this.publications.search(ctx.tenantId, q.contentType, q.q);
  }

  /** Card of ONE public item (what the recipient would see), for the editor's selector. Unavailable content is a uniform error. */
  @Get('snapshot')
  @Header('Cache-Control', NO_STORE)
  async snapshot(@CurrentMarketingContext() ctx: MarketingContext, @Query(new ZodValidationPipe(publicationSnapshotQuerySchema)) q: z.infer<typeof publicationSnapshotQuerySchema>) {
    await this.limiter.enforce(RATE_RULES.PUBLICATION_SEARCH, { tenantId: ctx.tenantId, subject: ctx.userId });
    return run(() => this.publications.snapshotOf(ctx.tenantId, q.contentType, q.contentId));
  }
}
