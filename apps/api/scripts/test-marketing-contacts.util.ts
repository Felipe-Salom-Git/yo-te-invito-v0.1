/**
 * M4-S2 — MarketingContactsService: tenant isolation, masking, filters (incl. negative ones), paging, candidate limit,
 * audited detail/history, read-only guarantee and query budget. In-memory Prisma, NOT PostgreSQL.
 * Run: pnpm --filter api run test:marketing-contacts
 */
import { MARKETING_CANDIDATE_LIMIT, contactFiltersSchema, contactPagingSchema, type ContactFilters } from '@yo-te-invito/shared';
import { ContactEligibilityBatchService } from '../src/modules/marketing-contacts/contact-eligibility-batch.service';
import { MarketingAudit } from '../src/modules/marketing-contacts/marketing-audit';
import { MarketingContactsError } from '../src/modules/marketing-contacts/marketing-contacts.errors';
import { MarketingContactsService } from '../src/modules/marketing-contacts/marketing-contacts.service';
import { VERIFIED, base, grant, setup, withText } from './consent-fixture.util';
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

const mktLogs = (s: ReturnType<typeof setup>) => s.db.rows('auditLog').filter((l) => String(l.action).startsWith('MARKETING_'));

async function fixture() {
  const s = setup();
  const v = await withText(s);
  const facade = readFacade(s.db);
  const audit = new MarketingAudit(facade.prisma as never);
  const svc = new MarketingContactsService(facade.prisma as never, new ContactEligibilityBatchService(facade.prisma as never), audit);
  const list = (f: Record<string, unknown> = {}, p: Record<string, unknown> = {}) => svc.list(CTX as never, filt(f), page(p), REF);
  const idsOf = (r: { items: { id: string }[] }) => r.items.map((i) => i.id).sort();
  return { s, v, facade, svc, list, idsOf };
}

async function main() {
  // ============================================================ A. Isolation, masking, no personal data in the list
  {
    const { list, idsOf, s } = await fixture();
    const r = await list();
    assert(r.calculation.complete && r.total === 3 && JSON.stringify(idsOf(r)) === '["c-ana","c-bob","c-lead"]', 'the list only has contacts of the caller tenant (the t2 contact is absent)');
    const json = JSON.stringify(r);
    assert(!json.includes('ana@example.com') && !json.includes('bob@example.com') && !json.includes('lead@example.com'), 'the list payload never contains a complete email');
    assert(!json.includes('5491155550000') && !json.includes('1990-05-10'), 'the list payload never contains a complete phone or a birth date');
    const ana = r.items.find((i) => i.id === 'c-ana')!;
    assert(ana.emailMasked === 'a***@example.com' && ana.phoneMasked?.endsWith('0000') === true && ana.phoneMasked.includes('•'), 'email and phone are masked by the backend');
    assert(ana.age === 36 && ana.hasAccount && ana.emailVerified, 'age is calculated, account and verification are reported');
    const lead = r.items.find((i) => i.id === 'c-lead')!;
    assert(!lead.hasAccount && !lead.emailVerified && lead.phoneMasked === null, 'a lead without account/phone/verification is shown as such');
    assert(!('userId' in ana) && !('linkedUserId' in ana) && !('tenantId' in ana) && !('birthDate' in ana), 'internal identifiers are not exposed');
    assert(ana.whatsapp.eligible === false && ana.whatsapp.reasons.includes('CHANNEL_UNAVAILABLE'), 'WhatsApp is reported as unavailable');
    // deleted / anonymized contacts never reach a commercial listing
    await (s.db.prisma as any).contact.update({ where: { id: 'c-bob' }, data: { deletedAt: new Date('2026-11-30') } });
    await (s.db.prisma as any).contact.update({ where: { id: 'c-lead' }, data: { anonymizedAt: new Date('2026-11-30'), fullName: null, fullNameTrust: null, birthDate: null, birthDateTrust: null } });
    const after = await list();
    assert(JSON.stringify(idsOf(after)) === '["c-ana"]' && after.total === 1, 'deleted and anonymized contacts are excluded from the list');
  }

  // ============================================================ B. Simple filters (SQL path)
  {
    const { list, idsOf, s } = await fixture();
    await (s.db.prisma as any).contact.update({ where: { id: 'c-bob' }, data: { fullName: 'Roberto Gómez', city: 'Córdoba', cityTrust: 'ACCOUNT', birthDate: new Date('2010-01-01T00:00:00Z'), birthDateTrust: 'ACCOUNT' } });
    assert(JSON.stringify(idsOf(await list({ name: 'gómez' }))) === '["c-bob"]', 'name search is case-insensitive');
    assert(JSON.stringify(idsOf(await list({ city: 'córdo' }))) === '["c-bob"]', 'city search');
    assert(JSON.stringify(idsOf(await list({ account: 'NO_ACCOUNT' }))) === '["c-lead"]' && (await list({ account: 'REGISTERED' })).total === 2, 'registered vs. without account');
    assert(JSON.stringify(idsOf(await list({ verification: 'UNVERIFIED' }))) === '["c-lead"]' && (await list({ verification: 'VERIFIED' })).total === 2, 'verification filter (UNVERIFIED uses «none», not a partial id list)');
    assert(JSON.stringify(idsOf(await list({ email: 'ana@' }))) === '["c-ana"]', 'email prefix; the same address of the other tenant never appears');
    assert(JSON.stringify(idsOf(await list({ email: 'lead@example.com' }))) === '["c-lead"]', 'exact email');
    assert(JSON.stringify(idsOf(await list({ phone: '+549115555' }))) === '["c-ana"]' && JSON.stringify(idsOf(await list({ phone: '549115555' }))) === '["c-ana"]', 'phone prefix (normalized to the E.164 form)');
    assert((await list({ email: 'xyz' })).total === 0, 'a search with no matches is an exact zero (calculation complete)');
    assert(JSON.stringify(idsOf(await list({ ageMin: 30, ageMax: 40 }))) === '["c-ana","c-lead"]' && JSON.stringify(idsOf(await list({ ageMax: 17 }))) === '["c-bob"]', 'age range through birth-date bounds');
    assert((await list({ ageMin: 99 })).total === 0, 'unknown ages never match an age range');
    const combo = await list({ account: 'REGISTERED', verification: 'VERIFIED', ageMin: 18 });
    assert(JSON.stringify(idsOf(combo)) === '["c-ana"]', 'filters combine with AND');
    const byName = await list({}, { sort: 'fullName', direction: 'asc' });
    assert(byName.items[0].id === 'c-ana' && byName.items.at(-1)?.id === 'c-bob', 'sorted by name');
  }

  // ============================================================ C. Consent / eligibility filters (candidate path), incl. NEGATIVE ones
  {
    const { list, idsOf, s, v } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    assert(JSON.stringify(idsOf(await list({ eligibleEmail: true }))) === '["c-ana"]', 'eligibleEmail=true returns only the eligible contact');
    assert(JSON.stringify(idsOf(await list({ eligibleEmail: false }))) === '["c-bob","c-lead"]', 'eligibleEmail=false returns the NOT eligible ones (no GRANTED precondition)');
    assert(JSON.stringify(idsOf(await list({ consentChannel: 'EMAIL', consentStatus: 'GRANTED' }))) === '["c-ana"]', 'consent GRANTED');
    assert(JSON.stringify(idsOf(await list({ consentChannel: 'EMAIL', consentStatus: 'NONE' }))) === '["c-bob","c-lead"]', 'consent NONE returns contacts without any event');
    assert((await list({ eligibleWhatsapp: true })).total === 0 && (await list({ eligibleWhatsapp: false })).total === 3, 'WhatsApp: nobody eligible');
    await s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    assert(JSON.stringify(idsOf(await list({ consentChannel: 'EMAIL', consentStatus: 'REVOKED' }))) === '["c-ana"]', 'consent REVOKED returns the revoked contact');
    assert((await list({ eligibleEmail: true })).total === 0, 'nobody is eligible after the revocation');
    await s.consent.grantConsent(grant(v.id));
    await s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }));
    assert(JSON.stringify(idsOf(await list({ consentChannel: 'EMAIL', consentStatus: 'SUPPRESSED' }))) === '["c-ana"]', 'SUPPRESSED returns the suppressed contact (a suppression wins over a grant)');
    s.db.seed('userMarketingPreference', { id: 'pref-bob', tenantId: 't1', userId: 'bob', emailOptIn: true, emailOptInAt: VERIFIED });
    assert(JSON.stringify(idsOf(await list({ consentChannel: 'EMAIL', consentStatus: 'LEGACY_UNVERIFIED' }))) === '["c-bob"]', 'a legacy opt-in without reconfirmation is its own status');
    const row = (await list({ consentChannel: 'EMAIL', consentStatus: 'SUPPRESSED' })).items[0];
    assert(row.email.reasons.includes('SUPPRESSED') && !row.email.eligible, 'the reasons of ineligibility come from the backend');
  }

  // ============================================================ D. Birthdays, source, last interaction
  {
    const { list, idsOf, s } = await fixture();
    await (s.db.prisma as any).contact.update({ where: { id: 'c-bob' }, data: { birthDate: new Date('1995-12-10T00:00:00Z'), birthDateTrust: 'ACCOUNT' } });
    assert(JSON.stringify(idsOf(await list({ birthMonth: 12 }))) === '["c-bob"]' && JSON.stringify(idsOf(await list({ birthMonth: 5 }))) === '["c-ana","c-lead"]', 'birth month');
    assert(JSON.stringify(idsOf(await list({ upcomingBirthdayDays: 30 }))) === '["c-bob"]', 'upcoming birthdays within 30 days (reference date injected)');
    assert((await list({ upcomingBirthdayDays: 3 })).total === 0, 'no birthday within 3 days');
    const inter = (id: string, contactId: string, source: string, at: string, requestKey: string) =>
      s.db.seed('contactInteraction', { id, tenantId: 't1', contactId, kind: 'CAPTURE', sourceChannel: source, outcome: 'CREATED', requestKey, occurredAt: new Date(at) });
    inter('i1', 'c-ana', 'REGISTER_PASSWORD', '2026-10-01T12:00:00Z', 'req-0000001a');
    inter('i2', 'c-ana', 'ACCOUNT_PROFILE', '2026-11-20T12:00:00Z', 'req-0000002a');
    inter('i3', 'c-bob', 'REGISTER_GOOGLE', '2026-11-25T12:00:00Z', 'req-0000003a');
    assert(JSON.stringify(idsOf(await list({ source: 'REGISTER_PASSWORD' }))) === '["c-ana"]', 'origin = source of the FIRST interaction (not the latest)');
    assert((await list({ source: 'ACCOUNT_PROFILE' })).total === 0, 'a later interaction does not change the origin');
    assert(JSON.stringify(idsOf(await list({ lastInteractionFrom: '2026-11-21' }))) === '["c-bob"]', 'last interaction range (Ana last interacted on 11-20)');
    const r = await list({}, { sort: 'fullName' });
    assert(r.items.find((i) => i.id === 'c-ana')?.origin === 'REGISTER_PASSWORD' && r.items.find((i) => i.id === 'c-lead')?.origin === null, 'contacts without interactions have NO origin (never invented)');
  }

  // ============================================================ E. Paging and query budget (no N+1)
  {
    const { list, facade, s, v } = await fixture();
    void v;
    for (let i = 0; i < 120; i++) {
      s.db.seed('contact', { id: `c-n${i}`, tenantId: 't1', fullName: `Nombre ${String(i).padStart(3, '0')}` , fullNameTrust: 'CAPTURED' });
      s.db.seed('contactIdentity', { id: `i-n${i}`, tenantId: 't1', contactId: `c-n${i}`, type: 'EMAIL', valueNormalized: `n${i}@example.com`, emailUniqueKey: `n${i}@example.com`, isPrimary: true, primaryKey: 'EMAIL' });
    }
    const p1 = await list({}, { limit: 50, page: 1, sort: 'fullName', direction: 'asc' });
    const p2 = await list({}, { limit: 50, page: 2, sort: 'fullName', direction: 'asc' });
    const p3 = await list({}, { limit: 50, page: 3, sort: 'fullName', direction: 'asc' });
    const all = [...p1.items, ...p2.items, ...p3.items].map((i) => i.id);
    assert(p1.total === 123 && p1.hasMore && p2.hasMore && !p3.hasMore && p3.items.length === 23, 'paging: totals, hasMore and the last partial page');
    assert(new Set(all).size === 123, 'paging never repeats or skips a row');
    facade.stats.reset();
    await list({}, { limit: 5 });
    const small = facade.stats.calls;
    facade.stats.reset();
    await list({}, { limit: 50 });
    assert(facade.stats.calls === small, `a page of 50 costs the same number of queries as a page of 5 (${small}): no N+1`);
    facade.stats.reset();
    await list({ eligibleEmail: false }, { limit: 5 });
    const cand5 = facade.stats.calls;
    facade.stats.reset();
    await list({ eligibleEmail: false }, { limit: 50 });
    assert(facade.stats.calls === cand5, `the candidate path also has a constant query budget (${cand5})`);
    assert(contactPagingSchema.safeParse({ limit: '51' }).success === false, 'the page size is capped at 50');
  }

  // ============================================================ F. Candidate limit (D-MKT-36): never partial, never zero
  {
    const { list, svc, s, v } = await fixture();
    void v;
    await s.consent.grantConsent(grant(v.id));
    for (let i = 0; i < MARKETING_CANDIDATE_LIMIT; i++) s.db.seed('contact', { id: `c-big${i}`, tenantId: 't1' });
    const open = await list({ eligibleEmail: false });
    assert(!open.calculation.complete && open.total === null && open.items.length === 0 && !open.hasMore, 'above the limit the calculation is reported as NOT completed (no partial list, no zero stand-in)');
    assert(!open.calculation.complete && open.calculation.limit === MARKETING_CANDIDATE_LIMIT, 'the response names the limit');
    const narrow = await list({ eligibleEmail: true });
    assert(narrow.calculation.complete && narrow.total === 1 && narrow.items[0].id === 'c-ana', 'a necessary SQL precondition (GRANTED) keeps the positive filter computable on the same data');
    const simple = await list({ account: 'REGISTERED' });
    assert(simple.calculation.complete && simple.total === 2, 'SQL-only filters are not affected by the candidate limit');
    const reduced = await list({ eligibleEmail: false, account: 'REGISTERED' });
    assert(reduced.calculation.complete && reduced.total === 1, 'adding filters reduces the set and completes the calculation');
    void svc;
  }

  // ============================================================ G. Detail: complete data, audited BEFORE delivery
  {
    const { svc, s, v, facade } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    const before = s.db.snapshot();
    const d = await svc.detail(CTX as never, 'c-ana', REF);
    assert(d.birthDate === '1990-05-10' && d.age === 36 && d.identities.some((i) => i.value === 'ana@example.com' && i.verified) && d.identities.some((i) => i.type === 'PHONE'), 'the detail has the complete personal data and identities');
    assert(d.channels.email.eligible && d.channels.email.consentStatus === 'GRANTED' && d.channels.email.grantedAt !== null, 'email channel: granted and eligible');
    assert(!d.channels.whatsapp.eligible && d.channels.whatsapp.reasons.includes('CHANNEL_UNAVAILABLE'), 'whatsapp channel: unavailable');
    const logs = mktLogs(s);
    assert(logs.length === 1 && logs[0].action === 'MARKETING_CONTACT_VIEWED' && logs[0].actorId === 'mkt' && logs[0].tenantId === 't1' && logs[0].entityId === 'c-ana', 'opening a detail writes ONE audit entry (actor, tenant, action, resource)');
    const logJson = JSON.stringify(logs);
    assert(!logJson.includes('ana@example.com') && !logJson.includes('1990-05-10') && !logJson.includes('5491155550000') && !logJson.includes('Pérez'), 'the audit entry has no email, phone, birth date or name');
    assert(s.db.snapshot().replace(/"auditLog".*$/s, '') !== undefined && JSON.stringify(s.db.rows('contact')) === JSON.stringify(JSON.parse(before)[4]), 'reading a detail does not modify contacts');

    const cross = await svc.detail(CTX as never, 'c-other', REF).catch((e) => e);
    assert(cross instanceof MarketingContactsError && cross.code === 'NOT_FOUND', 'a contact of another tenant answers NOT_FOUND');
    const ghost = await svc.detail(CTX as never, 'nope', REF).catch((e) => e);
    assert(ghost instanceof MarketingContactsError && ghost.code === 'NOT_FOUND' && mktLogs(s).length === 1, 'unknown ids answer the same NOT_FOUND and are not audited');
    await (s.db.prisma as any).contact.update({ where: { id: 'c-bob' }, data: { deletedAt: new Date('2026-11-30') } });
    const del = await svc.detail(CTX as never, 'c-bob', REF).catch((e) => e);
    assert(del instanceof MarketingContactsError, 'a deleted contact has no detail');

    // mandatory audit failing => NO personal data is delivered
    const failing = readFacade(s.db);
    (failing.prisma as any).auditLog.create = async () => {
      throw new Error('audit unavailable');
    };
    const svc2 = new MarketingContactsService(failing.prisma as never, new ContactEligibilityBatchService(failing.prisma as never), new MarketingAudit(failing.prisma as never));
    let delivered: unknown = null;
    try {
      delivered = await svc2.detail(CTX as never, 'c-ana', REF);
    } catch {
      /* expected */
    }
    assert(delivered === null, 'if the mandatory audit fails the detail is NOT delivered');
    void facade;
  }

  // ============================================================ H. History
  {
    const { svc, s } = await fixture();
    for (let i = 0; i < 25; i++) {
      s.db.seed('contactInteraction', {
        id: `h${i}`, tenantId: 't1', contactId: 'c-ana', kind: 'CAPTURE', sourceChannel: 'ACCOUNT_PROFILE', outcome: 'UPDATED', requestKey: `req-h${String(i).padStart(7, '0')}`,
        sourceEntityId: 'secret-entity', payloadHash: 'f'.repeat(64), actorUserId: 'ana', occurredAt: new Date(2026, 10, 1, 12, i),
      });
    }
    const h1 = await svc.history(CTX as never, 'c-ana', 1, 20);
    const h2 = await svc.history(CTX as never, 'c-ana', 2, 20);
    assert(h1.items.length === 20 && h1.hasMore && h2.items.length === 5 && !h2.hasMore, 'history is paginated');
    assert(h1.items[0].occurredAt > h1.items[1].occurredAt, 'history is newest first');
    const text = JSON.stringify(h1);
    assert(!text.includes('secret-entity') && !text.includes('ffffffff') && !text.includes('req-h') && !text.includes('"actorUserId"'), 'the history exposes no request key, payload hash, entity id or actor');
    const audited = s.db.rows('auditLog').filter((l) => l.action === 'MARKETING_CONTACT_HISTORY_VIEWED');
    assert(audited.length === 2, 'each history page access is audited');
    const cross = await svc.history(CTX as never, 'c-other', 1, 20).catch((e) => e);
    assert(cross instanceof MarketingContactsError, 'history of a foreign-tenant contact answers NOT_FOUND');
  }

  // ============================================================ I. Read-only
  {
    const { list, svc, s, v } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    const tables = ['contact', 'contactIdentity', 'contactInteraction', 'commercialConsentEvent', 'userMarketingPreference', 'pendingConsentIntent', 'user'] as const;
    const snap = () => JSON.stringify(tables.map((t) => s.db.rows(t)));
    const before = snap();
    await list({ eligibleEmail: true });
    await list({ birthMonth: 5 });
    await svc.detail(CTX as never, 'c-ana', REF);
    await svc.history(CTX as never, 'c-ana', 1, 20);
    assert(snap() === before, 'no read creates or modifies contacts, identities, interactions, consents, preferences or users (only the audit log grows)');
  }

  console.log('\nALL MARKETING CONTACTS TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
