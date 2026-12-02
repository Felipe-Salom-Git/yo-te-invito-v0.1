import { randomUUID } from 'node:crypto';
import type { RateLimitStore, StoreConsumeResult } from './rate-limit.types';

/**
 * Sliding-window store in process memory (same semantics as the Redis script). It is NOT distributed: it exists for unit tests and
 * for an explicit local-development opt-in (`RATE_LIMIT_DEV_MEMORY=1`, never in production). It is not evidence of Redis behaviour.
 */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly entries = new Map<string, Array<{ member: string; at: number; cost: number }>>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  async consume(key: string, limit: number, windowMs: number, cost: number): Promise<StoreConsumeResult> {
    const t = this.now();
    const live = (this.entries.get(key) ?? []).filter((e) => t - e.at < windowMs);
    const used = live.reduce((sum, e) => sum + e.cost, 0);
    const member = `${cost}:${randomUUID()}`;
    if (used + cost > limit) {
      this.entries.set(key, live);
      const retryAfterMs = live.length > 0 ? live[0].at + windowMs - t : windowMs;
      return { allowed: false, used, retryAfterMs: Math.max(1, retryAfterMs), member, at: t };
    }
    live.push({ member, at: t, cost });
    this.entries.set(key, live);
    return { allowed: true, used: used + cost, retryAfterMs: 0, member, at: t };
  }

  async release(key: string, member: string): Promise<void> {
    const list = this.entries.get(key);
    if (list) this.entries.set(key, list.filter((e) => e.member !== member));
  }

  async settle(key: string, member: string, at: number, actualCost: number): Promise<void> {
    const list = this.entries.get(key);
    if (!list) return;
    const kept = list.filter((e) => e.member !== member);
    if (actualCost > 0) kept.push({ member: `${actualCost}:${randomUUID()}`, at, cost: actualCost });
    kept.sort((a, b) => a.at - b.at);
    this.entries.set(key, kept);
  }
}
