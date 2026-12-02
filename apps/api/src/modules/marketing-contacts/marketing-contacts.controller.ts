import { Controller, Get, Header, HttpException, HttpStatus, Param, Query, UseGuards } from '@nestjs/common';
import {
  contactFiltersSchema,
  contactPagingSchema,
  splitContactQuery,
  type ContactDetail,
  type ContactHistoryResponse,
  type ContactListResponse,
  type MarketingContactStats,
  type RecipientsResponse,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { SlidingWindowRateLimiter } from '../../auth/auth-verify-email.util';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { ValidationException } from '../../common/exceptions/validation.exception';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { marketingContactsErrorToHttp } from './marketing-contacts.errors';
import { MarketingContactsService } from './marketing-contacts.service';
import { MarketingRecipientsService } from './marketing-recipients.service';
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
  /** In-memory per instance (same model as the other limiters of the project); a persistent limiter is a known pending item. */
  private readonly listLimiter = new SlidingWindowRateLimiter(90, 60_000);
  private readonly detailLimiter = new SlidingWindowRateLimiter(40, 60_000);
  private readonly statsLimiter = new SlidingWindowRateLimiter(20, 60_000);

  constructor(
    private readonly contacts: MarketingContactsService,
    private readonly recipients: MarketingRecipientsService,
    private readonly stats: MarketingStatsService,
  ) {}

  private parseQuery(query: Record<string, unknown> | undefined) {
    const { filters, paging } = splitContactQuery(query ?? {});
    const meta = { type: 'query' } as const;
    return {
      filters: new ZodValidationPipe(contactFiltersSchema).transform(filters, meta) as z.infer<typeof contactFiltersSchema>,
      paging: new ZodValidationPipe(contactPagingSchema).transform(paging, meta) as z.infer<typeof contactPagingSchema>,
    };
  }

  private throttle(limiter: SlidingWindowRateLimiter, scope: string, ctx: MarketingContext): void {
    if (!limiter.consume(`${scope}:${ctx.tenantId}:${ctx.userId}`).ok) {
      throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Demasiadas consultas. Intentá de nuevo en un minuto.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  @Get()
  @Header('Cache-Control', NO_STORE)
  async list(@CurrentMarketingContext() ctx: MarketingContext, @Query() query: Record<string, unknown>): Promise<ContactListResponse> {
    this.throttle(this.listLimiter, 'mkt-list', ctx);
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
    this.throttle(this.listLimiter, 'mkt-list', ctx);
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
    this.throttle(this.statsLimiter, 'mkt-stats', ctx);
    try {
      return await this.stats.stats(ctx);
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
    this.throttle(this.detailLimiter, 'mkt-detail', ctx);
    try {
      return await this.contacts.history(ctx, id, query.page, query.limit);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  @Get(':id')
  @Header('Cache-Control', NO_STORE)
  async detail(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<ContactDetail> {
    this.throttle(this.detailLimiter, 'mkt-detail', ctx);
    try {
      return await this.contacts.detail(ctx, id);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }
}
