import { Controller, Get, HttpException, HttpStatus, NotFoundException, Post, Query, Req } from '@nestjs/common';
import {
  publicMarketingUnsubscribeQuerySchema,
  type PublicMarketingUnsubscribeQuery,
} from '@yo-te-invito/shared';
import { extractTrustedClientIp } from '../auth/auth-refresh-binding.util';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { RATE_RULES } from '../common/rate-limit/rate-limit.rules';
import { PUBLIC_RATE_TENANT, RateLimiterService, hashAbuseKey } from '../common/rate-limit/rate-limiter.service';
import { MarketingPreferencesService } from '../modules/marketing-preferences/marketing-preferences.service';

@Controller('public/marketing')
export class PublicMarketingController {
  constructor(
    private readonly marketing: MarketingPreferencesService,
    private readonly limiter: RateLimiterService,
  ) {}

  /**
   * M5-S2/S4 (D-MKT-46): only INVALID tokens count against the (hashed-IP) budget. A valid unsubscribe is never blocked by the limiter,
   * and if the shared limiter is down the request is still processed (degraded, per-instance guard): a revocation is never lost
   * and never reported as registered when it was not. The raw IP is not stored: it only lives, hashed, as a Redis key with a TTL.
   */
  private async penalizeInvalid(req: Parameters<typeof extractTrustedClientIp>[0]): Promise<void> {
    const ip = extractTrustedClientIp(req) ?? 'unknown';
    const decision = await this.limiter.consumeBestEffort(RATE_RULES.PUBLIC_UNSUBSCRIBE_INVALID, { tenantId: PUBLIC_RATE_TENANT, subject: hashAbuseKey(ip) });
    if (!decision.allowed) throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Demasiados intentos. Probá más tarde.' }, HttpStatus.TOO_MANY_REQUESTS);
  }

  private async guarded<T>(req: Parameters<typeof extractTrustedClientIp>[0], op: () => Promise<T>): Promise<T> {
    try {
      return await op();
    } catch (error) {
      if (error instanceof NotFoundException) await this.penalizeInvalid(req);
      throw error;
    }
  }

  @Get('unsubscribe')
  unsubscribeGet(
    @Req() req: Parameters<typeof extractTrustedClientIp>[0],
    @Query(new ZodValidationPipe(publicMarketingUnsubscribeQuerySchema))
    query: PublicMarketingUnsubscribeQuery,
  ) {
    return this.guarded(req, () => this.marketing.previewUnsubscribeByToken(query.token));
  }

  @Post('unsubscribe')
  unsubscribePost(
    @Req() req: Parameters<typeof extractTrustedClientIp>[0],
    @Query(new ZodValidationPipe(publicMarketingUnsubscribeQuerySchema))
    query: PublicMarketingUnsubscribeQuery,
  ) {
    return this.guarded(req, () => this.marketing.unsubscribeByToken(query.token));
  }
}
