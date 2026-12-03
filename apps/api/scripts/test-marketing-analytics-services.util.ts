/**
 * M7-S2 (D-MKT-81…85) — Analytics services over an in-memory Prisma (read-only fake) and a stubbed CRM `resolve`.
 * NOT PostgreSQL: it proves the aggregation rules (periods, comparison, cohorts, privacy, tenant isolation), not the SQL.
 * Run: pnpm --filter api run test:marketing-analytics-services
 */
import { analyticsQuerySchema, type AnalyticsData, type AnalyticsEnvelope } from '@yo-te-invito/shared';
import { ActivityAnalyticsService } from '../src/modules/marketing-analytics/activity-analytics.service';
import { AnalyticsWindowService } from '../src/modules/marketing-analytics/analytics-window.service';
import { CampaignsAnalyticsService } from '../src/modules/marketing-analytics/campaigns-analytics.service';
import { CaptationAnalyticsService } from '../src/modules/marketing-analytics/captation-analytics.service';
import { ConsentsAnalyticsService } from '../src/modules/marketing-analytics/consents-analytics.service';
import { ContactsAnalyticsService } from '../src/modules/marketing-analytics/contacts-analytics.service';
import { DemographicsAnalyticsService } from '../src/modules/marketing-analytics/demographics-analytics.service';
import { MarketingAnalyticsService } from '../src/modules/marketing-analytics/marketing-analytics.service';
import { analyticsFakePrisma } from './analytics-fake-prisma.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const d = (s: string) => new Date(s);
const NOW = d('2026-12-03T15:00:00Z');
// 7d: 2026-11-27..2026-12-03 (current) and 2026-11-20..2026-11-26 (previous), Buenos Aires.
const IN = '2026-12-01T15:00:00Z';
const PREV = '2026-11-22T15:00:00Z';
const OLD = '2026-10-01T15:00:00Z';
const ctx = (tenantId: string) => ({ userId: 'mkt', tenantId, role: 'MARKETING', email: null, firstName: 'M', lastName: 'K' }) as never;
const q = (o: Record<string, unknown> = { preset: '7d' }) => analyticsQuerySchema.parse(o);

const contact = (id: string, tenantId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id, tenantId, createdAt: d(createdAt), deletedAt: null, anonymizedAt: null, linkedUserId: null, linkedAt: null, birthDate: null, city: null, fullName: 'Juan Pérez', ...extra,
});
const ev = (tenantId: string, at: string, action: string, extra: Record<string, unknown> = {}) => ({ tenantId, occurredAt: d(at), action, channel: 'EMAIL', sourceChannel: 'ADMIN_UI', actorType: 'SUBJECT', ...extra });
const camp = (id: string, tenantId: string, createdAt: string, extra: Record<string, unknown> = {}) => ({
  id, tenantId, name: `Campaña ${id}`, status: 'DRAFT', objective: null, createdByName: 'Ana', createdAt: d(createdAt), matchingCount: null, eligibleCount: null, excludedCount: null, excludedReasons: null, ...extra,
});
const rcp = (campaignId: string, contactId: string, status: string, extra: Record<string, unknown> = {}) => ({
  tenantId: 't1', campaignId, contactId, status, attempts: 1, resendCount: 0, unsubscribedAt: null, targetHint: 'j***@x.com', ...extra,
});

// ---------------------------------------------------------------- seed
const demoBirths: Array<[string | null, string | null, number]> = [
  ['1996-01-01', 'Rosario', 4], ['1996-01-01', 'rosario ', 2], // 25-34 (6), Rosario (6)
  ['1986-06-15', 'Córdoba', 3], ['1986-06-15', 'CÓRDOBA', 2], // 35-44 (5), Córdoba (5)
  ['2006-05-05', 'Salta', 2], // 18-24 (2): small
  [null, null, 3], ['2015-03-03', null, 1], // no birth date (3) and a minor (1)
];
const demo = demoBirths.flatMap(([birth, city, n], gi) =>
  Array.from({ length: n }, (_, k) => contact(`dm-${gi}-${k}`, 'tD', '2026-01-15T10:00:00Z', { birthDate: birth ? d(`${birth}T00:00:00Z`) : null, city })),
);
const tables = {
  contact: [
    contact('c1', 't1', '2026-01-10T10:00:00Z'),
    contact('c2', 't1', IN, { linkedUserId: 'u2', linkedAt: d(IN) }),
    contact('c3', 't1', PREV, { linkedUserId: 'u3', linkedAt: d(PREV) }),
    contact('c4', 't2', IN),
    contact('n1', 't3', IN), // tenant whose base started inside the period: no faithful comparison
    ...demo,
  ],
  commercialConsentEvent: [
    ev('t1', IN, 'GRANTED'), ev('t1', IN, 'GRANTED', { sourceChannel: 'DOI_CONFIRM' }), ev('t1', '2026-12-02T15:00:00Z', 'GRANTED'),
    ev('t1', IN, 'REVOKED'), ev('t1', IN, 'REVOKED', { actorType: 'ADMIN' }), ev('t1', IN, 'SUPPRESSED', { actorType: 'ADMIN' }),
    ev('t1', IN, 'REQUESTED'), ev('t1', IN, 'REQUESTED'), ev('t1', IN, 'GRANTED', { channel: 'WHATSAPP' }),
    ev('t1', PREV, 'GRANTED'), ev('t1', PREV, 'REVOKED'), ev('t1', OLD, 'GRANTED'), ev('t2', IN, 'GRANTED'),
  ],
  contactConfirmationRequest: [
    { tenantId: 't1', createdAt: d(IN), status: 'CONFIRMED', expiresAt: d('2026-12-20T00:00:00Z') },
    { tenantId: 't1', createdAt: d(IN), status: 'PENDING', expiresAt: d('2026-12-20T00:00:00Z') },
    { tenantId: 't1', createdAt: d(IN), status: 'PENDING', expiresAt: d('2026-12-02T00:00:00Z') }, // past expiry, not yet marked
    { tenantId: 't1', createdAt: d(IN), status: 'EXPIRED', expiresAt: d('2026-12-02T00:00:00Z') },
    { tenantId: 't1', createdAt: d(IN), status: 'INVALIDATED', expiresAt: d('2026-12-20T00:00:00Z') },
    { tenantId: 't1', createdAt: d(PREV), status: 'CONFIRMED', expiresAt: d('2026-12-20T00:00:00Z') },
    { tenantId: 't2', createdAt: d(IN), status: 'CONFIRMED', expiresAt: d('2026-12-20T00:00:00Z') },
  ],
  contactImport: [
    { tenantId: 't1', createdAt: d(IN), totalRows: 100, createdCount: 60, matchedCount: 20, duplicateInFileCount: 5, invalidCount: 10, conflictCount: 1, suppressedCount: 2, skippedCount: 2 },
    { tenantId: 't1', createdAt: d('2026-12-02T15:00:00Z'), totalRows: 50, createdCount: 40, matchedCount: 5, duplicateInFileCount: 0, invalidCount: 5, conflictCount: 0, suppressedCount: 0, skippedCount: 0 },
    { tenantId: 't1', createdAt: d(OLD), totalRows: 999, createdCount: 999, matchedCount: 0, duplicateInFileCount: 0, invalidCount: 0, conflictCount: 0, suppressedCount: 0, skippedCount: 0 },
  ],
  marketingCampaign: [
    camp('A', 't1', IN, { status: 'COMPLETED', objective: 'CAPTACION', matchingCount: 10, eligibleCount: 8, excludedCount: 2, excludedReasons: { CONSENT_REVOKED: 1, NO_CONSENT: 1 } }),
    camp('B', 't1', '2026-12-02T15:00:00Z', { status: 'DRAFT', excludedReasons: { NO_CONSENT: 3 } }),
    camp('D', 't1', PREV, { status: 'COMPLETED', objective: 'PROMOCION' }),
    camp('Z', 't2', IN, { status: 'COMPLETED' }),
  ],
  marketingCampaignRecipient: [
    rcp('A', 'c1', 'SENT'), rcp('A', 'c2', 'SENT', { attempts: 3, resendCount: 1 }), rcp('A', 'c3', 'FAILED', { attempts: 2 }),
    rcp('A', 'x4', 'SKIPPED', { attempts: 0 }), rcp('A', 'x5', 'PENDING', { attempts: 0 }), rcp('A', 'x6', 'SENT', { unsubscribedAt: d(IN) }),
    rcp('D', 'c1', 'SENT'), // previous period campaign: not part of the current cohort
  ],
  userFavorite: [
    { tenantId: 't1', createdAt: d(IN), entityType: 'event' }, { tenantId: 't1', createdAt: d(IN), entityType: 'event' }, { tenantId: 't1', createdAt: d(IN), entityType: 'gastro' },
    { tenantId: 't1', createdAt: d(PREV), entityType: 'event' }, { tenantId: 't2', createdAt: d(IN), entityType: 'event' },
  ],
  userExpectedEvent: [{ tenantId: 't1', createdAt: d(IN) }, { tenantId: 't1', createdAt: d(PREV) }, { tenantId: 't1', createdAt: d(PREV) }],
  userProducerFollow: [{ tenantId: 't1', createdAt: d(IN) }],
  userGastroFollow: [{ tenantId: 't1', createdAt: d(IN) }, { tenantId: 't1', createdAt: d(PREV) }],
  gastroDiscountClaim: [
    { tenantId: 't1', type: 'PUBLIC_REQUEST', createdAt: d(IN), usedAt: d(IN), userId: 'u1' }, { tenantId: 't1', type: 'PUBLIC_REQUEST', createdAt: d(IN), usedAt: null, userId: null },
    { tenantId: 't1', type: 'COURTESY', createdAt: d(IN), usedAt: d(IN), userId: null }, { tenantId: 't2', type: 'PUBLIC_REQUEST', createdAt: d(IN), usedAt: d(IN), userId: 'u9' },
  ],
  activityCouponClaim: [{ tenantId: 't1', createdAt: d(PREV), usedAt: null, userId: 'u1' }],
  review: [{ tenantId: 't1', createdAt: d(IN), hiddenFromPublic: false }, { tenantId: 't1', createdAt: d(IN), hiddenFromPublic: true }],
};
const fake = analyticsFakePrisma(tables);

// ---------------------------------------------------------------- stubs of the CRM services (their own tests cover them)
const resolveCalls: Array<Record<string, unknown>> = [];
const crm = {
  resolve: async (_tenantId: string, filters: Record<string, unknown>) => {
    resolveCalls.push(filters);
    if (filters.population === 'CONVERTED') return { complete: true, total: 2, rows: [{ linkedAt: d(IN) }, { linkedAt: d(PREV) }] };
    if (filters.population === 'EXTERNAL' && filters.createdFrom) return { complete: true, total: filters.createdFrom === '2026-11-27' ? 4 : 1, rows: [] };
    if (filters.population === 'EXTERNAL') return { complete: true, total: 7, rows: [] };
    if (filters.eligibleEmail) return { complete: true, total: 3, rows: [] };
    if (filters.consentStatus === 'GRANTED') return { complete: true, total: 5, rows: [] };
    if (filters.consentStatus === 'REVOKED') return { complete: false, reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: 5000 };
    return { complete: true, total: 1, rows: [] };
  },
};
const ok = <T>(value: T) => ({ status: 'OK' as const, value });
const captationStub = {
  stats: async () => ({ totalExternal: ok(7), eligibleExternal: ok(3), pendingConfirmation: ok(1), expiredRequests: ok(2), confirmedExternal: ok(1), convertedToUsers: ok(2), byChannel: ok([]), byDeclaredSource: ok([]), campaignAttribution: { status: 'UNAVAILABLE' as const, reason: 'no attribution' } }),
};
const statsStub = { sources: async () => ok([{ source: 'PUBLIC_SIGNUP', count: 1 }]) };
const prisma = fake.prisma as never;
const windows = new AnalyticsWindowService(prisma);
const svc = new MarketingAnalyticsService(
  windows,
  new ContactsAnalyticsService(prisma, crm as never, statsStub as never),
  new DemographicsAnalyticsService(prisma),
  new CaptationAnalyticsService(prisma, captationStub as never, crm as never),
  new ConsentsAnalyticsService(prisma, crm as never),
  new CampaignsAnalyticsService(prisma),
  new ActivityAnalyticsService(prisma),
);
const read = (tenant: string, category: never, query = q()) => svc.read(ctx(tenant), category, query, NOW);
const data = <T>(e: AnalyticsEnvelope<AnalyticsData>) => e.data as T;
const okValue = <T>(i: { status: string; value?: T }): T => {
  if (i.status !== 'OK') throw new Error(`indicator is ${i.status}`);
  return i.value as T;
};

async function main() {
  // ============================================================ A. Envelope and comparison availability
  const e1 = await read('t1', 'contacts' as never);
  assert(e1.category === 'contacts' && e1.period.from === '2026-11-27' && e1.period.to === '2026-12-03' && e1.period.timeZone === 'America/Argentina/Buenos_Aires', 'the envelope states the period and the time zone');
  assert(e1.comparison.available === true && e1.comparison.available && e1.comparison.from === '2026-11-20', 'comparison offered: the base existed before the previous period');
  const e3 = await read('t3', 'contacts' as never);
  assert(e3.comparison.available === false && e3.comparison.available === false && (e3.comparison as { reason: string }).reason === 'INSUFFICIENT_HISTORY', 'no comparison when the data starts inside the period');
  const noData = await read('t-empty', 'contacts' as never);
  assert((noData.comparison as { reason: string }).reason === 'NO_DATA', 'an empty tenant reports NO_DATA');
  let bad = '';
  try {
    await svc.read(ctx('t1'), 'contacts' as never, q({ from: '2026-11-30', to: '2026-11-01' }), NOW);
  } catch (e) {
    bad = (e as { getStatus?: () => number }).getStatus?.() === 400 ? 'HTTP400' : 'OTHER';
  }
  assert(bad === 'HTTP400', 'an invalid range is a 400 validation error');

  // ============================================================ B. Contacts
  const c = data<import('@yo-te-invito/shared').ContactsAnalytics>(e1);
  assert(c.stock.total === 3 && c.stock.registered === 2, 'stock: 3 live contacts of the tenant (the other tenants are not counted), 2 with an account');
  assert(okValue(c.stock.external) === 7 && okValue(c.stock.eligibleEmail) === 3 && okValue(c.stock.notEligibleEmail) === 0, 'external and eligible come from the CRM filters; not eligible = total - eligible (never negative)');
  assert(c.stock.activeContacts.status === 'UNAVAILABLE', '«active contacts» is declared unavailable, not zero');
  assert(c.events.newContacts.current === 1 && c.events.newContacts.previous === 1 && c.events.newContacts.delta === 0, 'new contacts: 1 now, 1 before');
  assert(c.events.newRegistrations.current === 1 && c.events.newRegistrations.previous === 1, 'new registrations count the account links of the period');
  const conv = okValue(c.events.convertedExternal);
  assert(conv.current === 1 && conv.previous === 1, 'converted external contacts are split by the link date');
  const ser = okValue(c.events.newContactsSeries);
  assert(ser.length === 7 && ser.reduce((s, p) => s + p.count, 0) === 1 && ser.find((p) => p.bucket === '2026-12-01')?.count === 1, 'the series has one zero-filled point per day');
  const c3 = data<import('@yo-te-invito/shared').ContactsAnalytics>(e3);
  assert(c3.events.newContacts.previous === null && c3.events.newContacts.deltaPct === null, 'without a faithful comparison the previous value is null (not zero)');

  // ============================================================ C. Demographics
  const dm = data<import('@yo-te-invito/shared').DemographicsAnalytics>(await read('tD', 'demographics' as never));
  const ages = okValue(dm.ageRanges);
  const byKey = Object.fromEntries(ages.buckets.map((b) => [b.key, b.count]));
  assert(dm.total === 17 && byKey['25-34'] === 6 && byKey['35-44'] === 5 && byKey['18-24'] === undefined, 'age ranges: groups of 5 or more are shown, the group of 2 (18-24) is hidden');
  assert(byKey['45-54'] === 0 && byKey['65+'] === 0, 'empty ranges stay visible as real zeros');
  assert(ages.unknown === null && ages.smallGroups === 2 + 4 && ages.minGroupSize === 5, 'the small group (2) and the unknown bucket (3 without date + 1 minor) are hidden together (2+4)');
  const cities = okValue(dm.cities);
  assert(cities.buckets.map((b) => `${b.label}:${b.count}`).join() === 'Rosario:6,Córdoba:5', 'cities are normalized (case, accents, spaces) and the small group (Salta) is hidden');
  assert(cities.smallGroups === 2 + 4 && cities.unknown === null, 'the city remainder is merged too');
  assert(dm.gender.status === 'UNAVAILABLE' && dm.province.status === 'UNAVAILABLE', 'gender and province are unavailable: there is no field and nothing is inferred');

  // ============================================================ D. Captation
  const cap = data<import('@yo-te-invito/shared').CaptationAnalytics>(await read('t1', 'captation' as never));
  assert(okValue(cap.events.incorporated).current === 4 && okValue(cap.events.incorporated).previous === 1, 'incorporated external contacts use the CRM date filter for both periods');
  const rc = cap.events.requestCohort.current;
  assert(rc.requested === 5 && rc.confirmed === 1 && rc.live === 1 && rc.lapsed === 3 && rc.confirmationRate === 20, 'requests: a PENDING one past its expiry is lapsed, never live; rate = confirmed / requested');
  assert(cap.events.requestCohort.previous?.requested === 1 && cap.events.requestCohort.previous.confirmationRate === 100, 'the previous cohort is computed the same way');
  const imp = okValue(cap.events.imports);
  assert(imp.current.imports === 2 && imp.current.totalRows === 150 && imp.current.created === 100 && imp.current.invalid === 15 && imp.previous?.imports === 0, 'import results of the period only (the old import is excluded)');
  assert(cap.campaignAttribution.status === 'UNAVAILABLE', 'attribution to campaigns stays unavailable');

  // ============================================================ E. Consents
  const co = data<import('@yo-te-invito/shared').ConsentsAnalytics>(await read('t1', 'consents' as never));
  assert(okValue(co.stock.granted) === 5 && co.stock.revoked.status === 'NOT_COMPUTABLE', 'stocks come from the CRM; a limit overflow is «not computable», never a partial figure or zero');
  const ce = okValue(co.events);
  assert(ce.granted.current === 3 && ce.granted.previous === 1 && ce.revoked.current === 2 && ce.revoked.previous === 1, 'ledger events by action in the period (Email); other tenants, other periods and WhatsApp are excluded');
  assert(ce.suppressed.current === 1 && ce.requested.current === 2 && ce.suppressionLifted.current === 0, 'suppressions and requests are counted apart; a requested event is not a grant');
  assert(ce.doubleOptInConfirmed.current === 1, 'double opt-in confirmations are the grants coming from the confirmation channel');
  assert(ce.byChannel.map((x) => `${x.key}:${x.count}`).join() === 'EMAIL:3,WHATSAPP:1', 'grants by channel');
  assert(ce.revokedByActor.map((x) => `${x.key}:${x.count}`).sort().join() === 'ADMIN:1,SUBJECT:1', 'revocations by actor');
  assert(ce.grantedSeries.reduce((s, p) => s + p.count, 0) === 3 && ce.revokedSeries.length === 7, 'event series');
  assert(okValue(co.exclusionReasons).map((r) => `${r.key}:${r.count}`).join() === 'NO_CONSENT:4,CONSENT_REVOKED:1', 'exclusion reasons are summed over the campaigns of the period');
  assert(co.stockHistory.status === 'UNAVAILABLE', 'the stock history is not reconstructed');

  // ============================================================ F. Campaigns
  const ca = data<import('@yo-te-invito/shared').CampaignsAnalytics>(await read('t1', 'campaigns' as never));
  const cm = okValue(ca.campaigns);
  assert(ca.basis === 'COHORT_CREATED_IN_PERIOD' && cm.total.current === 2 && cm.total.previous === 1, 'the unit is the cohort of campaigns created in the period');
  assert(cm.completed === 1 && cm.byStatus.length === 2 && cm.byObjective.map((x) => x.key).sort().join() === 'CAPTACION,NONE' && cm.byOwner[0].label === 'Ana' && cm.byOwner[0].count === 2, 'by status, objective (with «NONE» = unclassified) and owner');
  assert(cm.matching === 10 && cm.eligible === 8 && cm.excluded === 2, 'matching, eligible and excluded come from the campaign');
  const dv = okValue(ca.delivery);
  assert(dv.recipients === 6 && dv.uniqueContacts === 6 && dv.smtpAccepted === 3, 'recipients are rows; SMTP accepted = SENT');
  assert(dv.retries === 3 && dv.manualResends === 1 && dv.recipients !== 6 + dv.retries, 'retries (attempts beyond the first) and resends are kept apart and never added to the recipients');
  assert(dv.failed === 1 && dv.skipped === 1 && dv.waiting === 1 && dv.unsubscribed === 1 && dv.uncertain === 0, 'failed, skipped, waiting and unsubscribed');
  assert(cm.latest[0].id === 'B' && cm.latest.find((r) => r.id === 'A')?.recipients === 6 && cm.latest.find((r) => r.id === 'A')?.smtpAccepted === 3, 'the latest campaigns carry the id to open the existing detail');
  assert(ca.unavailable.status === 'UNAVAILABLE', 'opens, clicks, delivery and attribution are declared unavailable');
  const cz = data<import('@yo-te-invito/shared').CampaignsAnalytics>(await read('t2', 'campaigns' as never));
  assert(okValue(cz.campaigns).total.current === 1 && okValue(cz.delivery).recipients === 0, 'another tenant sees only its own campaigns');

  // ============================================================ G. Activity
  const ac = data<import('@yo-te-invito/shared').ActivityAnalytics>(await read('t1', 'activity' as never));
  assert(okValue(ac.favorites).total.current === 3 && okValue(ac.favorites).total.previous === 1 && okValue(ac.favorites).byEntity[0].key === 'event', 'favorites of the tenant with the split by entity');
  assert(okValue(ac.expectedEvents).current === 1 && okValue(ac.expectedEvents).previous === 2, 'expected events');
  assert(okValue(ac.follows).current === 2 && okValue(ac.follows).previous === 1, 'follows add producer and venue follows');
  const gd = okValue(ac.gastroDiscounts);
  assert(gd.requested.current === 2 && gd.used.current === 1 && gd.requestedWithAccount.current === 1, 'discounts: courtesies and other tenants are excluded');
  assert(okValue(ac.activityCoupons).requested.current === 0 && okValue(ac.activityCoupons).requested.previous === 1, 'coupons');
  assert(okValue(ac.reviews).current === 1, 'only reviews visible to the public');
  assert(ac.unavailable.some((u) => u.key === 'activeUsers') && ac.unavailable.some((u) => u.key === 'byProducer'), 'what cannot be shown is declared, with its reason');

  // ============================================================ H. Privacy and read-only
  const everything = JSON.stringify(await Promise.all(['contacts', 'demographics', 'captation', 'consents', 'campaigns', 'activity'].map((cat) => read('t1', cat as never))))
    + JSON.stringify(await read('tD', 'demographics' as never));
  assert(!/@|Juan|Pérez|j\*\*\*|targetHint|contactId|userId|tenantId|u[0-9]\b/.test(everything), 'no response carries a name, an email, a masked address or an identifier');
  assert(fake.calls.selects.every((s) => s.select === null || !s.select.some((f) => /email|phone|fullName|firstName|lastName|targetHint|linkedUserId|userId/.test(f))), 'no personal column was ever selected');
  assert(!('create' in prisma.contact) && !('update' in prisma.contact) && !('delete' in prisma.contact), 'the fake has no write method: a write attempt would have failed the run');
  console.log('ALL OK');
}

main().catch((err) => {
  console.error('FAIL (exception):', err);
  process.exit(1);
});
