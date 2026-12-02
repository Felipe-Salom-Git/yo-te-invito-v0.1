import { Controller, Get, HttpException, HttpStatus, Param, Query, UseGuards } from '@nestjs/common';
import {
  contactFiltersSchema,
  contactPagingSchema,
  splitContactQuery,
  type ContactDetail,
  type ContactHistoryResponse,
  type ContactListResponse,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { SlidingWindowRateLimiter } from '../../auth/auth-verify-email.util';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { marketingContactsErrorToHttp } from './marketing-contacts.errors';
import { MarketingContactsService } from './marketing-contacts.service';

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

  constructor(private readonly contacts: MarketingContactsService) {}

  private throttle(limiter: SlidingWindowRateLimiter, scope: string, ctx: MarketingContext): void {
    if (!limiter.consume(`${scope}:${ctx.tenantId}:${ctx.userId}`).ok) {
      throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Demasiadas consultas. Intentá de nuevo en un minuto.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  @Get()
  async list(@CurrentMarketingContext() ctx: MarketingContext, @Query() query: Record<string, unknown>): Promise<ContactListResponse> {
    this.throttle(this.listLimiter, 'mkt-list', ctx);
    const { filters, paging } = splitContactQuery(query ?? {});
    const meta = { type: 'query' } as const;
    const parsedFilters = new ZodValidationPipe(contactFiltersSchema).transform(filters, meta) as z.infer<typeof contactFiltersSchema>;
    const parsedPaging = new ZodValidationPipe(contactPagingSchema).transform(paging, meta) as z.infer<typeof contactPagingSchema>;
    try {
      return await this.contacts.list(ctx, parsedFilters, parsedPaging);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }

  @Get(':id/interactions')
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
  async detail(@CurrentMarketingContext() ctx: MarketingContext, @Param('id', new ZodValidationPipe(idParam)) id: string): Promise<ContactDetail> {
    this.throttle(this.detailLimiter, 'mkt-detail', ctx);
    try {
      return await this.contacts.detail(ctx, id);
    } catch (error) {
      throw marketingContactsErrorToHttp(error);
    }
  }
}
