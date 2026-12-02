/**
 * M4-S4 — Shared dynamic segments, recipients view (quota + audit) and dashboard indicators. In-memory Prisma, NOT PostgreSQL.
 * Run: pnpm --filter api run test:marketing-segments
 */
import { MARKETING_CANDIDATE_LIMIT, MARKETING_SEGMENTS_MAX_PER_TENANT, contactFiltersSchema, contactPagingSchema, type ContactFilters } from '@yo-te-invito/shared';
import { ContactEligibilityBatchService } from '../src/modules/marketing-contacts/contact-eligibility-batch.service';
import { MarketingAudit } from '../src/modules/marketing-contacts/marketing-audit';
import { MarketingContactsError } from '../src/modules/marketing-contacts/marketing-contacts.errors';
import { MarketingContactsService } from '../src/modules/marketing-contacts/marketing-contacts.service';
import { MemoryRateLimitStore } from '../src/common/rate-limit/memory-rate-limit.store';
import { RateLimiterService } from '../src/common/rate-limit/rate-limiter.service';
import { MarketingQuota } from '../src/modules/marketing-contacts/marketing-quota';
import { MarketingRecipientsService } from '../src/modules/marketing-contacts/marketing-recipients.service';
import { MarketingSegmentsService } from '../src/modules/marketing-contacts/marketing-segments.service';
import { MarketingStatsService } from '../src/modules/marketing-contacts/marketing-stats.service';
import { VERIFIED, base, grant, setup, withText } from './consent-fixture.util';
import { readFacade } from './marketing-read-fake.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const mk = (userId: string, role: 'ADMIN' | 'MARKETING', tenantId = 't1') => ({ userId, tenantId, role, email: null, firstName: userId.toUpperCase(), lastName: 'Test' }) as never;
const MKT = mk('mkt', 'MARKETING');
const MKT2 = mk('mkt2', 'MARKETING');
const ADMIN = mk('admin', 'ADMIN');
const OTHER_ADMIN = mk('other-admin', 'ADMIN', 't2');
const filt = (o: Record<string, unknown> = {}): ContactFilters => contactFiltersSchema.parse(o);
const page = (o: Record<string, unknown> = {}) => contactPagingSchema.parse(o);
const code = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as MarketingContactsError | Error | null;
const is = (e: unknown, c: string) => e instanceof MarketingContactsError && e.code === c;

/** M5-S2: the quota lives in the distributed limiter; the tests use its in-memory store with an injected clock (NOT Redis). */
const mkQuota = (reqs?: number, reqWindowMs?: number, rows?: number, rowsWindowMs?: number, clock?: () => number) => {
  const limiter = new RateLimiterService(new MemoryRateLimitStore(clock));
  if (reqs === undefined) return new MarketingQuota(limiter);
  return new MarketingQuota(limiter, { scope: 'mkt-rcp-req', limit: reqs, windowMs: reqWindowMs! }, { scope: 'mkt-rcp-rows', limit: rows!, windowMs: rowsWindowMs! });
};

async function fixture(opts: { quota?: MarketingQuota; audit?: MarketingAudit } = {}) {
  const s = setup();
  const v = await withText(s);
  s.db.seed('user', { id: 'mkt2', tenantId: 't1', role: 'MARKETING', email: null });
  s.db.seed('marketingStaffAccount', { id: 'msa2', userId: 'mkt2' });
  const facade = readFacade(s.db);
  const prisma = facade.prisma as never;
  const audit = opts.audit ?? new MarketingAudit(prisma);
  const contacts = new MarketingContactsService(prisma, new ContactEligibilityBatchService(prisma), audit);
  const segments = new MarketingSegmentsService(prisma, audit, contacts);
  const quota = opts.quota ?? mkQuota();
  const recipients = new MarketingRecipientsService(contacts, segments, audit, quota);
  const stats = new MarketingStatsService(prisma, contacts);
  const logs = () => s.db.rows('auditLog').filter((l) => String(l.action).startsWith('MARKETING_'));
  return { s, v, facade, audit, contacts, segments, recipients, stats, quota, logs };
}

async function main() {
  // ============================================================ A. Create, uniqueness, audit
  {
    const { segments, logs, s } = await fixture();
    const created = await segments.create(MKT, { name: '  Cumpleañeros ', description: 'Dic', filters: filt({ birthMonth: 12, city: 'Salta' }) });
    assert(created.name === 'Cumpleañeros' && created.createdBy.role === 'MARKETING' && created.createdBy.isYou && created.canEdit, 'a segment is created with its creator snapshot');
    assert(created.filters?.birthMonth === 12, 'filters are stored and validated');
    const row = s.db.rows('marketingSegment')[0];
    assert(row.activeNameKey === 'cumpleañeros' && row.filtersVersion === 1 && row.createdByName === 'MKT Test', 'the active name key and the creator name snapshot are stored');
    assert(!JSON.stringify(row).match(/eligible|matching|count|total/i), 'no contact counts or eligibility are persisted with the segment (dynamic)');
    const audit = logs();
    assert(audit.length === 1 && audit[0].action === 'MARKETING_SEGMENT_CREATED' && audit[0].actorId === 'mkt' && audit[0].entityId === created.id, 'creation is audited with actor, action and resource');
    assert(!JSON.stringify(audit).includes('Salta') && JSON.stringify(audit[0].metadata.filterKeys) === '["birthMonth","city"]', 'the audit stores the filter KEY names, never their values');
    assert(is(await code(segments.create(MKT2, { name: 'CUMPLEAÑEROS', filters: filt({ city: 'Salta' }) })), 'SEGMENT_NAME_TAKEN'), 'the name is unique among active segments of the tenant (case-insensitive)');
    const other = await segments.create(OTHER_ADMIN, { name: 'Cumpleañeros', filters: filt({ city: 'Salta' }) });
    assert(Boolean(other.id) && other.id !== created.id, 'the same name may exist in another tenant');
    // removing frees the name
    await segments.remove(MKT, created.id);
    const again = await segments.create(MKT2, { name: 'Cumpleañeros', filters: filt({ city: 'Salta' }) });
    assert(again.id !== created.id, 'a deleted segment releases its name');
  }

  // ============================================================ B. Permissions (D-MKT-33)
  {
    const { segments, logs, s } = await fixture();
    const seg = await segments.create(MKT, { name: 'De Marketing 1', filters: filt({ account: 'REGISTERED' }) });
    const list2 = await segments.list(MKT2);
    assert(list2.items.length === 1 && list2.items[0].canEdit === false && !list2.items[0].createdBy.isYou, 'every Marketing member sees the shared segment, but cannot edit another one');
    assert((await segments.get(MKT2, seg.id)).id === seg.id, 'a colleague can read it');
    assert(is(await code(segments.update(MKT2, seg.id, { name: 'Robado' })), 'SEGMENT_FORBIDDEN'), 'a colleague cannot edit it');
    assert(is(await code(segments.remove(MKT2, seg.id)), 'SEGMENT_FORBIDDEN'), 'a colleague cannot delete it');
    const upd = await segments.update(MKT, seg.id, { description: 'nuevo', filters: filt({ account: 'NO_ACCOUNT' }) });
    assert(upd.description === 'nuevo' && upd.filters?.account === 'NO_ACCOUNT', 'the creator edits its own segment');
    const adm = await segments.update(ADMIN, seg.id, { name: 'Renombrado por admin' });
    assert(adm.name === 'Renombrado por admin' && adm.canEdit, 'ADMIN edits any segment of the tenant');
    assert((await segments.list(ADMIN)).items[0].canEdit === true, 'ADMIN sees every segment as editable');
    // tenant isolation: another tenant never reaches it, with the same answer as an unknown id
    for (const [label, op] of [
      ['get', () => segments.get(OTHER_ADMIN, seg.id)],
      ['update', () => segments.update(OTHER_ADMIN, seg.id, { name: 'x' })],
      ['remove', () => segments.remove(OTHER_ADMIN, seg.id)],
      ['preview', () => segments.preview(OTHER_ADMIN, seg.id)],
      ['unknown id', () => segments.get(ADMIN, 'nope')],
    ] as const) {
      assert(is(await code(op()), 'SEGMENT_NOT_FOUND'), `another tenant (or an unknown id) answers NOT_FOUND on ${label}`);
    }
    assert((await segments.list(OTHER_ADMIN)).items.length === 0, 'another tenant lists nothing');
    const actions = logs().map((l) => l.action);
    assert(actions.filter((a) => a === 'MARKETING_SEGMENT_UPDATED').length === 2, 'each update is audited; denied attempts are not');
    assert(s.db.rows('marketingSegment')[0].updatedByUserId === 'admin', 'the last editor is recorded');
  }

  // ============================================================ C. Transactional audit
  {
    class FailingAudit extends MarketingAudit {
      override async record(): Promise<void> {
        throw new Error('audit unavailable');
      }
    }
    const good = await fixture();
    const seg = await good.segments.create(MKT, { name: 'Base', filters: filt({ city: 'Salta' }) });
    const bad = await fixture({ audit: new FailingAudit(null as never) });
    assert((await code(bad.segments.create(MKT, { name: 'Falla', filters: filt({ city: 'Salta' }) })))?.message === 'audit unavailable' && bad.s.db.rows('marketingSegment').length === 0, 'if the audit fails the segment is NOT created (one transaction)');
    bad.s.db.seed('marketingSegment', { id: 'seg-x', tenantId: 't1', name: 'Existente', activeNameKey: 'existente', filters: { city: 'Salta' }, createdByUserId: 'mkt', createdByRole: 'MARKETING' });
    assert((await code(bad.segments.update(MKT, 'seg-x', { name: 'Cambio' })))?.message === 'audit unavailable' && bad.s.db.rows('marketingSegment')[0].name === 'Existente', 'if the audit fails the update is rolled back');
    assert((await code(bad.segments.remove(MKT, 'seg-x')))?.message === 'audit unavailable' && bad.s.db.rows('marketingSegment')[0].deletedAt === null && bad.s.db.rows('marketingSegment')[0].activeNameKey === 'existente', 'if the audit fails the deletion is rolled back');
    void seg;
  }

  // ============================================================ D. Logical deletion
  {
    const { segments, logs, s } = await fixture();
    const seg = await segments.create(MKT, { name: 'Efímero', filters: filt({ city: 'Salta' }) });
    await segments.remove(ADMIN, seg.id);
    const row = s.db.rows('marketingSegment')[0];
    assert(row && row.deletedAt !== null && row.deletedByUserId === 'admin' && row.activeNameKey === null, 'deletion is logical: the row stays with who/when and releases the name');
    assert((await segments.list(MKT)).items.length === 0 && is(await code(segments.get(MKT, seg.id)), 'SEGMENT_NOT_FOUND'), 'a deleted segment is gone for the team');
    assert(is(await code(segments.update(ADMIN, seg.id, { name: 'Revivido' })), 'SEGMENT_NOT_FOUND') && s.db.rows('marketingSegment')[0].deletedAt !== null, 'an update never resurrects a deleted segment');
    assert(logs().some((l) => l.action === 'MARKETING_SEGMENT_DELETED' && l.entityId === seg.id), 'deletion is audited');
  }

  // ============================================================ E. Creator account lifecycle
  {
    const { segments, s } = await fixture();
    const seg = await segments.create(MKT, { name: 'Del creador', filters: filt({ city: 'Salta' }) });
    await (s.db.prisma as any).user.update({ where: { id: 'mkt' }, data: { status: 'SUSPENDED' } });
    assert((await segments.list(MKT2)).items.length === 1, 'suspending the creator does not remove the shared segment');
    // physical deletion of the creator account => ON DELETE SET NULL
    await (s.db.prisma as any).marketingSegment.update({ where: { id: seg.id }, data: { createdByUserId: null } });
    const v = (await segments.list(MKT2)).items[0];
    assert(v.createdBy.name === 'MKT Test' && v.createdBy.role === 'MARKETING' && !v.createdBy.isYou, 'traceability survives: role and name snapshot remain after the creator is gone');
    assert(!v.canEdit && is(await code(segments.update(MKT2, seg.id, { name: 'x' })), 'SEGMENT_FORBIDDEN'), 'a colleague cannot edit an orphaned segment');
    assert((await segments.update(ADMIN, seg.id, { name: 'Adoptado' })).name === 'Adoptado', 'ADMIN can still administer it');
    // database rules (trigger/CHECK double): a user of another tenant cannot be referenced
    const bad = await code((s.db.prisma as any).marketingSegment.create({ data: { tenantId: 't1', name: 'x', activeNameKey: 'x', filters: {}, createdByRole: 'ADMIN', createdByUserId: 'other-admin' } }));
    assert(bad instanceof Error && /must belong to the tenant/.test(bad.message), 'the owner must belong to the segment tenant (trigger double)');
  }

  // ============================================================ F. Limit and corrupted filters
  {
    const { segments, s } = await fixture();
    for (let i = 0; i < MARKETING_SEGMENTS_MAX_PER_TENANT; i++) s.db.seed('marketingSegment', { id: `seg-${i}`, tenantId: 't1', name: `S${i}`, activeNameKey: `s${i}`, filters: { city: 'x' }, createdByRole: 'ADMIN' });
    assert(is(await code(segments.create(MKT, { name: 'Uno más', filters: filt({ city: 'Salta' }) })), 'SEGMENT_LIMIT'), 'the number of active segments per tenant is capped');
    const f2 = await fixture();
    f2.s.db.seed('marketingSegment', { id: 'seg-old', tenantId: 't1', name: 'Viejo', activeNameKey: 'viejo', filters: { tenantId: 't2', legacy: true }, createdByRole: 'ADMIN' });
    const view = (await f2.segments.list(ADMIN)).items[0];
    assert(view.filters === null, 'stored filters that no longer satisfy the contract are reported as unusable');
    assert(is(await code(f2.segments.preview(ADMIN, 'seg-old')), 'SEGMENT_INVALID') && is(await code(f2.recipients.recipients(ADMIN, filt(), page({ segmentId: 'seg-old' }))), 'SEGMENT_INVALID'), 'an invalid segment cannot be previewed or used for recipients (no silent «everybody»)');
  }

  // ============================================================ G. Dynamic preview
  {
    const { segments, s, v } = await fixture();
    const seg = await segments.create(MKT, { name: 'Registrados', filters: filt({ account: 'REGISTERED' }) });
    let p = await segments.preview(MKT2, seg.id);
    assert(p.calculation.complete && p.matching === 2 && p.eligibleEmail === 0, 'preview: 2 registered contacts match, none is eligible yet');
    await s.consent.grantConsent(grant(v.id));
    p = await segments.preview(MKT2, seg.id);
    assert(p.matching === 2 && p.eligibleEmail === 1, 'the counts follow the CURRENT data (dynamic): one eligible after a grant');
    await s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    p = await segments.preview(MKT2, seg.id);
    assert(p.eligibleEmail === 0, 'and drop again after a revocation');
    const notElig = await segments.create(MKT, { name: 'No elegibles', filters: filt({ eligibleEmail: false }) });
    const pn = await segments.preview(MKT, notElig.id);
    assert(pn.matching === 3 && pn.eligibleEmail === 0, 'a segment of «not eligible» contacts has no eligible recipient by definition');
    for (let i = 0; i < MARKETING_CANDIDATE_LIMIT; i++) s.db.seed('contact', { id: `c-big${i}`, tenantId: 't1' });
    const big = await segments.preview(MKT, notElig.id);
    assert(!big.calculation.complete && big.matching === null && big.eligibleEmail === null, 'an incomplete calculation is reported as null, never as zero');
  }

  // ============================================================ H. Recipients: eligible only, masked, audited, quota
  {
    const { recipients, segments, s, v, logs, quota } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    const seg = await segments.create(MKT, { name: 'Todos los registrados', filters: filt({ account: 'REGISTERED' }) });
    const r = await recipients.recipients(MKT2, filt(), page({ segmentId: seg.id }));
    assert(r.total === 1 && r.matchingTotal === 2 && r.items.length === 1 && r.items[0].id === 'c-ana' && r.segmentId === seg.id && r.channel === 'EMAIL', 'recipients = eligible contacts of the segment; matching contacts are reported apart');
    assert(r.items[0].email.eligible && r.items[0].emailMasked === 'a***@example.com' && !JSON.stringify(r).includes('ana@example.com'), 'recipients are masked: no complete email in the payload');
    const a = logs().filter((l) => l.action === 'MARKETING_RECIPIENTS_VIEWED');
    assert(a.length === 1 && a[0].actorId === 'mkt2' && a[0].entityId === seg.id && a[0].metadata.returned === 1 && a[0].metadata.segmentId === seg.id, 'every recipients access is audited (actor, segment, page, rows returned)');
    assert(!JSON.stringify(a).includes('ana@') && !JSON.stringify(a).includes('Pérez'), 'the audit has no personal data');
    const adhoc = await recipients.recipients(MKT, filt({ city: 'Salta' }), page());
    assert(adhoc.total === 0 && adhoc.calculation.complete && adhoc.matchingTotal === 0, 'ad-hoc filters: nobody matches, exact zero');
    assert(JSON.stringify((await recipients.recipients(MKT, filt({ account: 'REGISTERED', eligibleEmail: false }), page())).total) === '0', 'asking for «not eligible» as recipients yields no recipient');
    assert(is(await code(recipients.recipients(OTHER_ADMIN, filt(), page({ segmentId: seg.id }))), 'SEGMENT_NOT_FOUND'), 'a segment of another tenant cannot be used');
    void quota;
  }
  {
    // quota: requests per window and cumulative rows per hour (injected clock)
    let now = 1_000_000;
    const q = mkQuota(3, 600_000, 5, 3_600_000, () => now);
    const { recipients, s, v } = await fixture({ quota: q });
    await s.consent.grantConsent(grant(v.id));
    for (let i = 0; i < 3; i++) await recipients.recipients(MKT, filt(), page({ limit: 1 }));
    const blocked = await code(recipients.recipients(MKT, filt(), page({ limit: 1 })));
    assert(is(blocked, 'QUOTA_EXCEEDED') && (blocked as MarketingContactsError).retryAfterSeconds! > 0, 'too many requests in the window are rejected with a retry hint');
    assert(!is(await code(recipients.recipients(MKT2, filt(), page({ limit: 1 }))), 'QUOTA_EXCEEDED'), 'the quota is per user (a colleague is not affected)');
    now += 600_001;
    // rows: 3 delivered so far (1 each); asking for 50 would exceed the 5-row hourly budget
    assert(is(await code(recipients.recipients(MKT, filt(), page({ limit: 3 }))), 'QUOTA_EXCEEDED'), 'the cumulative rows per hour are limited: 3 delivered + 3 requested > 5 (anti-extraction)');
    assert(!is(await code(recipients.recipients(MKT, filt(), page({ limit: 2 }))), 'QUOTA_EXCEEDED'), 'a small page still fits in the budget');
    now += 3_600_001;
    assert(!is(await code(recipients.recipients(MKT, filt(), page({ limit: 5 }))), 'QUOTA_EXCEEDED'), 'the budget is restored after the window');
  }
  {
    // failing mandatory audit => nothing delivered, nothing charged
    class FailingAudit extends MarketingAudit {
      override async record(): Promise<void> {
        throw new Error('audit unavailable');
      }
    }
    const q = mkQuota(10, 600_000, 5, 3_600_000);
    const { recipients, s, v } = await fixture({ audit: new FailingAudit(null as never), quota: q });
    await s.consent.grantConsent(grant(v.id));
    let delivered: unknown = null;
    try {
      delivered = await recipients.recipients(MKT, filt(), page({ limit: 5 }));
    } catch {
      /* expected */
    }
    assert(delivered === null, 'if the mandatory audit fails the recipients are NOT delivered');
    assert(Boolean(await q.reserve({ tenantId: 't1', userId: 'mkt' }, 5)), 'and the failed attempt did not consume the row budget');
  }

  // ============================================================ I. Dashboard indicators
  {
    const { stats, s, v, segments } = await fixture();
    void segments;
    const NOW = new Date();
    let st = await stats.stats(MKT, NOW);
    assert(st.totalContacts === 3 && st.linkedToAccount === 2 && st.withoutAccount === 1 && st.newLast30Days === 3, 'contact totals come from the real base (captured contacts, not users)');
    assert(st.eligibleEmail.status === 'OK' && st.eligibleEmail.value === 0 && st.withoutConsentEmail.status === 'OK' && st.withoutConsentEmail.value === 3, 'nobody has consented yet: 0 eligible, 3 without consent (real zeros)');
    assert(st.sources.status === 'OK' && st.sources.value.length === 1 && st.sources.value[0].source === null && st.sources.value[0].count === 3, 'no interactions: every contact is «sin dato» (no invented source)');
    assert(st.whatsapp.status === 'UNAVAILABLE', 'WhatsApp is shown as unavailable');
    s.db.seed('contactInteraction', { id: 'i1', tenantId: 't1', contactId: 'c-ana', kind: 'ACCOUNT_SYNC', sourceChannel: 'ACCOUNT', outcome: 'UPDATED', requestKey: 'req-st000001' });
    await s.consent.grantConsent(grant(v.id));
    await (s.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { birthDate: new Date(Date.UTC(1990, new Date(NOW.getTime() + 5 * 86_400_000).getUTCMonth(), new Date(NOW.getTime() + 5 * 86_400_000).getUTCDate())), birthDateTrust: 'ACCOUNT' } });
    st = await stats.stats(MKT, NOW);
    assert(st.eligibleEmail.status === 'OK' && st.eligibleEmail.value === 1, 'one eligible after the grant');
    assert(st.upcomingBirthdaysEligibleEmail.status === 'OK' && st.upcomingBirthdaysEligibleEmail.value === 1, 'upcoming birthdays (30 days) of ELIGIBLE contacts');
    assert(st.withoutConsentEmail.status === 'OK' && st.withoutConsentEmail.value === 2, 'without consent = total − granted − revoked − suppressed');
    assert(st.sources.status === 'OK' && st.sources.value.find((x) => x.source === 'ACCOUNT')?.count === 1 && st.sources.value.find((x) => x.source === null)?.count === 2, 'sources are the origin of each contact (first interaction)');
    await s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    st = await stats.stats(MKT, NOW);
    assert(st.revokedEmail.status === 'OK' && st.revokedEmail.value === 1 && st.eligibleEmail.status === 'OK' && st.eligibleEmail.value === 0, 'revoked consents are counted and no longer eligible');
    // over the limit: not computable, never zero
    for (let i = 0; i < MARKETING_CANDIDATE_LIMIT; i++) s.db.seed('contact', { id: `c-big${i}`, tenantId: 't1' });
    st = await stats.stats(MKT, NOW);
    assert(st.totalContacts === MARKETING_CANDIDATE_LIMIT + 3, 'plain counts stay exact above the limit');
    assert(st.sources.status === 'NOT_COMPUTABLE' && st.withoutConsentEmail.status === 'OK' && st.revokedEmail.status === 'OK', 'sources are NOT_COMPUTABLE above the limit, while event-backed indicators remain exact');
  }
  {
    // tenant isolation of the indicators
    const { stats } = await fixture();
    const other = await stats.stats(OTHER_ADMIN);
    assert(other.totalContacts === 1 && other.linkedToAccount === 1, 'indicators only count the contacts of the caller tenant');
  }

  console.log('\nALL MARKETING SEGMENTS TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
  void VERIFIED;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
