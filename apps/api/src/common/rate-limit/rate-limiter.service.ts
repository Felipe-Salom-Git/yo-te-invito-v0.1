import { HttpException, HttpStatus, Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { SlidingWindowRateLimiter } from '../../auth/auth-verify-email.util';
import { MemoryRateLimitStore } from './memory-rate-limit.store';
import { RedisRateLimitStore } from './redis-rate-limit.store';
import type { RateDecision, RateLimitStore, RateRule, RateSubject, Reservation } from './rate-limit.types';

export const RATE_LIMIT_STORE = Symbol('RATE_LIMIT_STORE');

/** Tenant placeholder for unauthenticated, technical keys (before any tenant is known). Never mixed with a real tenant id. */
export const PUBLIC_RATE_TENANT = '_public';

/**
 * Chooses the store from the environment. Redis when `REDIS_URL` exists. Without Redis there is NO permissive fallback: the limiter
 * answers «UNAVAILABLE» and sensitive operations are blocked. The only exception is an explicit local-development opt-in
 * (`RATE_LIMIT_DEV_MEMORY=1`) that is ignored when `NODE_ENV=production`.
 */
export function createRateLimitStore(env: Record<string, string | undefined> = process.env): RateLimitStore | null {
  if (env.REDIS_URL) return new RedisRateLimitStore(env.REDIS_URL);
  if (env.RATE_LIMIT_DEV_MEMORY === '1' && env.NODE_ENV !== 'production') {
    new Logger('RateLimiter').warn('RATE_LIMIT_DEV_MEMORY=1: in-memory limiter (NOT distributed). Local development only.');
    return new MemoryRateLimitStore();
  }
  return null;
}

/** Technical anti-abuse key for an IP: a one-way hash that lives only as a Redis key with the window TTL (never stored as evidence). */
export function hashAbuseKey(value: string): string {
  return createHash('sha256').update(`rl-abuse:${value}`).digest('hex').slice(0, 32);
}

/**
 * M5-S2 (D-MKT-46) — Distributed limiter. Atomic sliding windows shared by every instance, isolated by tenant + operation + subject.
 * FAIL CLOSED: if the store errors or does not exist the decision is `UNAVAILABLE` and `enforce` rejects with 503. There is a
 * deliberate best-effort variant for the public unsubscribe link (see `consumeBestEffort`).
 */
@Injectable()
export class RateLimiterService implements OnModuleDestroy {
  private readonly logger = new Logger(RateLimiterService.name);
  private readonly degraded = new Map<string, SlidingWindowRateLimiter>();

  constructor(@Inject(RATE_LIMIT_STORE) private readonly store: RateLimitStore | null) {}

  isConfigured(): boolean {
    return this.store !== null;
  }

  private keyOf(rule: RateRule, who: RateSubject): string {
    return `rl:v1:${who.tenantId}:${rule.scope}:${who.subject}`;
  }

  async consume(rule: RateRule, who: RateSubject, cost = 1): Promise<RateDecision> {
    if (!this.store) return { ok: false, reason: 'UNAVAILABLE' };
    if (!Number.isInteger(cost) || cost < 1 || cost > rule.limit) return { ok: false, reason: 'LIMITED', retryAfterSeconds: Math.ceil(rule.windowMs / 1000) };
    const key = this.keyOf(rule, who);
    try {
      const r = await this.store.consume(key, rule.limit, rule.windowMs, cost);
      if (!r.allowed) return { ok: false, reason: 'LIMITED', retryAfterSeconds: Math.max(1, Math.ceil(r.retryAfterMs / 1000)) };
      return { ok: true, used: r.used, reservation: { key, member: r.member, at: r.at, cost, windowMs: rule.windowMs } };
    } catch {
      // The key is not logged (it can contain a user id); only the scope.
      this.logger.error(`rate limiter unavailable (scope=${rule.scope})`);
      return { ok: false, reason: 'UNAVAILABLE' };
    }
  }

  /** Consumes or throws: 429 when limited, 503 when the limiter cannot answer (sensitive operations are blocked). */
  async enforce(rule: RateRule, who: RateSubject, cost = 1): Promise<Reservation> {
    const decision = await this.consume(rule, who, cost);
    if (decision.ok) return decision.reservation;
    if (decision.reason === 'LIMITED') {
      throw new HttpException(
        { code: 'TOO_MANY_REQUESTS', message: 'Se alcanzó el límite de operaciones. Probá de nuevo más tarde.', retryAfterSeconds: decision.retryAfterSeconds },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    throw new HttpException({ code: 'RATE_LIMITER_UNAVAILABLE', message: 'No se puede completar la operación ahora. Reintentá más tarde.' }, HttpStatus.SERVICE_UNAVAILABLE);
  }

  /** Gives back a reservation of an operation that failed after consuming (best effort; never throws). */
  async release(reservation: Reservation): Promise<void> {
    if (!this.store) return;
    try {
      await this.store.release(reservation.key, reservation.member);
    } catch {
      this.logger.warn('rate limiter release failed');
    }
  }

  /** Replaces the reserved cost by the real one (best effort; never throws). */
  async settle(reservation: Reservation, actualCost: number): Promise<void> {
    if (!this.store || actualCost >= reservation.cost) return;
    try {
      await this.store.settle(reservation.key, reservation.member, reservation.at, actualCost, reservation.windowMs);
    } catch {
      this.logger.warn('rate limiter settle failed');
    }
  }

  /**
   * ONLY for the public unsubscribe link. A valid revocation must never be lost, nor reported as registered when it was not, just
   * because the limiter is down. The unsubscribe token has 256 bits and is looked up by hash, so rate limiting is anti-flood, not
   * the access control. If the shared limiter is unavailable the request is NOT blocked: a per-instance window is applied as a
   * flood guard and the result is flagged `degraded`. Returns `allowed:false` only when a real limit (shared or local) is exceeded.
   */
  async consumeBestEffort(rule: RateRule, who: RateSubject): Promise<{ allowed: boolean; degraded: boolean }> {
    const decision = await this.consume(rule, who);
    if (decision.ok) return { allowed: true, degraded: false };
    if (decision.reason === 'LIMITED') return { allowed: false, degraded: false };
    let local = this.degraded.get(rule.scope);
    if (!local) {
      local = new SlidingWindowRateLimiter(rule.limit, rule.windowMs);
      this.degraded.set(rule.scope, local);
    }
    return { allowed: local.consume(this.keyOf(rule, who)).ok, degraded: true };
  }

  async onModuleDestroy(): Promise<void> {
    await this.store?.close?.();
  }
}
