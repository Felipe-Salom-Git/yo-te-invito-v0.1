import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import {
  captationStatsQuerySchema,
  contactFiltersSchema,
  contactPagingSchema,
  splitContactQuery,
  type CaptationPeriodDays,
  type CaptationStats,
  type CaptationStatsQuery,
  type ContactDetail,
  type ContactHistoryResponse,
  type ContactListResponse,
  type MarketingContactStats,
  type RecipientsResponse,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import type { RateRule } from '../../common/rate-limit/rate-limit.types';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { ValidationException } from '../../common/exceptions/validation.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { marketingContactsErrorToHttp } from './marketing-contacts.errors';
import { MarketingContactsService } from './marketing-contacts.service';
import { MarketingRecipientsService } from './marketing-recipients.service';
import { MarketingCaptationStatsService } from './marketing-captation-stats.service';
import { MarketingStatsService } from './marketing-stats.service';

/** Personal data: never stored by browsers, proxies or shared caches (D-MKT-32). */
const NO_STORE = 'private, no-store';

const idParam = z.string().min(1).max(64);
const historyQuery = z
  .object({
    page: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(100).default(1)),
    limit: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(50).default(20)),
  })
  .strict();

/**
 * M4-S2 (D-MKT-32) — READ-ONLY contacts API for MARKETING and ADMIN. The tenant is the one the guard read from the database;
 * no filter, cursor or identifier can address another tenant (every query is scoped and a foreign id answers 404).
 * The list never carries complete email/phone; the detail and the history are audited before any data is delivered.
 */
@Controller('marketing/contacts')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingContactsController {
  constructor(
    private readonly contacts: MarketingContactsService,
    private readonly recipients: MarketingRecipientsService,
    private readonly stats: MarketingStatsService,
    private readonly captation: MarketingCaptationStatsService,
    private readonly limiter: RateLimiterService,
  ) {}

  private parseQuery(query: Record<string, unknown> | undefined) {
    const { filters, paging } = splitContactQuery(query ?? {});
    const meta = { type: 'query' } as const;
    return {
      filters: new ZodValidationPipe(contactFiltersSchema).transform(filters, meta) as z.infer<typeof contactFiltersSchema>,
      paging: new ZodValidationPipe(contactPagingSchema).transform(paging, meta) as z.infer<typeof contactPagingSchema>,
    };
  }

  /** Distributed limit (Redis), per tenant + user + operation. Without Redis the read is blocked (503), never allowed (D-MKT-46). */
  private async throttle(rule: RateRule, ctx: MarketingContext): Promise<void> {
    await this.limiter.enforce(rule, { tenantId: ctx.tenantId, subject: ctx.userId });
  }

  @Get()
  @Header('Cache-Control', NO_STORE)
  async list(@CurrentMarketingContext() ctx: MarketingContext, @Query() query: Record<string, unknown>): Promise<ContactListResponse> {
    await this.throttle(RATE_RULES.CONTACTS_LIST, ctx);
    const { filters, paging } = this.parseQuery(query);
    // A saved segment is applied by the recipients view; silently ignoring it here would show «everybody» as if it were the segment.
    if (paging.segmentId) throw new ValidationException([{ path: ['segmentId'], message: 'segmentId solo se admite en /marketing/contacts/recipients' }]);
    try {
      return await this.contacts.list(ctx, filters, paging);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  /** Eligible recipients (Email) of ad-hoc filters or of a saved segment (`segmentId`). A VIEW: no download, quota and audit. */
  @Get('recipients')
  @Header('Cache-Control', NO_STORE)
  async recipientsView(@CurrentMarketingContext() ctx: MarketingContext, @Query() query: Record<string, unknown>): Promise<RecipientsResponse> {
    await this.throttle(RATE_RULES.CONTACTS_LIST, ctx);
    const { filters, paging } = this.parseQuery(query);
    try {
      return await this.recipients.recipients(ctx, filters, paging);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  /** Real indicators for the dashboard (nothing invented; incomplete calculations are reported as such). */
  @Get('stats')
  @Header('Cache-Control', NO_STORE)
  async statsView(@CurrentMarketingContext() ctx: MarketingContext): Promise<MarketingContactStats> {
    await this.throttle(RATE_RULES.CONTACTS_STATS, ctx);
    try {
      return await this.stats.stats(ctx);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  /** M5.3 (D-MKT-76): captation indicators (external contacts). Same filters as the list; read-only; no attribution to campaigns. */
  @Get('captation-stats')
  @Header('Cache-Control', NO_STORE)
  async captationStatsView(@CurrentMarketingContext() ctx: MarketingContext, @Query() query: Record<string, unknown>): Promise<CaptationStats> {
    const { days } = new ZodValidationPipe(captationStatsQuerySchema).transform(query ?? {}, { type: 'query' }) as CaptationStatsQuery;
    await this.throttle(RATE_RULES.CONTACTS_STATS, ctx);
    try {
      return await this.captation.stats(ctx, days as CaptationPeriodDays);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  @Get(':id/interactions')
  @Header('Cache-Control', NO_STORE)
  async history(
    @CurrentMarketingContext() ctx: MarketingContext,
    @Param('id', new ZodValidationPipe(idParam)) id: string,
    @Query(new ZodValidationPipe(historyQuery)) query: z.infer<typeof historyQuery>,
  ): Promise<ContactHistoryResponse> {
    await this.throttle(RATE_RULES.CONTACT_DETAIL, ctx);
    try {
      return await this.contacts.history(ctx, id, query.page, query.limit);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  async detail(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<ContactDetail> {
    await this.throttle(RATE_RULES.CONTACT_DETAIL, ctx);
    try {
      return await this.contacts.detail(ctx, id);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }
}
