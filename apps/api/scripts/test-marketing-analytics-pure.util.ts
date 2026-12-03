/**
 * M7-S2 (D-MKT-83/84) — Pure pieces of the Marketing analytics (period, buckets, comparison, age ranges, small-group protection)
 * and the static guardians of the module (read-only, no personal column, no write, no duplicated consent logic).
 * Pure functions and source scans, NOT PostgreSQL. Run: pnpm --filter api run test:marketing-analytics-pure
 */
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AnalyticsPeriodError,
  analyticsQuerySchema,
  ageRangeKey,
  bucketKey,
  buildSeries,
  eventMetric,
  normalizeCity,
  protectSmallGroups,
  rangeInstants,
  resolveAnalyticsPeriod,
  type DistributionBucket,
} from '@yo-te-invito/shared';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const q = (o: Record<string, unknown>) => analyticsQuerySchema.parse(o);
const NOW = new Date('2026-12-03T15:00:00Z');
const throwsPeriod = (o: Record<string, unknown>, now = NOW): string | null => {
  try {
    resolveAnalyticsPeriod(q(o), now);
    return null;
  } catch (e) {
    return e instanceof AnalyticsPeriodError ? e.field : 'OTHER';
  }
};

// ============================================================ A. Period
const p7 = resolveAnalyticsPeriod(q({ preset: '7d' }), NOW);
assert(p7.from === '2026-11-27' && p7.to === '2026-12-03' && p7.days === 7 && p7.granularity === 'DAY' && p7.preset === '7d', '7d = 7 calendar days ending today, daily');
assert(p7.previous.from === '2026-11-20' && p7.previous.to === '2026-11-26' && p7.previous.days === 7, 'the previous period is the 7 days right before');
assert(p7.timeZone === 'America/Argentina/Buenos_Aires', 'the time zone is declared');
assert(resolveAnalyticsPeriod(q({}), NOW).preset === '30d', 'default preset = 30d');
const p90 = resolveAnalyticsPeriod(q({ preset: '90d' }), NOW);
const p12 = resolveAnalyticsPeriod(q({ preset: '12m' }), NOW);
assert(p90.days === 90 && p90.granularity === 'WEEK' && p12.days === 365 && p12.granularity === 'MONTH' && p12.from === '2025-12-04', '90d weekly; 12m = 365 days, monthly');
const custom = resolveAnalyticsPeriod(q({ from: '2026-11-01', to: '2026-11-30' }), NOW);
assert(custom.preset === null && custom.days === 30 && custom.previous.from === '2026-10-02' && custom.previous.to === '2026-10-31', 'custom range keeps an equivalent previous period');
const i = rangeInstants(p7);
assert(i.gte.toISOString() === '2026-11-27T03:00:00.000Z' && i.lt.toISOString() === '2026-12-04T03:00:00.000Z', 'instants are 00:00 Buenos Aires (UTC-3), end exclusive');
assert(resolveAnalyticsPeriod(q({ preset: '7d' }), new Date('2026-12-04T01:00:00Z')).to === '2026-12-03', '22:00 in Buenos Aires is still the 3rd (not the UTC day)');
assert(resolveAnalyticsPeriod(q({ preset: '7d' }), new Date('2026-12-04T03:30:00Z')).to === '2026-12-04', '00:30 in Buenos Aires is already the 4th');
assert(throwsPeriod({ from: '2026-11-30', to: '2026-11-01' }) === 'from', 'from after to is rejected');
assert(throwsPeriod({ from: '2026-11-01', to: '2026-12-10' }) === 'to', 'a future end is rejected');
assert(throwsPeriod({ from: '2025-01-01', to: '2026-12-03' }) === 'to', 'a range over 366 days is rejected');
assert(throwsPeriod({ from: '2026-02-30', to: '2026-03-02' }) === 'from', 'a nonexistent date is rejected');
assert(resolveAnalyticsPeriod(q({ from: '2025-12-03', to: '2026-12-03' }), NOW).days === 366, 'exactly 366 days is accepted');
assert(!analyticsQuerySchema.safeParse({ preset: '7d', from: '2026-11-01', to: '2026-11-02' }).success, 'a preset and a range together are rejected');
assert(!analyticsQuerySchema.safeParse({ from: '2026-11-01' }).success, 'a range needs both ends');
assert(!analyticsQuerySchema.safeParse({ preset: '1y' }).success && !analyticsQuerySchema.safeParse({ preset: '7d', tenantId: 'x' }).success, 'unknown presets and extra keys (tenantId) are rejected');

// ============================================================ B. Buckets, series and comparison
assert(bucketKey('2026-12-03', 'WEEK') === '2026-11-30' && bucketKey('2026-11-30', 'WEEK') === '2026-11-30' && bucketKey('2026-12-06', 'WEEK') === '2026-11-30', 'weeks start on Monday');
assert(bucketKey('2026-12-03', 'MONTH') === '2026-12' && bucketKey('2026-12-03', 'DAY') === '2026-12-03', 'month and day keys');
const series = buildSeries(p7, 'DAY', [new Date('2026-12-01T12:00:00Z'), new Date('2026-12-04T02:00:00Z'), new Date('2026-11-27T02:00:00Z')]);
assert(series.length === 7 && series.reduce((s, p) => s + p.count, 0) === 2, 'the series is zero-filled and ignores what falls outside');
assert(series.find((p) => p.bucket === '2026-12-03')?.count === 1 && series.find((p) => p.bucket === '2026-12-01')?.count === 1, 'an instant is bucketed by its Buenos Aires day');
assert(eventMetric(10, 8).delta === 2 && eventMetric(10, 8).deltaPct === 25, 'comparison: +2 / +25 %');
assert(eventMetric(5, 0).deltaPct === null && eventMetric(5, 0).delta === 5, 'a percentage over a zero base is undefined (null), never infinity');
assert(eventMetric(5, null).previous === null && eventMetric(5, null).delta === null && eventMetric(5, null).deltaPct === null, 'without comparison there is no previous value, delta or percentage');
assert(eventMetric(0, 4).deltaPct === -100, 'a drop to zero is -100 %');

// ============================================================ C. Age ranges and cities
assert(ageRangeKey(new Date('1996-01-01T00:00:00Z'), NOW) === '25-34' && ageRangeKey(new Date('1986-06-15T00:00:00Z'), NOW) === '35-44', 'age range from the birth date');
assert(ageRangeKey('1961-12-03', NOW) === '65+' && ageRangeKey('1961-12-04', NOW) === '55-64', 'the birthday decides the range (65 today, 64 tomorrow)');
assert(ageRangeKey('2015-03-03', NOW) === '<18', 'a minor is kept apart from the age ranges');
assert(ageRangeKey(null, NOW) === null && ageRangeKey('2999-01-01', NOW) === null, 'unknown or invalid birth date => no range');
const c1 = normalizeCity('  CÓRDOBA ');
const c2 = normalizeCity('córdoba');
assert(c1?.key === 'cordoba' && c1.key === c2?.key && c1.label === 'Córdoba', 'cities that differ only in case, accents or spaces are the same group; the label keeps the accent');
assert(normalizeCity('   ') === null && normalizeCity(null) === null, 'an empty city is unknown');

// ============================================================ D. Small groups
const B = (key: string, count: number): DistributionBucket => ({ key, label: key, count });
const d1 = protectSmallGroups([B('A', 10), B('B', 7), B('C', 2)], 0);
assert(d1.total === 19 && d1.buckets.length === 1 && d1.buckets[0].key === 'A' && d1.smallGroups === 9, 'a lone small group is merged with the smallest visible one (complementary suppression)');
const d2 = protectSmallGroups([B('A', 10), B('B', 7), B('C', 3), B('D', 3)], 0);
assert(d2.buckets.map((b) => b.key).join() === 'A,B' && d2.smallGroups === 6, 'two small groups that add up to the minimum stay merged');
const d3 = protectSmallGroups([B('A', 10), B('Z', 0), B('C', 2)], 0);
assert(d3.buckets.some((b) => b.key === 'Z' && b.count === 0), 'an empty bucket stays visible: it identifies nobody');
const d4 = protectSmallGroups([B('A', 10), B('B', 9)], 3);
assert(d4.unknown === null && d4.smallGroups >= 5, 'a small «unknown» bucket is hidden and never recoverable by subtraction');
assert(protectSmallGroups([B('A', 10)], 12).unknown === 12, 'a large «unknown» bucket is shown');
let seed = 7;
const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
let invariantOk = true;
for (let t = 0; t < 500; t++) {
  const buckets = Array.from({ length: 1 + rnd(7) }, (_, k) => B(`b${k}`, rnd(14)));
  const unknown = rnd(9);
  const d = protectSmallGroups(buckets, unknown);
  const shown = d.buckets.reduce((s, b) => s + b.count, 0) + (d.unknown ?? 0);
  const visibleOk = d.buckets.every((b) => b.count >= 5 || b.count === 0);
  const unknownOk = d.unknown === null || d.unknown === 0 || d.unknown >= 5;
  const total = buckets.reduce((s, b) => s + b.count, 0) + unknown;
  const hiddenOk = d.smallGroups === 0 || d.smallGroups >= 5 || shown === 0 || total < 5 || d.buckets.every((b) => b.count === 0);
  if (!(shown + d.smallGroups === total && visibleOk && unknownOk && hiddenOk)) invariantOk = false;
}
assert(invariantOk, '500 random distributions: totals add up, every visible group has 0 or >= 5 people, a hidden remainder is never a lone small number');

// ============================================================ E. Static guardians of the module
const dir = join(__dirname, '..', 'src', 'modules', 'marketing-analytics');
const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
const src = Object.fromEntries(files.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
const all = Object.values(src).join('\n');
assert(files.length >= 9, 'the analytics module exists');
assert(!/\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/.test(all) && !/\$(executeRaw|queryRaw|transaction)/.test(all), 'READ-ONLY: no Prisma write, raw SQL or transaction');
assert(!/EmailQueueService|nodemailer|ConsentService|CommercialEligibilityService|SegmentsService|MarketingCampaignsService|publish\(|enqueue|\.add\(/.test(all), 'no consent change, eligibility reimplementation, mail, queue or campaign engine is touched');
assert(!/select:\s*\{[^}]*\b(email|phone|fullName|firstName|lastName|targetHint|tokenHash|linkedUserId|userId|identityId|accessToken|qrToken|shortCode)\b/.test(all.replace(/\s+/g, ' ')), 'no personal or identifying column is ever selected');
assert(!/\bfetch\(|axios|https?:\/\//.test(all), 'no external call');
const ctl = src['marketing-analytics.controller.ts'];
assert(/@Get\(/.test(ctl) && !/@(Post|Put|Patch|Delete)\(/.test(ctl), 'the controller exposes only GET');
assert(/JwtOrDevAuthGuard, MarketingGuard/.test(ctl) && /private, no-store/.test(ctl) && /RATE_RULES\.ANALYTICS_READ/.test(ctl), 'guards, private no-store and the distributed limiter');
assert(/analyticsQuerySchema/.test(ctl) && /ANALYTICS_CATEGORIES/.test(ctl) && !/tenantId\s*[:=]\s*(query|rawQuery|body|req)/.test(ctl), 'strict Zod on category and query; the tenant is never taken from the request');
assert(/tenantId: ctx\.tenantId|tenantId,/.test(all) && !/where:\s*\{\s*\}/.test(all), 'queries are scoped by tenant');
const root = join(__dirname, '..');
assert(/MarketingAnalyticsModule/.test(readFileSync(join(root, 'src', 'app.module.ts'), 'utf8')), 'the module is registered');
assert(/ANALYTICS_READ/.test(readFileSync(join(root, 'src', 'common', 'rate-limit', 'rate-limit.rules.ts'), 'utf8')), 'the limiter rule exists');
try {
  const changed = execSync('git diff --name-only a248548 -- apps/api/prisma', { cwd: root, encoding: 'utf8' }).trim();
  assert(changed === '', 'no schema or migration change since the start of M7');
} catch {
  console.log('SKIP: git is not available to check the schema');
}
console.log('ALL OK');
