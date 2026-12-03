import { Controller, Get, Header, Param, Query, UseGuards } from '@nestjs/common';
import { ANALYTICS_CATEGORIES, analyticsQuerySchema, type AnalyticsCategory, type AnalyticsData, type AnalyticsEnvelope, type AnalyticsQuery } from '@yo-te-invito/shared';
import { z } from 'zod';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { MarketingAnalyticsService } from './marketing-analytics.service';

/** Aggregates of the tenant's private base: never stored by browsers, proxies or shared caches. */
const NO_STORE = 'private, no-store';

/**
 * M7-S2 (D-MKT-81) — READ-ONLY analytics for MARKETING and ADMIN. HTTP and validation only (strict Zod on the category and the query);
 * the tenant is the one the guard read from the database. There is no write endpoint, no export and no personal value in any response.
 * Sin Redis el limitador bloquea la lectura (503): nunca la permite.
 */
@Controller('marketing/analytics')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class MarketingAnalyticsController {
  constructor(
    private readonly analytics: MarketingAnalyticsService,
    private readonly limiter: RateLimiterService,
  ) {}

  @Get(':category')
  @Header('Cache-Control', NO_STORE)
  async read(
    @CurrentMarketingContext() ctx: MarketingContext,
    @Param('category') rawCategory: string,
    @Query() rawQuery: Record<string, unknown>,
  ): Promise<AnalyticsEnvelope<AnalyticsData>> {
    const category = new ZodValidationPipe(z.enum(ANALYTICS_CATEGORIES)).transform(rawCategory, { type: 'param' }) as AnalyticsCategory;
    const query = new ZodValidationPipe(analyticsQuerySchema).transform(rawQuery ?? {}, { type: 'query' }) as AnalyticsQuery;
    await this.limiter.enforce(RATE_RULES.ANALYTICS_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    return this.analytics.read(ctx, category, query);
  }
}
