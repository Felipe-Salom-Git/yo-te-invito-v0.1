import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import type { RateLimitStore, StoreConsumeResult } from './rate-limit.types';

/**
 * Atomic sliding window on a sorted set. One script = one atomic step: prune, sum, decide, record. Time comes from Redis
 * (`TIME`), so instances with different clocks agree. Members are `<cost>:<uuid>`, scored by the Redis timestamp in ms.
 * Returns {allowed, used, retryAfterMs, now}.
 */
export const SLIDING_WINDOW_LUA = `
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local window = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local member = ARGV[4]
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local entries = redis.call('ZRANGE', KEYS[1], 0, -1, 'WITHSCORES')
local used = 0
local oldest = nil
for i = 1, #entries, 2 do
  used = used + tonumber(string.match(entries[i], '^(%d+):'))
  if oldest == nil then oldest = tonumber(entries[i + 1]) end
end
if used + cost > limit then
  local retry = window
  if oldest ~= nil then retry = oldest + window - now end
  if retry < 1 then retry = 1 end
  return {0, used, retry, now}
end
redis.call('ZADD', KEYS[1], now, member)
redis.call('PEXPIRE', KEYS[1], window)
return {1, used + cost, 0, now}
`;

/**
 * M5-S2 (D-MKT-46) — Redis-backed store (production). Reuses `ioredis` (already a dependency). It fails FAST: no offline queue and
 * one retry per command, so an unavailable Redis surfaces as an error the limiter turns into «UNAVAILABLE» (fail closed).
 * NOTE: the Lua script was NOT executed against a real Redis in this stage (NO EJECUTADO); see the M5 QA checklist.
 */
export class RedisRateLimitStore implements RateLimitStore {
  private readonly redis: Redis;

  constructor(url: string, client?: Redis) {
    this.redis =
      client ??
      new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2_000, commandTimeout: 1_500, lazyConnect: false });
    // An error event without a listener would crash the process: the failure is reported per command instead.
    this.redis.on('error', () => undefined);
  }

  async consume(key: string, limit: number, windowMs: number, cost: number): Promise<StoreConsumeResult> {
    const member = `${cost}:${randomUUID()}`;
    const raw = (await this.redis.eval(SLIDING_WINDOW_LUA, 1, key, String(windowMs), String(limit), String(cost), member)) as number[];
    return { allowed: raw[0] === 1, used: Number(raw[1]), retryAfterMs: Number(raw[2]), member, at: Number(raw[3]) };
  }

  async release(key: string, member: string): Promise<void> {
    await this.redis.zrem(key, member);
  }

  async settle(key: string, member: string, at: number, actualCost: number, windowMs: number): Promise<void> {
    const pipeline = this.redis.multi().zrem(key, member);
    if (actualCost > 0) pipeline.zadd(key, at, `${actualCost}:${randomUUID()}`).pexpire(key, windowMs);
    await pipeline.exec();
  }

  async close(): Promise<void> {
    this.redis.disconnect();
  }
}
