/**
 * M2.1-S4 — CommercialEligibilityService, retention contract and transition guarantees (in-memory Prisma, NOT PostgreSQL).
 * Run: pnpm --filter api run test:consent-eligibility
 * Real-database behaviour is NOT executed here: M2.1 integration QA.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  RETENTION_MONTHS_CONSENT_REVIEW,
  RETENTION_MONTHS_NO_ACCOUNT_NO_CONSENT,
  addMonthsUtc,
  classifyContactRetention,
  type RetentionFacts,
} from '@yo-te-invito/shared';
import { CommercialEligibilityService } from '../src/modules/consent/commercial-eligibility.service';
import { ContactRetentionService } from '../src/modules/consent/contact-retention.service';
import { ConsentDomainError } from '../src/modules/consent/consent.util';
import { VERIFIED, base, grant, key, req, setup, withText } from './consent-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const REF = new Date('2026-12-02T15:00:00Z');

async function fixture() {
  const s = setup();
  const v = await withText(s);
  const elig = new CommercialEligibilityService(s.db.prisma as never);
  const retention = new ContactRetentionService(s.db.prisma as never);
  const ev = (contactId = 'c-ana', channel = 'EMAIL', referenceDate: Date = REF) => elig.evaluate('t1', contactId, channel as 'EMAIL', referenceDate);
  const setBirth = (contactId: string, birthDate: string | null) =>
    (s.db.prisma as any).contact.update({ where: { id: contactId }, data: { birthDate: birthDate ? new Date(`${birthDate}T00:00:00Z`) : null, birthDateTrust: birthDate ? 'ACCOUNT' : null } });
  return { s, v, elig, retention, ev, setBirth };
}
const has = (r: { reasons: string[] }, ...reasons: string[]) => reasons.every((x) => r.reasons.includes(x));

async function main() {
  // ============================================================ A. Consent states
  {
    const { s, v, ev } = await fixture();
    let r = await ev();
    assert(!r.eligible && has(r, 'NO_CONSENT') && r.identityId === 'i-ana', 'no consent: not eligible');
    await s.consent.requestConsent(req(v.id));
    r = await ev();
    assert(!r.eligible && has(r, 'CONSENT_PENDING'), 'a pending request (double opt-in not confirmed) never makes eligible');
    await s.consent.grantConsent(grant(v.id));
    r = await ev();
    assert(r.eligible && r.reasons.length === 0, 'explicit grant + verified identity + adult + active account: eligible');
    await s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    r = await ev();
    assert(!r.eligible && has(r, 'CONSENT_REVOKED'), 'a voluntary revocation makes it not eligible');
    await s.consent.grantConsent(grant(v.id));
    assert((await ev()).eligible, 'a new explicit grant makes it eligible again');
    await s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }));
    r = await ev();
    assert(!r.eligible && has(r, 'SUPPRESSED'), 'a suppression in force excludes');
    await s.consent.liftSuppression(base({ actorUserId: 'admin', reasonCode: 'SUPPRESSION_ERROR' }));
    r = await ev();
    assert(!r.eligible && has(r, 'CONSENT_VOIDED_BY_SUPPRESSION') && !r.reasons.includes('SUPPRESSED'), 'lifting a suppression does not make the contact eligible again (the old grant stays void)');
    await s.consent.grantConsent(grant(v.id));
    assert((await ev()).eligible, 'only a new explicit grant after the lift makes it eligible');
  }

  // ============================================================ A2. Audit regressions
  {
    const { s, v, ev } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    await s.consent.requestConsent(req(v.id));
    const r = await ev();
    assert(r.eligible, 'a later pending re-request does not void an existing grant (it never enables, nor disables)');
    // the account that backed the grant disappears (physical delete => contact unlinked)
    await (s.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { linkedUserId: null, linkedAt: null, linkMethod: null } });
    const gone = await ev();
    assert(!gone.eligible && has(gone, 'ACCOUNT_INACTIVE'), 'a grant backed by an account session is void once that account no longer holds the contact');
  }

  // ============================================================ B. Age (D-MKT-20)
  {
    const { s, v, ev, setBirth } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    await setBirth('c-ana', '2008-12-02');
    assert((await ev('c-ana', 'EMAIL', new Date('2026-12-02T15:00:00Z'))).eligible, 'exactly 18 years today: eligible');
    const day = await ev('c-ana', 'EMAIL', new Date('2026-12-01T15:00:00Z'));
    assert(!day.eligible && has(day, 'UNDER_MIN_AGE'), 'the day before the 18th birthday: not eligible');
    await setBirth('c-ana', '2012-03-04');
    assert(has(await ev(), 'UNDER_MIN_AGE'), 'a minor with a previous grant is not eligible');
    await setBirth('c-ana', null);
    const unknown = await ev();
    assert(!unknown.eligible && has(unknown, 'AGE_UNKNOWN'), 'a contact without a valid birth date is not eligible');
    await setBirth('c-ana', '2008-02-29');
    assert(has(await ev('c-ana', 'EMAIL', new Date('2026-02-28T15:00:00Z')), 'UNDER_MIN_AGE'), 'born on 29-feb: not 18 on 28-feb of a non-leap year');
    assert((await ev('c-ana', 'EMAIL', new Date('2026-03-01T15:00:00Z'))).eligible, 'born on 29-feb: 18 on 1-mar of a non-leap year (D-MKT-16)');
    // turning 18 does NOT create consent
    await setBirth('c-bob', '2008-12-02');
    const bob = await ev('c-bob');
    assert(!bob.eligible && has(bob, 'NO_CONSENT') && !bob.reasons.includes('UNDER_MIN_AGE'), 'turning 18 does not generate consent');
    const contact = s.db.rows('contact').find((c) => c.id === 'c-ana');
    assert(!('age' in (contact ?? {})), 'the age is never persisted');
  }

  // ============================================================ C. Identity
  {
    const { s, v, ev } = await fixture();
    // Forged state seeded straight into the database: a grant over an UNVERIFIED identity.
    s.db.seed('commercialConsentEvent', { id: 'e1', tenantId: 't1', contactId: 'c-lead', identityId: 'i-lead', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'ACCOUNT_SESSION', userId: 'ana', actorUserId: 'ana', textVersionId: v.id, sourceChannel: 'FORGED', requestKey: key(), payloadHash: 'c'.repeat(64), streamSeq: 1 });
    await (s.db.prisma as any).contact.update({ where: { id: 'c-lead' }, data: { birthDate: new Date('1985-01-01T00:00:00Z'), birthDateTrust: 'CAPTURED' } });
    const r = await ev('c-lead');
    assert(!r.eligible && has(r, 'IDENTITY_NOT_VERIFIED'), 'an unverified identity is not eligible even with a grant row');
    // A confirmed double opt-in (future) verifies the identity.
    s.db.seed('commercialConsentEvent', { id: 'e2', tenantId: 't1', contactId: 'c-bob', identityId: 'i-bob', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'REQUESTED', actorType: 'SUBJECT', textVersionId: v.id, sourceChannel: 'FORM', requestKey: key(), payloadHash: 'd'.repeat(64), streamSeq: 1 });
    assert(has(await ev('c-bob'), 'CONSENT_PENDING'), 'a pending request on a verified identity is still not consent');
    // no identity
    s.db.seed('contact', { id: 'c-noid', tenantId: 't1', birthDate: new Date('1985-01-01T00:00:00Z'), birthDateTrust: 'CAPTURED' });
    assert(has(await ev('c-noid'), 'IDENTITY_MISSING'), 'a contact without an active primary identity is not eligible');
    // email change: the consent belonged to the OLD identity
    const { s: s2, v: v2, ev: ev2 } = await fixture();
    await s2.consent.grantConsent(grant(v2.id));
    assert((await ev2()).eligible, 'before the email change: eligible');
    await (s2.db.prisma as any).contactIdentity.update({ where: { id: 'i-ana' }, data: { retiredAt: new Date(), isPrimary: false, primaryKey: null, emailUniqueKey: null } });
    s2.db.seed('contactIdentity', { id: 'i-ana-new', tenantId: 't1', contactId: 'c-ana', type: 'EMAIL', valueNormalized: 'ana.nueva@example.com', emailUniqueKey: 'ana.nueva@example.com', isPrimary: true, primaryKey: 'EMAIL', verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' });
    const after = await ev2();
    assert(!after.eligible && has(after, 'NO_CONSENT') && after.identityId === 'i-ana-new', 'the consent given for the old email does NOT carry over to the new one');
  }

  // ============================================================ D. Contact and account state, roles
  {
    const { s, v, ev } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    await (s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { status: 'SUSPENDED' } });
    assert(has(await ev(), 'ACCOUNT_INACTIVE') && !(await ev()).eligible, 'a suspended account is not eligible');
    await (s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { status: 'ACTIVE', deletedAt: new Date() } });
    assert(has(await ev(), 'ACCOUNT_INACTIVE'), 'a deleted account is not eligible');
    await (s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { deletedAt: null, role: 'MARKETING' } });
    assert(has(await ev(), 'ROLE_EXCLUDED'), 'a MARKETING account is excluded');
    await (s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { role: 'SCANNER' } });
    assert(has(await ev(), 'ROLE_EXCLUDED'), 'a SCANNER account is excluded');
    await (s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { role: 'USER' } });
    s.db.seed('marketingStaffAccount', { id: 'msa-ana', userId: 'ana' });
    assert(has(await ev(), 'STAFF_ACCOUNT'), 'a technical staff account is excluded');
    s.db.seed('contact', { id: 'c-ghost', tenantId: 't1', linkedUserId: 'ghost', linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL', birthDate: new Date('1985-01-01T00:00:00Z'), birthDateTrust: 'ACCOUNT' });
    assert(has(await ev('c-ghost'), 'ACCOUNT_INACTIVE'), 'a contact linked to an account that does not resolve in the tenant is excluded');
    const { s: s3, v: v3, ev: ev3 } = await fixture();
    await s3.consent.grantConsent(grant(v3.id));
    await (s3.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { deletedAt: new Date() } });
    assert(has(await ev3(), 'CONTACT_UNAVAILABLE') && !(await ev3()).eligible, 'a deleted contact is not eligible');
    const { s: s4, v: v4, ev: ev4 } = await fixture();
    await s4.consent.grantConsent(grant(v4.id));
    await (s4.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { anonymizedAt: new Date(), fullName: null, fullNameTrust: null, city: null, cityTrust: null, birthDate: null, birthDateTrust: null, linkedUserId: null, linkedAt: null, linkMethod: null } });
    assert(has(await ev4(), 'CONTACT_UNAVAILABLE'), 'an anonymized contact is not eligible');
  }

  // ============================================================ E. Tenants, channels, batch
  {
    const { s, v, elig, ev } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    const cross = await elig.evaluate('t2', 'c-ana', 'EMAIL', REF);
    assert(!cross.eligible && cross.reasons.join() === 'CONTACT_NOT_FOUND' && cross.identityId === null, 'a contact of another tenant does not exist for the evaluator');
    const batch = await elig.evaluateMany('t1', ['c-ana', 'c-ana', 'c-bob', 'c-other'], 'EMAIL', REF);
    assert(batch.length === 3 && batch[0].eligible && !batch[1].eligible && batch[2].reasons.join() === 'CONTACT_NOT_FOUND', 'a batch is scoped to its tenant and de-duplicated');
    let code = 'NO_ERROR';
    try { await elig.evaluateMany('t1', Array.from({ length: 1001 }, (_, i) => `c${i}`), 'EMAIL'); } catch (e) { code = (e as ConsentDomainError).code; }
    assert(code === 'INVALID_INPUT', 'a batch is bounded');
  }
  {
    const { s, v, ev } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    const text = await s.text.register({ tenantId: 't1', channel: 'WHATSAPP', text: 'Acepto WhatsApp', actorUserId: 'admin' });
    s.db.seed('commercialConsentEvent', { id: 'ew', tenantId: 't1', contactId: 'c-ana', identityId: 'p-ana', identityType: 'PHONE', channel: 'WHATSAPP', purpose: 'COMMERCIAL_PROMOTIONS', action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'ACCOUNT_SESSION', userId: 'ana', actorUserId: 'ana', textVersionId: text.id, sourceChannel: 'FORGED', requestKey: key(), payloadHash: 'e'.repeat(64), streamSeq: 1 });
    const wa = await ev('c-ana', 'WHATSAPP');
    assert(!wa.eligible && has(wa, 'CHANNEL_UNAVAILABLE'), 'WhatsApp is never eligible while there is no provider (even with a forged grant row)');
    assert((await ev('c-ana', 'EMAIL')).eligible, 'the email channel is independent of WhatsApp');
  }

  // ============================================================ F. Legacy preferences (read only, never grant)
  {
    const { s, v, ev } = await fixture();
    s.db.seed('userMarketingPreference', { id: 'pref-ana', tenantId: 't1', userId: 'ana', emailOptIn: true, emailOptInAt: new Date('2025-01-01T00:00:00Z') });
    let r = await ev();
    assert(!r.eligible && has(r, 'NO_CONSENT', 'LEGACY_UNVERIFIED'), 'a legacy opt-in is LEGACY_UNVERIFIED and never makes the contact eligible');
    await s.consent.grantConsent(grant(v.id));
    assert((await ev()).eligible, 'an explicit grant in the ledger makes it eligible (the legacy flag is irrelevant)');
    await (s.db.prisma as any).userMarketingPreference.update({ where: { id: 'pref-ana' }, data: { emailOptIn: false, emailOptOutAt: new Date(Date.now() + 60_000), source: 'UNSUBSCRIBE' } });
    r = await ev();
    assert(!r.eligible && has(r, 'LEGACY_OPT_OUT_AFTER_GRANT'), 'a legacy unsubscribe made AFTER the new grant is respected (bajas no se pierden)');
    await (s.db.prisma as any).userMarketingPreference.update({ where: { id: 'pref-ana' }, data: { emailOptOutAt: new Date('2025-06-01T00:00:00Z') } });
    assert((await ev()).eligible, 'an old legacy unsubscribe followed by a new explicit grant does not block it');
    s.db.seed('userMarketingPreference', { id: 'pref-bob', tenantId: 't1', userId: 'bob', emailOptIn: false, emailOptOutAt: new Date('2025-06-01T00:00:00Z'), source: 'UNSUBSCRIBE' });
    const bob = await ev('c-bob');
    assert(!bob.eligible && has(bob, 'NO_CONSENT'), 'a legacy unsubscribed user is not eligible without a new explicit grant');
    const before = s.db.snapshot();
    await ev(); await ev('c-bob'); await ev('c-lead');
    assert(s.db.snapshot() === before, 'the evaluation is read-only: it changes nothing');
  }

  // ============================================================ G. Concurrency with writers
  {
    let ok = 0;
    for (let seed = 1; seed <= 15; seed += 1) {
      const sx = setup(seed);
      const vx = await withText(sx);
      const ex = new CommercialEligibilityService(sx.db.prisma as never);
      const results = await Promise.allSettled([
        sx.consent.grantConsent(grant(vx.id)),
        sx.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'LEGAL_REQUEST' })),
        ex.evaluate('t1', 'c-ana', 'EMAIL', REF),
        ex.evaluate('t1', 'c-ana', 'EMAIL', REF),
      ]);
      const final = await ex.evaluate('t1', 'c-ana', 'EMAIL', REF);
      const suppressed = sx.db.rows('commercialConsentEvent').some((e) => e.action === 'SUPPRESSED');
      const crashed = results.some((r) => r.status === 'rejected' && !(r.reason instanceof ConsentDomainError));
      if (!crashed && (!suppressed || !final.eligible)) ok += 1;
    }
    assert(ok === 15, 'concurrency: evaluations racing with a grant and a suppression never crash and a suppressed contact is never eligible');
  }

  // ============================================================ H. Retention contract (pure, never executes)
  {
    const now = new Date('2026-12-02T00:00:00Z');
    const f = (over: Partial<RetentionFacts> = {}): RetentionFacts => ({
      anonymized: false, erasureRequested: false, hasActiveAccount: false, hasCommercialConsent: false, hasSuppression: false,
      hasEconomicRecords: false, lastRelevantActivityAt: new Date('2026-01-01T00:00:00Z'), ...over,
    });
    assert(RETENTION_MONTHS_NO_ACCOUNT_NO_CONSENT === 12 && RETENTION_MONTHS_CONSENT_REVIEW === 24, 'the policy constants are 12 and 24 months (product decisions)');
    assert(classifyContactRetention(f({ anonymized: true }), now).action === 'ALREADY_ANONYMIZED', 'anonymized contacts are left alone');
    const er = classifyContactRetention(f({ erasureRequested: true, hasEconomicRecords: true }), now);
    assert(er.action === 'PROCESS_ERASURE_REQUEST' && er.keepMinimalSuppressionRecord && er.economicRetentionApplies, 'an erasure request keeps the minimal baja and the economic retention');
    assert(classifyContactRetention(f({ hasActiveAccount: true, lastRelevantActivityAt: new Date('2020-01-01T00:00:00Z') }), now).action === 'RETAIN', 'an active account is retained while it has a legitimate purpose');
    assert(classifyContactRetention(f({ lastRelevantActivityAt: new Date('2026-01-03T00:00:00Z') }), now).action === 'RETAIN', 'no account, no consent: retained before 12 months');
    assert(classifyContactRetention(f({ lastRelevantActivityAt: new Date('2025-12-01T00:00:00Z') }), now).action === 'REVIEW_FOR_ANONYMIZATION', 'no account, no consent: review after 12 months');
    assert(classifyContactRetention(f({ hasCommercialConsent: true, lastRelevantActivityAt: new Date('2025-01-03T00:00:00Z') }), now).action === 'RETAIN', 'with consent: retained before 24 months');
    assert(classifyContactRetention(f({ hasCommercialConsent: true, lastRelevantActivityAt: new Date('2024-12-01T00:00:00Z') }), now).action === 'REVIEW_FOR_ANONYMIZATION', 'with consent: review after 24 months of inactivity');
    assert(classifyContactRetention(f({ hasSuppression: true, lastRelevantActivityAt: new Date('2020-01-01T00:00:00Z') }), now).keepMinimalSuppressionRecord, 'a baja is always kept minimally');
    assert(classifyContactRetention(f(), now).executes === false, 'the contract never executes anything');
    assert(addMonthsUtc(new Date('2026-01-31T00:00:00Z'), 1).toISOString().startsWith('2026-02-28'), 'month arithmetic clamps the day');
    const { s, v, retention } = await fixture();
    await s.consent.grantConsent(grant(v.id));
    const before = s.db.snapshot();
    const live = await retention.assess('t1', 'c-ana', new Date('2040-01-01T00:00:00Z'));
    assert(live.action === 'RETAIN' && s.db.snapshot() === before, 'a contact with an active account is retained; the assessment writes nothing');
    s.db.seed('contact', { id: 'c-old', tenantId: 't1', createdAt: new Date('2024-01-01T00:00:00Z') });
    const old = await retention.assess('t1', 'c-old', now);
    assert(old.action === 'REVIEW_FOR_ANONYMIZATION' && old.executes === false, 'an old lead is flagged for REVIEW, not deleted');
    assert(s.db.rows('contact').some((c) => c.id === 'c-old') && s.db.snapshot() !== '', 'the old lead is still there');
    await s.consent.suppress(base({ contactId: 'c-lead', actorType: 'SUBJECT', reasonCode: 'DATA_ERASURE_REQUEST' }));
    const erased = await retention.assess('t1', 'c-lead', now);
    assert(erased.action === 'PROCESS_ERASURE_REQUEST' && erased.keepMinimalSuppressionRecord, 'an erasure request recorded as a suppression is detected');
    let code = 'NO_ERROR';
    try { await retention.assess('t2', 'c-ana', now); } catch (e) { code = (e as ConsentDomainError).code; }
    assert(code === 'CONTACT_NOT_FOUND', 'the assessment is tenant-scoped');
  }

  // ============================================================ I. Static: nothing is activated (D-MKT-24)
  {
    const root = join(__dirname, '..', 'src');
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
    });
    // M5 (D-MKT-47): the Marketing campaign engine is the planned consumer (check before every send attempt); nothing else is.
    const outside = walk(root).filter((p) => !p.includes(join('modules', 'consent')) && !p.includes(join('modules', 'marketing-campaigns')));
    const consumers = outside.filter((p) => /CommercialEligibilityService|ContactRetentionService/.test(readFileSync(p, 'utf8')));
    assert(consumers.length === 0, 'only the M5 campaign engine consumes the eligibility service; nothing else (legacy audience, legacy worker, endpoints) does');
    const audienceFiles = walk(join(root, 'modules', 'admin-campaigns')).filter((p) => /ConsentService|ConsentModule|consumer-profile|modules.consent/.test(readFileSync(p, 'utf8')));
    assert(audienceFiles.length === 0, 'the campaign audience and worker do not use the consent ledger');
    const audience = readFileSync(join(root, 'modules', 'admin-campaigns', 'campaign-audience.service.ts'), 'utf8');
    const queue = readFileSync(join(root, 'modules', 'admin-campaigns', 'campaign-email-queue.service.ts'), 'utf8');
    const prefs = readFileSync(join(root, 'modules', 'marketing-preferences', 'marketing-preferences.service.ts'), 'utf8');
    // D-MKT-54 (M5.1): the legacy worker was retired and no longer reads preferences nor reaches the mail provider; only the
    // read-only legacy audience history and the preferences service keep using UserMarketingPreference.
    assert(/userMarketingPreference/.test(audience) && /userMarketingPreference/.test(prefs), 'the legacy audience history and preferences still run on UserMarketingPreference');
    assert(!/userMarketingPreference/.test(queue), 'the retired legacy worker no longer reads UserMarketingPreference');
    assert(!/EmailService|sendEmail|nodemailer/.test(queue), 'the retired legacy worker has no path to the mail provider');
    assert(/LEGACY_ENGINE_RETIRED|legacyEngineRetired|LEGACY_ENGINE_DISABLED_REASON/.test(queue) && /status:\s*'SKIPPED'/.test(queue), 'the retired legacy worker only marks pending deliveries as SKIPPED');
    assert(!/commercialConsent|Eligibility/.test(audience + queue + prefs), 'audience, worker and preferences do not reference the ledger');
    const retentionSrc = readFileSync(join(root, 'modules', 'consent', 'contact-retention.service.ts'), 'utf8');
    const eligSrc = readFileSync(join(root, 'modules', 'consent', 'commercial-eligibility.service.ts'), 'utf8');
    assert(!/\.(create|update|upsert|delete|deleteMany|updateMany|createMany)\(|\$transaction|\$executeRaw/.test(retentionSrc + eligSrc), 'the eligibility and retention services never write');
    assert(!/@(Controller|Get|Post|Patch|Put|Delete)\(/.test(retentionSrc + eligSrc), 'no controller or route (internal only)');
    assert(!/birthDate\s*:\s*[^,\n]*age|\bage\b\s*:/.test(eligSrc), 'the age is computed on the fly and never stored');
  }

  console.log('\nALL CONSENT ELIGIBILITY TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error('FAIL (unexpected):', e);
  process.exit(1);
});
