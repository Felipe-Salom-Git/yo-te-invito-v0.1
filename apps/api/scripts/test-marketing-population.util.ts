/**
 * M5.3-S2 (D-MKT-72…74) — Population, declared-source and confirmation filters + the derived labels of the list.
 * In-memory Prisma, NOT PostgreSQL. Run: pnpm --filter api run test:marketing-population
 */
import { contactFiltersSchema, contactPagingSchema, requiresCandidateEvaluation, segmentFiltersSchema, type ContactFilters } from '@yo-te-invito/shared';
import { ContactEligibilityBatchService } from '../src/modules/marketing-contacts/contact-eligibility-batch.service';
import { deriveConfirmation, derivePopulation } from '../src/modules/marketing-contacts/contact-population.util';
import { MarketingAudit } from '../src/modules/marketing-contacts/marketing-audit';
import { MarketingContactsService } from '../src/modules/marketing-contacts/marketing-contacts.service';
import { setup, withText } from './consent-fixture.util';
import { readFacade } from './marketing-read-fake.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const REF = new Date('2026-12-02T15:00:00Z');
const CTX = { userId: 'mkt', tenantId: 't1', role: 'MARKETING', email: null, firstName: 'M', lastName: 'K' } as const;
const filt = (o: Record<string, unknown> = {}): ContactFilters => contactFiltersSchema.parse(o);
const page = (o: Record<string, unknown> = {}) => contactPagingSchema.parse(o);

async function main() {
  // ============================================================ A. Pure derivations
  const d = (s: string) => new Date(s);
  assert(derivePopulation({ linkedUserId: null, linkedAt: null, firstExternalAt: null }) === null, 'no account and no external capture => no population');
  assert(derivePopulation({ linkedUserId: null, linkedAt: null, firstExternalAt: d('2026-11-01') }) === 'EXTERNAL', 'no account + external capture => EXTERNAL');
  assert(derivePopulation({ linkedUserId: 'u', linkedAt: d('2026-11-10'), firstExternalAt: null }) === 'REGISTERED', 'account without external capture => REGISTERED');
  assert(derivePopulation({ linkedUserId: 'u', linkedAt: d('2026-11-10'), firstExternalAt: d('2026-11-01') }) === 'CONVERTED', 'external capture BEFORE the link => CONVERTED');
  assert(derivePopulation({ linkedUserId: 'u', linkedAt: d('2026-11-10'), firstExternalAt: d('2026-11-20') }) === 'REGISTERED', 'external capture AFTER the link is not evidence of a conversion');
  const L = (status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'INVALIDATED', at: string) => ({ status, expiresAt: d(at) });
  assert(deriveConfirmation([], REF) === 'NOT_REQUESTED', 'no requests => NOT_REQUESTED');
  assert(deriveConfirmation([L('PENDING', '2026-12-03T00:00:00Z')], REF) === 'PENDING', 'live request => PENDING');
  assert(deriveConfirmation([L('PENDING', '2026-12-01T00:00:00Z')], REF) === 'EXPIRED', 'PENDING past its expiry (not yet marked) => EXPIRED');
  assert(deriveConfirmation([L('EXPIRED', '2026-11-01T00:00:00Z'), L('INVALIDATED', '2026-11-02T00:00:00Z')], REF) === 'EXPIRED', 'lapsed/invalidated => EXPIRED');
  assert(deriveConfirmation([L('EXPIRED', '2026-11-01T00:00:00Z'), L('PENDING', '2026-12-03T00:00:00Z')], REF) === 'PENDING', 'a live request after an expired one => PENDING');
  assert(deriveConfirmation([L('CONFIRMED', '2026-11-01T00:00:00Z'), L('EXPIRED', '2026-11-05T00:00:00Z')], REF) === 'CONFIRMED', 'CONFIRMED wins');

  // ============================================================ B. Contract
  assert(!contactFiltersSchema.safeParse({ population: 'REGISTERED', account: 'NO_ACCOUNT' }).success, 'population REGISTERED contradicts account NO_ACCOUNT');
  assert(!contactFiltersSchema.safeParse({ population: 'CONVERTED', account: 'NO_ACCOUNT' }).success, 'population CONVERTED contradicts account NO_ACCOUNT');
  assert(!contactFiltersSchema.safeParse({ population: 'EXTERNAL', account: 'REGISTERED' }).success, 'population EXTERNAL contradicts account REGISTERED');
  assert(contactFiltersSchema.safeParse({ population: 'EXTERNAL', account: 'NO_ACCOUNT', confirmation: 'PENDING', declaredSource: 'IN_PERSON' }).success, 'consistent combinations are accepted');
  assert(!contactFiltersSchema.safeParse({ population: 'EVERYONE' }).success && !contactFiltersSchema.safeParse({ confirmation: 'MAYBE' }).success && !contactFiltersSchema.safeParse({ declaredSource: 'x@y.com' }).success, 'unknown values are rejected');
  assert(segmentFiltersSchema.safeParse({ population: 'EXTERNAL' }).success, 'a saved segment may store the new criteria');
  assert(!segmentFiltersSchema.safeParse({ population: 'EXTERNAL', email: 'a@b.com' }).success, 'a segment still cannot store an email');
  assert(segmentFiltersSchema.safeParse({ account: 'REGISTERED' }).success, 'segments saved before M5.3 remain valid');
  assert(requiresCandidateEvaluation(filt({ population: 'CONVERTED' })) && !requiresCandidateEvaluation(filt({ population: 'EXTERNAL', confirmation: 'PENDING', declaredSource: 'WEB_FORM' })), 'only CONVERTED needs the in-memory evaluation');

  // ============================================================ C. Filters over the base (in-memory Prisma)
  const s = setup();
  await withText(s);
  const facade = readFacade(s.db);
  const svc = new MarketingContactsService(facade.prisma as never, new ContactEligibilityBatchService(facade.prisma as never), new MarketingAudit(facade.prisma as never));
  const list = (f: Record<string, unknown> = {}) => svc.list(CTX as never, filt(f), page(), REF);
  const ids = (r: { items: { id: string }[] }) => r.items.map((i) => i.id).sort();
  let n = 0;
  const contact = (id: string, linked: string | null, linkedAt: Date | null, createdAt = '2026-11-15T12:00:00Z') => {
    s.db.seed('contact', { id, tenantId: 't1', fullName: id, fullNameTrust: 'CAPTURED', createdAt: new Date(createdAt), ...(linked ? { linkedUserId: linked, linkedAt, linkMethod: 'VERIFIED_EMAIL' } : {}) });
    s.db.seed('contactIdentity', { id: `i-${id}`, tenantId: 't1', contactId: id, type: 'EMAIL', valueNormalized: `${id}@example.com`, emailUniqueKey: `${id}@example.com`, isPrimary: true, primaryKey: 'EMAIL' });
  };
  const inter = (contactId: string, source: string, at: string, declaredSource: string | null = null) =>
    s.db.seed('contactInteraction', { id: `x${++n}`, tenantId: 't1', contactId, kind: 'CAPTURE', sourceChannel: source, outcome: 'CREATED', requestKey: `req-${String(n).padStart(8, '0')}`, occurredAt: new Date(at), declaredSource });
  // Rows must satisfy the (re-implemented) CHECKs of the request table: a 48 h window, an active key only while PENDING, etc.
  const request = (contactId: string, status: string, expiresAt: string) => {
    const pending = status === 'PENDING';
    const exp = new Date(expiresAt);
    return s.db.seed('contactConfirmationRequest', {
      id: `r${++n}`, tenantId: 't1', contactId, identityId: `i-${contactId}`, status, expiresAt: exp, createdAt: new Date(exp.getTime() - 3600_000),
      purpose: 'COMMERCIAL_PROMOTIONS', origin: 'PUBLIC_SIGNUP', tokenHash: n.toString(16).padStart(64, '0'), textVersionId: 'tv',
      activeKey: pending ? `${contactId}:i-${contactId}:EMAIL:COMMERCIAL_PROMOTIONS` : null,
      resolvedAt: pending ? null : new Date(exp.getTime() - 1800_000), resolutionCode: pending ? null : status === 'CONFIRMED' ? 'CONFIRMED' : 'EXPIRED',
      consentEventId: status === 'CONFIRMED' ? 'ev1' : null,
    });
  };

  contact('e-manual', null, null);
  inter('e-manual', 'MARKETING_MANUAL', '2026-11-10T10:00:00Z', 'IN_PERSON');
  contact('e-import', null, null, '2026-11-20T12:00:00Z');
  inter('e-import', 'MARKETING_IMPORT', '2026-11-20T10:00:00Z', 'WEB_FORM');
  contact('e-public', null, null);
  inter('e-public', 'PUBLIC_SIGNUP', '2026-11-25T10:00:00Z', 'PUBLIC_SIGNUP');
  contact('conv', 'conv-user', new Date('2026-11-30T10:00:00Z'));
  s.db.seed('user', { id: 'conv-user', tenantId: 't1', role: 'USER', email: 'conv@example.com', emailVerified: new Date('2026-11-30T10:00:00Z') });
  inter('conv', 'MARKETING_IMPORT', '2026-11-10T10:00:00Z', 'WEB_FORM');
  contact('late', 'late-user', new Date('2026-11-01T10:00:00Z'));
  s.db.seed('user', { id: 'late-user', tenantId: 't1', role: 'USER', email: 'late@example.com', emailVerified: new Date('2026-11-01T10:00:00Z') });
  inter('late', 'MARKETING_MANUAL', '2026-11-20T10:00:00Z', 'IN_PERSON'); // captured AFTER it had an account: not a conversion
  request('e-public', 'PENDING', '2026-12-03T10:00:00Z'); // live
  request('e-import', 'PENDING', '2026-11-30T10:00:00Z'); // past its expiry, never marked
  request('e-manual', 'EXPIRED', '2026-11-12T10:00:00Z');
  request('conv', 'CONFIRMED', '2026-11-11T10:00:00Z');

  assert(JSON.stringify(ids(await list({ population: 'EXTERNAL' }))) === '["e-import","e-manual","e-public"]', 'EXTERNAL = no account + external capture (not the seeded users, not the contact that only has an account)');
  assert(JSON.stringify(ids(await list({ population: 'REGISTERED' }))) === '["c-ana","c-bob","conv","late"]', 'REGISTERED = every linked account (converted ones included)');
  assert(JSON.stringify(ids(await list({ population: 'CONVERTED' }))) === '["conv"]', 'CONVERTED needs the capture BEFORE the link (the contact captured after its account is excluded)');
  assert((await list({ population: 'CONVERTED' })).total === 1, 'the total of CONVERTED matches the list');
  const all = await list();
  const pop = (id: string) => all.items.find((i) => i.id === id)?.population;
  assert(pop('e-manual') === 'EXTERNAL' && pop('conv') === 'CONVERTED' && pop('late') === 'REGISTERED' && pop('c-lead') === null, 'the label of each contact equals the filter that selects it');
  assert(JSON.stringify(ids(await list({ declaredSource: 'IN_PERSON' }))) === '["e-manual","late"]', 'declared source filter');
  assert(JSON.stringify(ids(await list({ population: 'EXTERNAL', declaredSource: 'WEB_FORM' }))) === '["e-import"]', 'population and declared source combine');
  assert(JSON.stringify(ids(await list({ confirmation: 'PENDING' }))) === '["e-public"]', 'PENDING = a LIVE request only (an unmarked, past-expiry one is not pending)');
  assert(JSON.stringify(ids(await list({ confirmation: 'EXPIRED' }))) === '["e-import","e-manual"]', 'EXPIRED = lapsed requests, including a PENDING one past its expiry');
  assert(JSON.stringify(ids(await list({ confirmation: 'CONFIRMED' }))) === '["conv"]', 'CONFIRMED');
  assert(!ids(await list({ confirmation: 'NOT_REQUESTED' })).includes('e-public') && ids(await list({ confirmation: 'NOT_REQUESTED' })).includes('late'), 'NOT_REQUESTED = no request at all');
  const conf = (id: string) => all.items.find((i) => i.id === id)?.confirmation;
  assert(conf('e-public') === 'PENDING' && conf('e-import') === 'EXPIRED' && conf('conv') === 'CONFIRMED' && conf('late') === 'NOT_REQUESTED', 'the confirmation label equals the filter that selects it');
  assert(JSON.stringify(ids(await list({ population: 'EXTERNAL', createdFrom: '2026-11-18', createdTo: '2026-11-22' }))) === '["e-import"]', 'incorporation date range over external contacts');
  assert(JSON.stringify(ids(await list({ population: 'EXTERNAL', eligibleEmail: true }))) === '[]', 'external contacts without a granted consent are not eligible (the filter never grants)');

  // the list never exposes the identifiers behind the derivations
  const json = JSON.stringify(all);
  assert(!json.includes('tokenHash') && !json.includes('linkedUserId') && !json.includes('declaredSource') && !json.includes('conv-user'), 'the payload exposes only the derived labels');

  // ============================================================ D. Tenant isolation
  s.db.seed('contact', { id: 'other-ext', tenantId: 't2', fullName: 'x', fullNameTrust: 'CAPTURED' });
  s.db.seed('contactInteraction', { id: 'ox', tenantId: 't2', contactId: 'other-ext', kind: 'CAPTURE', sourceChannel: 'MARKETING_MANUAL', outcome: 'CREATED', requestKey: 'req-99999999', occurredAt: new Date('2026-11-01T00:00:00Z'), declaredSource: 'IN_PERSON' });
  assert(!ids(await list({ population: 'EXTERNAL' })).includes('other-ext'), 'another tenant never appears in a population filter');

  console.log('ALL OK: marketing population filters');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
