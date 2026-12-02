import { Global, Module } from '@nestjs/common';
import { RATE_LIMIT_STORE, RateLimiterService, createRateLimitStore } from './rate-limiter.service';

/** M5-S2 — Global module: one shared limiter (Redis) for the whole API. */
@Global()
@Module({
  providers: [{ provide: RATE_LIMIT_STORE, useFactory: () => createRateLimitStore() }, RateLimiterService],
  exports: [RateLimiterService],
})
export class RateLimitModule {}
