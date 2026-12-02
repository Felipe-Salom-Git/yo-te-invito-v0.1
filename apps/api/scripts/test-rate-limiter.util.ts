/**
 * M5-S2 — Distributed rate limiter (D-MKT-46). Logical atomicity, isolation, fail-closed behaviour, best-effort public path and the
 * migration of the M4 limiters. The stores are IN MEMORY or FAKE clients: this is NOT evidence of Redis behaviour (the Lua script
 * and a real Redis are NO EJECUTADO, see the M5 QA checklist).
 * Run: pnpm --filter api run test:rate-limiter
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRateLimitStore } from '../src/common/rate-limit/memory-rate-limit.store';
import { RATE_RULES, sendBudgetRule } from '../src/common/rate-limit/rate-limit.rules';
import { RATE_LIMIT_STORE, RateLimiterService, createRateLimitStore, hashAbuseKey } from '../src/common/rate-limit/rate-limiter.service';
import { SLIDING_WINDOW_LUA, RedisRateLimitStore } from '../src/common/rate-limit/redis-rate-limit.store';
import type { RateLimitStore, RateRule } from '../src/common/rate-limit/rate-limit.types';
import { MarketingContactsError } from '../src/modules/marketing-contacts/marketing-contacts.errors';
import { MarketingQuota } from '../src/modules/marketing-contacts/marketing-quota';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const code = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as any;
const rule = (limit: number, windowMs = 60_000, scope = 'test-op'): RateRule => ({ scope, limit, windowMs });
const T1 = { tenantId: 't1', subject: 'u1' };

class BrokenStore implements RateLimitStore {
  calls = 0;
  async consume(): Promise<never> {
    this.calls += 1;
    throw new Error('ECONNREFUSED');
  }
  async release(): Promise<void> {
    throw new Error('ECONNREFUSED');
  }
  async settle(): Promise<void> {
    throw new Error('ECONNREFUSED');
  }
}

async function main() {
  // ============================================================ A. Sliding window semantics
  {
    let now = 1_000;
    const lim = new RateLimiterService(new MemoryRateLimitStore(() => now));
    const r = rule(3, 1_000);
    for (let i = 0; i < 3; i++) assert((await lim.consume(r, T1)).ok, `request ${i + 1} of 3 is allowed`);
    const blocked = await lim.consume(r, T1);
    assert(!blocked.ok && blocked.reason === 'LIMITED' && blocked.retryAfterSeconds >= 1, 'the 4th is LIMITED with a retry hint');
    now += 1_001;
    assert((await lim.consume(r, T1)).ok, 'the window slides: allowed again after it elapsed');
  }
  {
    const lim = new RateLimiterService(new MemoryRateLimitStore(() => 5));
    const r = rule(10);
    const a = await lim.consume(r, T1, 7);
    assert(a.ok, 'a cost of 7 fits in 10');
    assert(!(await lim.consume(r, T1, 4)).ok, 'cost is cumulative: 7 + 4 > 10 is rejected');
    assert((await lim.consume(r, T1, 3)).ok, '7 + 3 = 10 fits exactly');
    assert(!(await lim.consume(r, T1, 11)).ok && !(await lim.consume(r, T1, 0)).ok && !(await lim.consume(r, T1, 1.5)).ok, 'a cost above the limit, zero or fractional is rejected without touching the store');
  }

  // ============================================================ B. Isolation (tenant, user, operation)
  {
    const lim = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    const r = rule(1);
    assert((await lim.consume(r, { tenantId: 't1', subject: 'u1' })).ok, 'user 1 / tenant 1 consumes its only unit');
    assert(!(await lim.consume(r, { tenantId: 't1', subject: 'u1' })).ok, 'and is limited');
    assert((await lim.consume(r, { tenantId: 't1', subject: 'u2' })).ok, 'another user of the same tenant is NOT affected');
    assert((await lim.consume(r, { tenantId: 't2', subject: 'u1' })).ok, 'the same user id in ANOTHER tenant is NOT affected');
    assert((await lim.consume(rule(1, 60_000, 'other-op'), { tenantId: 't1', subject: 'u1' })).ok, 'another operation has its own counter');
    const scopes = Object.values(RATE_RULES).map((x) => x.scope);
    assert(new Set(scopes).size === scopes.length, 'every named rule has a unique scope (no shared counters)');
  }

  // ============================================================ C. Concurrency (logical atomicity)
  {
    const lim = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    const results = await Promise.all(Array.from({ length: 50 }, () => lim.consume(rule(10), T1)));
    assert(results.filter((d) => d.ok).length === 10, '50 concurrent consumers of a limit of 10: exactly 10 pass (never more)');
  }

  // ============================================================ D. Reserve / release / settle
  {
    const lim = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    const r = rule(5);
    const a = await lim.consume(r, T1, 5);
    if (!a.ok) throw new Error('unreachable');
    assert(!(await lim.consume(r, T1, 1)).ok, 'budget exhausted by the reservation');
    await lim.release(a.reservation);
    assert((await lim.consume(r, T1, 5)).ok, 'a released reservation charges nothing');
    const lim2 = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    const b = await lim2.consume(r, T1, 5);
    if (!b.ok) throw new Error('unreachable');
    await lim2.settle(b.reservation, 2);
    assert((await lim2.consume(r, T1, 3)).ok && !(await lim2.consume(r, T1, 1)).ok, 'settling to the real cost (2) gives back the unused 3 units');
  }

  // ============================================================ E. Fail closed
  {
    const none = new RateLimiterService(null);
    const d = await none.consume(rule(5), T1);
    assert(!d.ok && d.reason === 'UNAVAILABLE', 'no store configured => UNAVAILABLE (never allowed)');
    const e1 = await code(none.enforce(rule(5), T1));
    assert(e1?.getStatus?.() === 503 && e1.getResponse().code === 'RATE_LIMITER_UNAVAILABLE', 'enforce blocks the sensitive operation with 503');
    const broken = new BrokenStore();
    const lim = new RateLimiterService(broken);
    const d2 = await lim.consume(rule(5), T1);
    assert(!d2.ok && d2.reason === 'UNAVAILABLE' && broken.calls === 1, 'a store error (Redis down) => UNAVAILABLE, not an exception, not allowed');
    const e2 = await code(lim.enforce(rule(5), T1));
    assert(e2?.getStatus?.() === 503, 'enforce => 503 when Redis fails');
    const limited = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    await limited.enforce(rule(1), T1);
    const e3 = await code(limited.enforce(rule(1), T1));
    assert(e3?.getStatus?.() === 429 && e3.getResponse().retryAfterSeconds >= 1, 'enforce => 429 with retryAfterSeconds when limited');
    assert((await code(lim.release({ key: 'k', member: 'm', at: 1, cost: 1, windowMs: 1 }))) === null && (await code(lim.settle({ key: 'k', member: 'm', at: 1, cost: 2, windowMs: 1 }, 1))) === null, 'release/settle never throw when the store fails (best effort)');
  }

  // ============================================================ F. Store selection policy
  {
    assert(createRateLimitStore({}) === null, 'no REDIS_URL and no opt-in => no store (limiter UNAVAILABLE)');
    assert(createRateLimitStore({ RATE_LIMIT_DEV_MEMORY: '1', NODE_ENV: 'production' }) === null, 'the in-memory opt-in is IGNORED in production');
    assert(createRateLimitStore({ RATE_LIMIT_DEV_MEMORY: '1', NODE_ENV: 'development' }) instanceof MemoryRateLimitStore, 'the explicit local opt-in enables the memory store');
    assert(createRateLimitStore({ RATE_LIMIT_DEV_MEMORY: '0', NODE_ENV: 'development' }) === null, 'without the explicit opt-in there is no memory fallback');
    assert(typeof RATE_LIMIT_STORE === 'symbol', 'the store is an injection token');
  }

  // ============================================================ G. Public unsubscribe path (best effort, never loses a revocation)
  {
    const pub = { tenantId: '_public', subject: hashAbuseKey('203.0.113.9') };
    const r = rule(2, 60_000, 'pub-unsub');
    const ok = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    assert(JSON.stringify(await ok.consumeBestEffort(r, pub)) === JSON.stringify({ allowed: true, degraded: false }), 'normal path: allowed, not degraded');
    await ok.consumeBestEffort(r, pub);
    assert((await ok.consumeBestEffort(r, pub)).allowed === false, 'a real shared limit still blocks floods');
    const down = new RateLimiterService(new BrokenStore());
    const d = await down.consumeBestEffort(r, pub);
    assert(d.allowed && d.degraded, 'limiter DOWN: a valid unsubscribe is NOT blocked (so a revocation is never lost) and the result is flagged degraded');
    await down.consumeBestEffort(r, pub);
    assert((await down.consumeBestEffort(r, pub)).allowed === false, 'limiter DOWN: a per-instance flood guard still applies');
    const none = new RateLimiterService(null);
    assert((await none.consumeBestEffort(r, pub)).degraded === true, 'no store: degraded as well');
    const h = hashAbuseKey('203.0.113.9');
    assert(h.length === 32 && !h.includes('203') && h === hashAbuseKey('203.0.113.9') && h !== hashAbuseKey('203.0.113.10'), 'the abuse key is a stable one-way hash (the IP is never stored raw)');
  }

  // ============================================================ H. Redis store (fake client: protocol, NOT a real Redis)
  {
    const calls: unknown[][] = [];
    const fake = {
      on: () => undefined,
      eval: async (...args: unknown[]) => {
        calls.push(args);
        return [1, 4, 0, 1_700_000_000_000];
      },
      zrem: async (...args: unknown[]) => calls.push(['zrem', ...args]),
      multi: () => {
        const ops: unknown[][] = [];
        const chain: any = {
          zrem: (...a: unknown[]) => (ops.push(['zrem', ...a]), chain),
          zadd: (...a: unknown[]) => (ops.push(['zadd', ...a]), chain),
          pexpire: (...a: unknown[]) => (ops.push(['pexpire', ...a]), chain),
          exec: async () => (calls.push(['multi', ...ops]), []),
        };
        return chain;
      },
      disconnect: () => undefined,
    };
    const store = new RedisRateLimitStore('redis://unused', fake as never);
    const res = await store.consume('rl:v1:t1:x:u1', 10, 60_000, 4);
    assert(res.allowed && res.used === 4 && res.at === 1_700_000_000_000 && res.member.startsWith('4:'), 'consume maps the script reply');
    const args = calls[0];
    assert(args[0] === SLIDING_WINDOW_LUA && args[1] === 1 && args[2] === 'rl:v1:t1:x:u1' && args[3] === '60000' && args[4] === '10' && args[5] === '4', 'one EVAL with the key, window, limit and cost (a single atomic step)');
    await store.release('k', 'm');
    await store.settle('k', 'm', 5, 2, 1000);
    assert(calls.some((c) => c[0] === 'zrem' && c[1] === 'k') && calls.some((c) => c[0] === 'multi'), 'release (ZREM) and settle (ZREM+ZADD) use the expected commands');
    for (const token of ["redis.call('TIME')", 'ZREMRANGEBYSCORE', 'ZADD', 'PEXPIRE', 'used + cost > limit']) assert(SLIDING_WINDOW_LUA.includes(token), `the script contains «${token}»: prune, decide, record and expire in ONE atomic script (static check, NOT executed)`);
  }

  // ============================================================ I. M4 quota on the distributed limiter
  {
    const rr = rule(2, 600_000, 'q-req');
    const rows = rule(5, 3_600_000, 'q-rows');
    const store = new MemoryRateLimitStore(() => 1);
    const q = new MarketingQuota(new RateLimiterService(store), rr, rows);
    const ctx = { tenantId: 't1', userId: 'u1' };
    const a = await q.reserve(ctx, 3);
    await q.commit(a, 1);
    const b = await q.reserve(ctx, 4);
    assert(Boolean(b), 'rows are charged as delivered (1), not as reserved (3): 1 + 4 fits in 5');
    const rowsBlock = await code(q.reserve({ tenantId: 't1', userId: 'u2' }, 6));
    assert(rowsBlock instanceof MarketingContactsError && rowsBlock.code === 'QUOTA_EXCEEDED', 'asking for more rows than the budget is QUOTA_EXCEEDED');
    const third = await code(q.reserve(ctx, 1));
    assert(third instanceof MarketingContactsError && third.code === 'QUOTA_EXCEEDED' && (third.retryAfterSeconds ?? 0) > 0, 'the third request in the window is QUOTA_EXCEEDED with a retry hint');
    const q2 = new MarketingQuota(new RateLimiterService(new MemoryRateLimitStore(() => 1)), rule(10, 600_000, 'q2-req'), rows);
    const x = await q2.reserve(ctx, 5);
    await q2.release(x);
    assert(Boolean(await q2.reserve(ctx, 5)), 'a released reservation (failed attempt) charges nothing');
    const down = new MarketingQuota(new RateLimiterService(null));
    const e = await code(down.reserve(ctx, 1));
    assert(e instanceof MarketingContactsError && e.code === 'QUOTA_UNAVAILABLE', 'no Redis => the recipients view is BLOCKED (QUOTA_UNAVAILABLE), never open');
  }

  // ============================================================ J. Budget rule + static scans
  {
    const b = sendBudgetRule(0);
    const lim = new RateLimiterService(new MemoryRateLimitStore(() => 1));
    assert(!(await lim.consume(b, T1)).ok, 'a send budget of 0 never allows a send (initial value)');
    const read = (rel: string) => readFileSync(join(__dirname, '..', 'src', rel), 'utf8');
    for (const f of ['modules/marketing-contacts/marketing-contacts.controller.ts', 'modules/marketing-contacts/marketing-segments.controller.ts', 'modules/marketing-contacts/marketing-quota.ts']) {
      const src = read(f);
      assert(!src.includes('SlidingWindowRateLimiter') && !/new Map<string, number\[\]>/.test(src), `${f}: no per-instance in-memory limiter remains`);
      assert(src.includes('RateLimiterService') || src.includes('RATE_RULES'), `${f}: uses the distributed limiter`);
    }
    const mod = read('app.module.ts');
    assert(mod.includes('RateLimitModule'), 'the global RateLimitModule is registered in AppModule');
  }

  console.log('\nALL RATE LIMITER TESTS PASSED (in-memory store and fake client; Redis NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
