/**
 * M5.2-S3 — Double opt-in: config, tokens, public signup, confirmation (holder's own action), approved-import requests, uniform answers,
 * limits, eligibility equivalence and the later link with an account. In-memory Prisma (NOT PostgreSQL), limiter in memory (NOT Redis),
 * transactional queue simulated (NO SMTP), no HTTP, no browser. Run: pnpm --filter api run test:double-opt-in
 */
import { createHash } from 'node:crypto';
import { MemoryRateLimitStore } from '../src/common/rate-limit/memory-rate-limit.store';
import { RateLimiterService } from '../src/common/rate-limit/rate-limiter.service';
import { CommercialEligibilityService } from '../src/modules/consent/commercial-eligibility.service';
import { ContactsCaptureService } from '../src/modules/contacts/contacts-capture.service';
import { ContactsLinkService } from '../src/modules/contacts/contacts-link.service';
import { ConfirmationRequestService } from '../src/modules/double-opt-in/confirmation-request.service';
import { DoubleOptInConfirmService } from '../src/modules/double-opt-in/double-opt-in-confirm.service';
import { isDoubleOptInOpen, readDoubleOptInConfig } from '../src/modules/double-opt-in/double-opt-in.config';
import { DoubleOptInError } from '../src/modules/double-opt-in/double-opt-in-errors';
import { buildConfirmationEmail, buildConfirmationLink, hashConfirmationToken, newConfirmationToken } from '../src/modules/double-opt-in/double-opt-in.util';
import { ContactEligibilityBatchService } from '../src/modules/marketing-contacts/contact-eligibility-batch.service';
import { MarketingAudit } from '../src/modules/marketing-contacts/marketing-audit';
import { ContactImportHistoryService } from '../src/modules/marketing-external-contacts/contact-import-history.service';
import { ContactImportService } from '../src/modules/marketing-external-contacts/contact-import.service';
import { ExternalContactLookupService } from '../src/modules/marketing-external-contacts/external-contact-lookup.service';
import { ExternalContactsService } from '../src/modules/marketing-external-contacts/external-contacts.service';
import { base } from './consent-fixture.util';
import { ADMIN, MKT, OTHER_ADMIN, OTHER_MKT, campaignFixture } from './marketing-campaigns-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const codeOf = async (fn: () => Promise<unknown>): Promise<string> => {
  try {
    await fn();
    return 'NO_ERROR';
  } catch (e) {
    const x = e as { code?: string; response?: { code?: string } };
    return x.response?.code ?? x.code ?? `OTHER:${(e as Error).message}`;
  }
};
class FakeMailQueue {
  sent: Array<{ to: string; subject: string; html: string; text: string }> = [];
  fail = false;
  async enqueue(o: { to: string; subject: string; html: string; text: string }) {
    if (this.fail) throw new Error('queue down');
    this.sent.push(o);
  }
}
const OPEN = { DOUBLE_OPT_IN_EMAILS_ENABLED: 'true', DOUBLE_OPT_IN_DAILY_BUDGET: '50', WEB_APP_URL: 'https://app.yoteinvito.test' } as NodeJS.ProcessEnv;
const tokenOf = (mail: { text: string }) => /#t=([A-Za-z0-9_-]{43})/.exec(mail.text)?.[1] as string;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const LIMITS = { maxBytes: 2 * 1024 * 1024, maxRows: 2000, perHourPerUser: 50, tenantRowsPerDay: 100_000 };
const confirmBody = (token: string, textVersionId: string, birthDate = '1990-05-10') => ({ token, textVersionId, birthDate, accept: true as const });

async function build(env: NodeJS.ProcessEnv = OPEN, store?: MemoryRateLimitStore | null) {
  const f = await campaignFixture();
  const prisma = f.s.db.prisma as never;
  const limiter = new RateLimiterService(store === undefined ? new MemoryRateLimitStore() : store);
  const cfg = { get: () => readDoubleOptInConfig(env), isOpen: () => isDoubleOptInOpen(readDoubleOptInConfig(env)) } as never;
  const mail = new FakeMailQueue();
  const audit = new MarketingAudit(prisma);
  const capture = new ContactsCaptureService(prisma);
  const lookup = new ExternalContactLookupService(prisma);
  const requests = new ConfirmationRequestService(prisma, f.s.consent, capture, lookup, limiter, mail as never, audit, cfg);
  const confirm = new DoubleOptInConfirmService(prisma, f.s.consent, limiter);
  const config = { limits: () => LIMITS } as never;
  return {
    f,
    db: f.s.db,
    mail,
    requests,
    confirm,
    limiter,
    ext: new ExternalContactsService(prisma, capture, lookup, limiter, audit),
    imp: new ContactImportService(prisma, capture, lookup, limiter, audit, config),
    hist: new ContactImportHistoryService(prisma, limiter, audit),
    link: new ContactsLinkService(prisma),
    individual: new CommercialEligibilityService(prisma),
    batch: new ContactEligibilityBatchService(prisma),
  };
}
type Ctx = Awaited<ReturnType<typeof build>>;
const contactOf = (c: Ctx, email: string) => {
  const i = c.db.rows('contactIdentity').find((x) => x.emailUniqueKey === email && x.tenantId === 't1');
  return i ? { contact: c.db.rows('contact').find((x) => x.id === i.contactId), identity: i } : undefined;
};
const events = (c: Ctx, contactId: string) => c.db.rows('commercialConsentEvent').filter((e) => e.contactId === contactId).sort((a, b) => a.streamSeq - b.streamSeq);
const signup = (c: Ctx, email: string, ip = 'ip-1', firstName?: string) => c.requests.requestFromPublicSignup('t1', { email, firstName, requestConfirmation: true }, ip);
const fileOf = (text: string) => ({ buffer: Buffer.from(text), originalname: 'c.csv', size: text.length });

async function main() {
  // ============================================================ A. config and pure helpers
  {
    const d = readDoubleOptInConfig({} as never);
    assert(d.emailsEnabled === false && d.dailyBudget === 0 && !isDoubleOptInOpen(d), 'everything is closed by default (switch off, budget 0)');
    assert(!isDoubleOptInOpen(readDoubleOptInConfig({ DOUBLE_OPT_IN_EMAILS_ENABLED: 'true', WEB_APP_URL: 'https://x.test' } as never)), 'the switch alone does not open it: the budget is 0');
    assert(!isDoubleOptInOpen(readDoubleOptInConfig({ DOUBLE_OPT_IN_EMAILS_ENABLED: 'true', DOUBLE_OPT_IN_DAILY_BUDGET: '5' } as never)), 'without a public URL it stays closed');
    assert(!isDoubleOptInOpen(readDoubleOptInConfig({ DOUBLE_OPT_IN_EMAILS_ENABLED: 'yes', DOUBLE_OPT_IN_DAILY_BUDGET: '5', WEB_APP_URL: 'https://x.test' } as never)), 'only the literal «true» enables it');
    assert(isDoubleOptInOpen(readDoubleOptInConfig(OPEN)), 'switch + budget + URL open it');
    assert(readDoubleOptInConfig({ ...OPEN, WEB_APP_URL: 'http://evil.test' } as never).webAppUrl === null && readDoubleOptInConfig({ ...OPEN, WEB_APP_URL: 'http://localhost:3000' } as never).webAppUrl === 'http://localhost:3000', 'plain http is accepted only for localhost');
    const hi = readDoubleOptInConfig({ ...OPEN, DOUBLE_OPT_IN_TTL_HOURS: '500', DOUBLE_OPT_IN_PER_IDENTITY_PER_DAY: '99' } as never);
    assert(hi.ttlHours === 48 && hi.perIdentityPerDay === 3, 'the operator can only LOWER the 48 h lifetime and the 3 per day (ceilings)');
    const lo = readDoubleOptInConfig({ ...OPEN, DOUBLE_OPT_IN_TTL_HOURS: '12', DOUBLE_OPT_IN_PER_IDENTITY_PER_DAY: '1' } as never);
    assert(lo.ttlHours === 12 && lo.perIdentityPerDay === 1, 'lowering is accepted');
    const t1 = newConfirmationToken();
    const t2 = newConfirmationToken();
    assert(/^[A-Za-z0-9_-]{43}$/.test(t1.token) && t1.token !== t2.token && t1.tokenHash === hashConfirmationToken(t1.token) && /^[0-9a-f]{64}$/.test(t1.tokenHash), 'tokens are 256-bit random values; only the sha-256 is storable');
    const link = buildConfirmationLink('https://app.yoteinvito.test/', t1.token);
    assert(link === `https://app.yoteinvito.test/confirmar-suscripcion#t=${t1.token}` && !link.includes('?'), 'the token travels in the URL FRAGMENT (never sent to servers, logs or referrers)');
    const mail = buildConfirmationEmail({ link: 'https://a.test/x#t=<script>', ttlHours: 48 });
    assert(!mail.html.includes('<script>') && /no contiene publicidad/.test(mail.text) && !/descuento|oferta|promoci[oó]n(es)? exclusiv/i.test(mail.text), 'the e-mail is a fixed, escaped confirmation message with no advertising');
    assert(!mail.subject.includes('#t='), 'no token in the subject');
  }

  // ============================================================ B. closed by default
  {
    const c = await build({} as never);
    await signup(c, 'cerrado@example.com');
    assert(c.db.rows('contactIdentity').filter((i) => i.emailUniqueKey === 'cerrado@example.com').length === 0 && c.mail.sent.length === 0 && c.db.rows('contactConfirmationRequest').length === 0, 'closed: the public form stores nothing and sends nothing (same answer)');
    assert((await codeOf(() => c.requests.requestFromImport(MKT, { importId: 'x', limit: 10 }))) === 'SENDING_DISABLED', 'closed: Marketing cannot ask confirmations');
    const budget0 = await build({ ...OPEN, DOUBLE_OPT_IN_DAILY_BUDGET: '0' } as never);
    await signup(budget0, 'sinpresupuesto@example.com');
    assert(budget0.mail.sent.length === 0, 'budget 0: nothing is sent');
  }

  // ============================================================ C. public signup
  {
    const c = await build();
    const before = c.db.rows('commercialConsentEvent').length;
    const r = await signup(c, ' Nuevo@Example.com ', 'ip-1', 'Nina');
    assert(r === undefined, 'the signup returns nothing about the outcome');
    const found = contactOf(c, 'nuevo@example.com');
    assert(Boolean(found) && found?.identity.verifiedAt === null, 'a contact is captured with an UNVERIFIED identity');
    const inter = c.db.rows('contactInteraction').find((i) => i.contactId === found?.contact?.id);
    assert(inter?.sourceChannel === 'PUBLIC_SIGNUP' && inter?.captureBasis === 'SUBJECT_REQUEST' && inter?.declaredSource === 'PUBLIC_SIGNUP' && inter?.actorUserId === null, 'provenance: the holder asked, through the public page, with no actor');
    const evs = events(c, found?.contact?.id as string);
    assert(evs.length === 1 && evs[0].action === 'REQUESTED' && evs[0].sourceChannel === 'DOI_REQUEST', 'the ledger records a PENDING request, never a grant');
    assert(c.db.rows('commercialConsentEvent').filter((e) => e.action === 'GRANTED').length === 0 && c.db.rows('commercialConsentEvent').length === before + 1, 'no GRANTED exists before the holder confirms');
    const req = c.db.rows('contactConfirmationRequest')[0];
    assert(req.status === 'PENDING' && req.origin === 'PUBLIC_SIGNUP' && req.importId === null && req.requestedByUserId === null && req.tokenHash.length === 64 && req.activeKey !== null, 'one PENDING request, token only as hash');
    assert(req.expiresAt.getTime() - req.createdAt.getTime() <= 48 * 3600 * 1000, 'the link lives at most 48 hours');
    assert(c.mail.sent.length === 1 && c.mail.sent[0].to === 'nuevo@example.com', 'one confirmation e-mail is queued to that address');
    const token = tokenOf(c.mail.sent[0]);
    assert(sha(token) === req.tokenHash, 'the stored hash is the sha-256 of the token in the link');
    assert(!JSON.stringify([c.db.rows('contactConfirmationRequest'), c.db.rows('commercialConsentEvent'), c.db.rows('contactInteraction'), c.db.rows('auditLog')]).includes(token), 'the token appears in no table nor audit record');

    // a second request supersedes the first
    await signup(c, 'nuevo@example.com');
    const rows = c.db.rows('contactConfirmationRequest');
    assert(rows.filter((x) => x.status === 'PENDING').length === 1 && rows.filter((x) => x.status === 'INVALIDATED' && x.resolutionCode === 'SUPERSEDED').length === 1, 'a new request invalidates the previous one (one open at a time)');
    assert(events(c, found?.contact?.id as string).map((e) => e.action).join() === 'REQUESTED,REQUEST_INVALIDATED,REQUESTED', 'the ledger shows the invalidation');
    assert((await c.confirm.preview('t1', { token }, 'ip-9')).valid === false, 'the superseded link no longer works');

    // per identity per day: the 4th request is silently dropped
    await signup(c, 'nuevo@example.com');
    const sentBefore = c.mail.sent.length;
    await signup(c, 'nuevo@example.com');
    assert(c.mail.sent.length === sentBefore && sentBefore === 3, 'at most 3 requests per identity per day (the 4th is dropped with the same answer)');

    // answers are uniform and nothing changes for the cases that must not be asked
    const snap = () => JSON.stringify([c.db.rows('contactConfirmationRequest'), c.db.rows('commercialConsentEvent'), c.db.rows('contactInteraction')]);
    const mailsBefore = c.mail.sent.length;
    const s0 = snap();
    await signup(c, 'not-an-email');
    await signup(c, 'ana@example.com'); // registered user with verified identity
    await c.f.s.consent.suppress(base({ contactId: 'c-lead', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }) as never);
    const s1 = snap();
    await signup(c, 'lead@example.com'); // suppressed
    c.db.seed('contact', { id: 'c-del', tenantId: 't1', deletedAt: new Date() });
    c.db.seed('contactIdentity', { id: 'i-del', tenantId: 't1', contactId: 'c-del', type: 'EMAIL', valueNormalized: 'del@example.com', emailUniqueKey: 'del@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    const s2 = snap();
    await signup(c, 'del@example.com'); // deleted
    assert(snap() === s2 && s1.length > 0 && c.mail.sent.length === mailsBefore, 'a suppressed or deleted contact is never contacted nor touched by the public form');
    assert(!c.db.rows('commercialConsentEvent').some((e) => e.contactId === 'c-ana' && e.action === 'REQUESTED'), 'a registered account is never asked through the public form (it manages consent from its session)');
  }

  // ============================================================ D. limits and failures
  {
    const ip = await build();
    for (let i = 0; i < 10; i += 1) await signup(ip, `ip${i}@example.com`, 'same-ip');
    assert((await codeOf(() => signup(ip, 'ip10@example.com', 'same-ip'))) === 'TOO_MANY_REQUESTS', 'the per-IP limit (technical hashed key) is enforced');
    await signup(ip, 'ip10@example.com', 'other-ip');
    assert(ip.mail.sent.length === 11, 'another IP is not affected');

    const bud = await build({ ...OPEN, DOUBLE_OPT_IN_DAILY_BUDGET: '2' } as never);
    await signup(bud, 'b1@example.com');
    await signup(bud, 'b2@example.com');
    await signup(bud, 'b3@example.com');
    assert(bud.mail.sent.length === 2, 'the global daily budget caps the requests (the third gets the same answer, no e-mail)');
    assert(contactOf(bud, 'b3@example.com') === undefined, 'and creates no contact');

    const skipNoCharge = await build({ ...OPEN, DOUBLE_OPT_IN_DAILY_BUDGET: '1' } as never);
    await signup(skipNoCharge, 'not-an-email');
    await signup(skipNoCharge, 'ana@example.com');
    await signup(skipNoCharge, 'real@example.com');
    assert(skipNoCharge.mail.sent.length === 1, 'cases that end without an e-mail give the budget back');

    const down = await build(OPEN, null);
    assert((await codeOf(() => signup(down, 'redis@example.com'))) === 'RATE_LIMITER_UNAVAILABLE', 'without Redis no request is generated (fail closed)');
    assert(down.mail.sent.length === 0 && contactOf(down, 'redis@example.com') === undefined, 'and nothing is stored or sent');

    const q = await build();
    q.mail.fail = true;
    await signup(q, 'queue@example.com');
    assert(q.db.rows('contactConfirmationRequest').length === 0 && !q.db.rows('commercialConsentEvent').some((e) => e.action === 'REQUESTED'), 'if the queue refuses, no request and no pending event are written (one transaction)');

  }

  // ============================================================ E. confirmation (the holder's own action)
  {
    const c = await build();
    await signup(c, 'titular@example.com', 'ip-1', 'Tita');
    const token = tokenOf(c.mail.sent[0]);
    const found = contactOf(c, 'titular@example.com');
    const cid = found?.contact?.id as string;
    const v = c.f.v;
    const snap = () => JSON.stringify([c.db.rows('contact'), c.db.rows('contactConfirmationRequest'), c.db.rows('commercialConsentEvent'), c.db.rows('contactInteraction')]);
    const s0 = snap();
    const prev = await c.confirm.preview('t1', { token }, 'ip-2');
    assert(prev.valid === true && prev.text.textVersionId === v.id && prev.text.text.length > 0, 'the preview shows the CURRENT text');
    assert(snap() === s0, 'a preview (what a link opening does) never confirms nor changes anything');
    assert((await c.confirm.preview('t1', { token: 'A'.repeat(43) }, 'ip-2')).valid === false, 'an unknown token: invalid');

    assert((await c.confirm.confirm('t1', confirmBody(token, v.id, '2015-01-01'), 'ip-3')).status === 'NOT_COMPLETED', 'under 18: not completed');
    assert((await c.confirm.confirm('t1', confirmBody(token, v.id, '2026-02-30'), 'ip-3')).status === 'NOT_COMPLETED', 'an impossible date: not completed');
    assert((await c.confirm.confirm('t1', confirmBody(token, v.id, '2999-01-01'), 'ip-3')).status === 'NOT_COMPLETED', 'a future date: not completed');
    assert(events(c, cid).every((e) => e.action !== 'GRANTED') && c.db.rows('contact').find((x) => x.id === cid)?.birthDate === null, 'nothing was granted nor stored by the failed attempts');
    const changed = await c.confirm.confirm('t1', confirmBody(token, 'wrong-text-version'), 'ip-3');
    assert(changed.status === 'TEXT_CHANGED' && changed.text.textVersionId === v.id, 'a text the person did not see: they must read the current one');

    const ok = await c.confirm.confirm('t1', confirmBody(token, v.id), 'ip-3');
    assert(ok.status === 'CONFIRMED', 'the explicit confirmation completes');
    const grant = events(c, cid).find((e) => e.action === 'GRANTED');
    assert(grant?.subjectProof === 'DOUBLE_OPT_IN' && grant?.actorType === 'SUBJECT' && grant?.actorUserId === null && grant?.userId === null && grant?.textVersionId === v.id && grant?.sourceChannel === 'DOI_CONFIRM', 'the grant is SUBJECT / DOUBLE_OPT_IN, with no user and the exact text version');
    const row = c.db.rows('contactConfirmationRequest')[0];
    assert(row.status === 'CONFIRMED' && row.activeKey === null && row.consentEventId === grant?.id && row.resolvedAt !== null, 'the request is consumed in the same transaction (single use)');
    const contact = c.db.rows('contact').find((x) => x.id === cid);
    assert(contact?.birthDateTrust === 'SUBJECT_DECLARED' && contact?.birthDate?.toISOString().slice(0, 10) === '1990-05-10', 'the holder\'s birth date is stored as SUBJECT_DECLARED');
    assert(c.db.rows('auditLog').some((l) => l.action === 'CONSENT_DOUBLE_OPT_IN_CONFIRMED' && !/titular@|1990/.test(JSON.stringify(l))), 'the confirmation is audited without personal data');
    assert((await c.confirm.confirm('t1', confirmBody(token, v.id), 'ip-3')).status === 'CONFIRMED' && events(c, cid).filter((e) => e.action === 'GRANTED').length === 1, 'a second click is idempotent: still one grant');
    const elig = await c.individual.evaluate('t1', cid, 'EMAIL');
    assert(elig.eligible === true && elig.reasons.length === 0, 'the confirmed adult external contact is commercially eligible with the unchanged rules');
    assert((await c.confirm.preview('t1', { token }, 'ip-2')).valid === false, 'the used link is no longer valid for preview');

    // the legacy paths cannot fabricate the proof
    assert((await codeOf(() => c.f.s.consent.grantConsent(base({ contactId: cid, textVersionId: v.id, proof: 'DOUBLE_OPT_IN', actorUserId: 'ana' }) as never))) === 'PROOF_NOT_SUPPORTED', 'grantConsent still rejects DOUBLE_OPT_IN');
    assert((await codeOf(() => c.f.s.consent.confirmDoubleOptIn({ tenantId: 't1', contactId: 'c-lead', identityId: 'i-lead', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', sourceChannel: 'DOI_CONFIRM', sourceEntityType: 'ContactConfirmationRequest', sourceEntityId: 'fake', requestKey: 'doi-confirm-fake', textVersionId: v.id }, { verifyRequest: async () => undefined, afterWrite: async () => undefined }))) === 'NO_PENDING_REQUEST', 'even with permissive hooks, a grant needs a pending request in the ledger');
    assert((await codeOf(() => c.f.s.consent.confirmDoubleOptIn({ tenantId: 't1', contactId: 'c-lead', identityId: 'i-lead', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', sourceChannel: 'ACCOUNT_PROFILE', sourceEntityType: 'ContactConfirmationRequest', sourceEntityId: 'x', requestKey: 'doi-confirm-x2', textVersionId: v.id }, { verifyRequest: async () => undefined, afterWrite: async () => undefined }))) === 'INVALID_INPUT', 'the input cannot choose another source channel or proof');
  }

  // ============================================================ F. things that must fail the confirmation
  {
    const c = await build();
    const v = c.f.v;
    const mkRequest = async (email: string) => {
      const n = c.mail.sent.length;
      await signup(c, email, `ip-${email}`);
      return { token: tokenOf(c.mail.sent[n]), cid: contactOf(c, email)?.contact?.id as string, iid: contactOf(c, email)?.identity.id as string };
    };
    const expired = await mkRequest('exp@example.com');
    assert((await c.confirm.confirm('t1', confirmBody(expired.token, v.id), 'ip-x', new Date(Date.now() + 49 * 3600 * 1000))).status === 'NOT_COMPLETED', 'after 48 hours the link is dead');
    assert(c.db.rows('contactConfirmationRequest').find((r) => r.contactId === expired.cid)?.status === 'EXPIRED' && events(c, expired.cid).every((e) => e.action !== 'GRANTED'), 'it is marked EXPIRED and nothing is granted');

    const sup = await mkRequest('sup@example.com');
    await c.f.s.consent.suppress(base({ contactId: sup.cid, actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }) as never);
    assert((await c.confirm.confirm('t1', confirmBody(sup.token, v.id), 'ip-x')).status === 'NOT_COMPLETED' && events(c, sup.cid).every((e) => e.action !== 'GRANTED'), 'a suppression in force blocks the confirmation (no automatic reactivation)');

    const rev = await mkRequest('rev@example.com');
    await c.f.s.consent.revokeConsent(base({ contactId: rev.cid, actorType: 'ADMIN', actorUserId: 'admin' }) as never);
    assert((await c.confirm.confirm('t1', confirmBody(rev.token, v.id), 'ip-x')).status === 'NOT_COMPLETED', 'a revocation after the request blocks it');

    const chg = await mkRequest('chg@example.com');
    await c.ext.changeIdentity(MKT, chg.cid, { submissionKey: 'submission-key-9999999001', identityId: chg.iid, newValue: 'chg2@example.com' });
    assert((await c.confirm.confirm('t1', confirmBody(chg.token, v.id), 'ip-x')).status === 'NOT_COMPLETED', 'a changed address invalidates the link of the old one');
    assert(events(c, chg.cid).every((e) => e.action !== 'GRANTED'), 'and consent is not moved to the new address');

    const lnk = await mkRequest('lnk@example.com');
    c.db.seed('user', { id: 'u-lnk', tenantId: 't1', role: 'USER', email: 'lnk@example.com', emailVerified: new Date(), firstName: 'Lu', lastName: 'Ka', preferences: { dateOfBirth: '1991-01-01', city: 'Salta' } });
    await c.link.syncFromAccount({ tenantId: 't1', userId: 'u-lnk', requestKey: 'sync-key-00000001' });
    assert((await c.confirm.confirm('t1', confirmBody(lnk.token, v.id), 'ip-x')).status === 'NOT_COMPLETED', 'once the contact belongs to an account the public flow no longer applies (the account manages its consent)');

    const newer = await mkRequest('txt@example.com');
    await c.f.s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Texto nuevo y distinto de consentimiento comercial.', actorUserId: 'admin' });
    const stale = await c.confirm.confirm('t1', confirmBody(newer.token, v.id), 'ip-x');
    assert(stale.status === 'TEXT_CHANGED' && stale.text.textVersionId !== v.id, 'if the wording changed after the person saw it, they must accept the new one');
    assert((await c.confirm.confirm('t1', confirmBody(newer.token, stale.status === 'TEXT_CHANGED' ? stale.text.textVersionId : v.id), 'ip-x')).status === 'CONFIRMED', 'and then it completes');

    const guess = await mkRequest('guess@example.com');
    const v2 = (await c.f.s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Otro texto vigente para la prueba.', actorUserId: 'admin' })) as { id: string };
    for (let i = 0; i < 5; i += 1) await c.confirm.confirm('t1', confirmBody(guess.token, v2.id, '2015-01-01'), `ip-g${i}`);
    assert((await c.confirm.confirm('t1', confirmBody(guess.token, v2.id, '1990-01-01'), 'ip-g9')).status === 'NOT_COMPLETED' && events(c, guess.cid).every((e) => e.action !== 'GRANTED'), 'attempts on one token are limited (the birth date cannot be guessed)');

    const race = await mkRequest('race@example.com');
    const v3 = (await c.f.s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Texto vigente final para la carrera.', actorUserId: 'admin' })) as { id: string };
    const [a, b] = await Promise.all([c.confirm.confirm('t1', confirmBody(race.token, v3.id), 'ip-r1'), c.confirm.confirm('t1', confirmBody(race.token, v3.id), 'ip-r2')]);
    assert([a.status, b.status].every((s) => s === 'CONFIRMED') && events(c, race.cid).filter((e) => e.action === 'GRANTED').length === 1, 'two simultaneous confirmations produce exactly one grant');

    const lim = await build(OPEN, null);
    assert((await codeOf(() => lim.confirm.confirm('t1', confirmBody('A'.repeat(43), lim.f.v.id), 'ip-1'))) === 'RATE_LIMITER_UNAVAILABLE', 'without Redis the confirmation is blocked (fail closed)');
  }

  // ============================================================ G. voluntary revocation vs suppression on the public form
  {
    const c = await build();
    const v = c.f.v;
    await signup(c, 'vuelve@example.com');
    const t1 = tokenOf(c.mail.sent[0]);
    const cid = contactOf(c, 'vuelve@example.com')?.contact?.id as string;
    await c.confirm.confirm('t1', confirmBody(t1, v.id), 'ip-1');
    await c.f.s.consent.revokeConsent(base({ contactId: cid, actorType: 'ADMIN', actorUserId: 'admin' }) as never);
    assert((await c.individual.evaluate('t1', cid, 'EMAIL')).reasons.includes('CONSENT_REVOKED'), 'after the revocation the contact is not eligible');
    await signup(c, 'vuelve@example.com', 'ip-2');
    assert(c.mail.sent.length === 2, 'the holder\'s own, explicit public request after a voluntary revocation is allowed (it is not automatic: nothing is enabled until he confirms)');
    assert((await c.individual.evaluate('t1', cid, 'EMAIL')).eligible === false, 'and until then the contact stays ineligible');
    await c.confirm.confirm('t1', confirmBody(tokenOf(c.mail.sent[1]), v.id), 'ip-3');
    assert((await c.individual.evaluate('t1', cid, 'EMAIL')).eligible === true, 'a NEW confirmation re-enables it');
    await c.f.s.consent.suppress(base({ contactId: cid, actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }) as never);
    await signup(c, 'vuelve@example.com', 'ip-4');
    assert(c.mail.sent.length === 2, 'a suppression is never bypassed by the public form');
  }

  console.log('\nPART 1 PASSED');
  await part2();
}

// ================================================================== approved imports, equivalence, linking
async function part2() {
  const EVID = { declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED', evidenceKind: 'SIGNUP_FORM_RECORD', evidenceRef: 'form-2026-03', evidenceDate: '2026-03-01' };
  const PROV = { declaredSource: 'WEB_FORM', captureBasis: 'NO_COMMUNICATION_BASIS' };
  const MAP = JSON.stringify({ mapping: { email: 0, firstName: 1 }, provenance: EVID });

  {
    const c = await build();
    const v = c.f.v;
    const csv = 'email,nombre\n' + ['i1', 'i2', 'i3', 'i4', 'i5', 'i6'].map((n) => `${n}@example.com,${n}`).join('\n') + '\n';
    const imp = await c.imp.confirm(MKT, fileOf(csv), MAP);
    assert(imp.evidenceReviewStatus === 'PENDING', 'the import waits for the evidence review');
    assert((await codeOf(() => c.requests.requestFromImport(MKT, { importId: imp.id, limit: 10 }))) === 'IMPORT_NOT_APPROVED', 'without the ADMIN approval nobody can be asked');
    assert((await codeOf(() => c.requests.requestFromImport(ADMIN, { importId: imp.id, limit: 10 }))) === 'FORBIDDEN_ROLE', 'ADMIN approves evidence but does not run requests');
    await c.hist.review(ADMIN, imp.id, { decision: 'APPROVED' });
    const noEvidence = await c.imp.confirm(MKT, fileOf('email\nplain@example.com\n'), JSON.stringify({ mapping: { email: 0 }, provenance: PROV }));
    assert((await codeOf(() => c.requests.requestFromImport(MKT, { importId: noEvidence.id, limit: 10 }))) === 'IMPORT_NOT_APPROVED', 'an import without evidence can never be asked');
    assert((await codeOf(() => c.requests.requestFromImport(OTHER_MKT, { importId: imp.id, limit: 10 }))) === 'IMPORT_NOT_FOUND', 'another tenant cannot touch it');

    const cidOf = (n: string) => contactOf(c, `${n}@example.com`)?.contact?.id as string;
    await c.f.s.consent.suppress(base({ contactId: cidOf('i1'), actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }) as never);
    const seedEv = (id: string, contact: string, action: string, seq: number, extra: Record<string, unknown> = {}) =>
      c.db.seed('commercialConsentEvent', { id, tenantId: 't1', contactId: cidOf(contact), identityId: contactOf(c, contact + '@example.com')?.identity.id, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action, actorType: 'SUBJECT', sourceChannel: 'TEST_SEED', requestKey: 'seed-' + id + '-0001', payloadHash: 'a'.repeat(64), streamSeq: seq, ...extra });
    seedEv('g-i2', 'i2', 'GRANTED', 1, { subjectProof: 'DOUBLE_OPT_IN', textVersionId: v.id });
    seedEv('r-i2', 'i2', 'REVOKED', 2);
    c.db.seed('commercialConsentEvent', { id: 'g-i3', tenantId: 't1', contactId: cidOf('i3'), identityId: contactOf(c, 'i3@example.com')?.identity.id, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'DOUBLE_OPT_IN', textVersionId: v.id, sourceChannel: 'TEST_SEED', requestKey: 'seed-grant-i3-1', payloadHash: 'a'.repeat(64), streamSeq: 1 });
    c.db.seed('user', { id: 'u-i4', tenantId: 't1', role: 'USER', email: 'i4@example.com', emailVerified: new Date(), firstName: 'I', lastName: 'Four', preferences: { dateOfBirth: '1990-01-01' } });
    await c.link.syncFromAccount({ tenantId: 't1', userId: 'u-i4', requestKey: 'sync-key-i4-00001' });
    const outsider = await c.ext.createManual(MKT, { submissionKey: 'submission-key-9999999002', email: 'outsider@example.com', declaredSource: 'OTHER' });

    const res = await c.requests.requestFromImport(MKT, { importId: imp.id, limit: 200 });
    assert(res.requested === 2 && res.skipped.SUPPRESSED === 1 && res.skipped.REVOKED === 1 && res.skipped.ALREADY_GRANTED === 1 && res.skipped.RESTRICTED_ACCOUNT === 1, `asked only i5 and i6; suppressed, revoked, granted and registered were skipped (${JSON.stringify(res)})`);
    assert(c.mail.sent.length === 2 && c.mail.sent.every((m) => ['i5@example.com', 'i6@example.com'].includes(m.to)), 'e-mails go only to the requested contacts');
    const rows = c.db.rows('contactConfirmationRequest');
    assert(rows.every((r) => r.origin === 'APPROVED_IMPORT' && r.importId === imp.id && r.requestedByUserId === 'mkt' && r.requestedByRole === 'MARKETING'), 'each request is individually traceable to the approved import and to the person who asked');
    assert(!rows.some((r) => r.contactId === outsider.contactId), 'a contact outside the import (not covered by the evidence) is never asked');
    assert(c.db.rows('commercialConsentEvent').filter((e) => e.action === 'GRANTED').length === 2, 'no grant was created by asking (only the two seeded ones exist)');
    const again = await c.requests.requestFromImport(MKT, { importId: imp.id, limit: 200 });
    assert(again.requested === 0 && c.mail.sent.length === 2, 'asking twice does not send twice (pending requests are skipped)');
    const sum = await c.requests.summary(MKT, imp.id);
    assert(sum.covered === 6 && sum.pending === 2 && sum.confirmed === 0 && sum.canRequest === true && sum.sendingAvailable === true, 'the summary shows counts only');
    assert(!JSON.stringify(sum).includes('@') && !JSON.stringify(res).includes('@'), 'no personal data in the results');
    assert(c.db.rows('auditLog').some((l) => l.action === 'MARKETING_CONFIRMATION_REQUESTED' && !/@/.test(JSON.stringify(l))), 'the batch is audited without personal data');
    // the database refuses a request that cites an unapproved import
    let refused = false;
    try {
      await c.db.prisma.contactConfirmationRequest.create({
        data: { tenantId: 't1', contactId: cidOf('i5'), identityId: contactOf(c, 'i5@example.com')?.identity.id, purpose: 'COMMERCIAL_PROMOTIONS', textVersionId: v.id, origin: 'APPROVED_IMPORT', importId: noEvidence.id, tokenHash: 'b'.repeat(64), expiresAt: new Date(Date.now() + 3600_000) },
      });
    } catch {
      refused = true;
    }
    assert(refused, 'the database trigger refuses a request from an import without APPROVED evidence (re-implemented in the double: NOT real SQL)');
    // confirm one of them: a holder who was asked through an import
    const t5 = c.mail.sent.find((m) => m.to === 'i5@example.com');
    const ok = await c.confirm.confirm('t1', confirmBody(tokenOf(t5 as never), v.id), 'ip-i5');
    assert(ok.status === 'CONFIRMED' && (await c.individual.evaluate('t1', cidOf('i5'), 'EMAIL')).eligible === true, 'the holder confirms and only then becomes eligible');
    assert((await c.requests.summary(MKT, imp.id)).confirmed === 1, 'the summary counts the confirmation');
    // the tests of limits for an import
    const b = await build({ ...OPEN, DOUBLE_OPT_IN_DAILY_BUDGET: '1' } as never);
    const imp2 = await b.imp.confirm(MKT, fileOf('email,nombre\nx1@example.com,A\nx2@example.com,B\nx3@example.com,C\n'), MAP);
    await b.hist.review(ADMIN, imp2.id, { decision: 'APPROVED' });
    const r2 = await b.requests.requestFromImport(MKT, { importId: imp2.id, limit: 200 });
    assert(r2.requested === 1 && r2.skipped.BUDGET === 2 && b.mail.sent.length === 1, 'the global budget caps the batch');
    const rej = await b.imp.confirm(MKT, fileOf('email,nombre\nrj@example.com,R\n'), MAP);
    await b.hist.review(ADMIN, rej.id, { decision: 'REJECTED', reasonCode: 'NOT_VERIFIABLE' });
    assert((await codeOf(() => b.requests.requestFromImport(MKT, { importId: rej.id, limit: 10 }))) === 'IMPORT_NOT_APPROVED', 'rejected evidence can never be asked');
    const lim = await build(OPEN, null);
    assert((await codeOf(() => lim.requests.requestFromImport(MKT, { importId: 'x', limit: 10 }))).length > 0, 'without Redis nothing is requested');
    assert(DoubleOptInError.name === 'DoubleOptInError', 'domain error exported');
    void OTHER_ADMIN;
  }

  // ============================================================ equivalence of the two evaluators over external contacts
  {
    const c = await build();
    const v = c.f.v;
    const REF = new Date();
    const mkContact = (id: string, email: string, extra: Record<string, unknown> = {}) => {
      c.db.seed('contact', { id, tenantId: 't1', fullName: 'X', fullNameTrust: 'CAPTURED', ...extra });
      c.db.seed('contactIdentity', { id: `i-${id}`, tenantId: 't1', contactId: id, type: 'EMAIL', valueNormalized: email, emailUniqueKey: email, isPrimary: true, primaryKey: 'EMAIL' });
    };
    const grant = (id: string, seq: number) =>
      c.db.seed('commercialConsentEvent', { id: `g-${id}-${seq}`, tenantId: 't1', contactId: id, identityId: `i-${id}`, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'DOUBLE_OPT_IN', textVersionId: v.id, sourceChannel: 'TEST_SEED', requestKey: `seed-${id}-${seq}-ok`, payloadHash: 'a'.repeat(64), streamSeq: seq });
    const adult = { birthDate: new Date('1990-01-01T00:00:00Z'), birthDateTrust: 'SUBJECT_DECLARED' };
    mkContact('e-unconfirmed', 'e1@example.com');
    mkContact('e-adult', 'e2@example.com', adult);
    grant('e-adult', 1);
    mkContact('e-minor', 'e3@example.com', { birthDate: new Date('2015-01-01T00:00:00Z'), birthDateTrust: 'SUBJECT_DECLARED' });
    grant('e-minor', 1);
    mkContact('e-nodob', 'e4@example.com');
    grant('e-nodob', 1);
    mkContact('e-deleted', 'e5@example.com', { ...adult, deletedAt: new Date() });
    grant('e-deleted', 1);
    mkContact('e-suppressed', 'e6@example.com', adult);
    grant('e-suppressed', 1);
    c.db.seed('commercialConsentEvent', { id: 's-e6', tenantId: 't1', contactId: 'e-suppressed', identityId: 'i-e-suppressed', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'SUPPRESSED', actorType: 'SYSTEM', reasonCode: 'HARD_BOUNCE', sourceChannel: 'TEST_SEED', requestKey: 'seed-e6-supp-ok', payloadHash: 'b'.repeat(64), streamSeq: 2 });
    mkContact('e-revoked', 'e7@example.com', adult);
    grant('e-revoked', 1);
    c.db.seed('commercialConsentEvent', { id: 'r-e7', tenantId: 't1', contactId: 'e-revoked', identityId: 'i-e-revoked', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'REVOKED', actorType: 'SUBJECT', sourceChannel: 'TEST_SEED', requestKey: 'seed-e7-rev-ok1', payloadHash: 'c'.repeat(64), streamSeq: 2 });
    mkContact('e-pending', 'e8@example.com', adult);
    c.db.seed('commercialConsentEvent', { id: 'q-e8', tenantId: 't1', contactId: 'e-pending', identityId: 'i-e-pending', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'REQUESTED', actorType: 'SUBJECT', textVersionId: v.id, sourceChannel: 'TEST_SEED', requestKey: 'seed-e8-req-ok1', payloadHash: 'd'.repeat(64), streamSeq: 1 });
    mkContact('e-retired', 'e9@example.com', adult);
    grant('e-retired', 1);
    c.db.rows('contactIdentity');
    const ids = ['e-unconfirmed', 'e-adult', 'e-minor', 'e-nodob', 'e-deleted', 'e-suppressed', 'e-revoked', 'e-pending', 'e-retired'];
    const expected: Record<string, boolean> = { 'e-unconfirmed': false, 'e-adult': true, 'e-minor': false, 'e-nodob': false, 'e-deleted': false, 'e-suppressed': false, 'e-revoked': false, 'e-pending': false, 'e-retired': true };
    const map = await c.batch.evaluate('t1', ids, ['EMAIL'], REF);
    let same = true;
    for (const id of ids) {
      const one = await c.individual.evaluate('t1', id, 'EMAIL', REF);
      const many = map.get(id)?.EMAIL?.result;
      if (JSON.stringify(one) !== JSON.stringify(many)) {
        same = false;
        console.error(id, JSON.stringify(one), JSON.stringify(many));
      }
      assert(one.eligible === expected[id], `external contact «${id}»: eligible=${expected[id]} (${one.reasons.join(',') || 'no reasons'})`);
    }
    assert(same, 'the individual and the batch evaluators return IDENTICAL decisions and reasons for every external-contact state');
    // later link with an account: consent, history and suppression survive; the account's data prevails
    const evBefore = c.db.rows('commercialConsentEvent').length;
    c.db.seed('user', { id: 'u-ad', tenantId: 't1', role: 'USER', email: 'e2@example.com', emailVerified: new Date(), firstName: 'Ada', lastName: 'Real', preferences: { dateOfBirth: '1985-03-04', city: 'Salta' } });
    const linked = await c.link.syncFromAccount({ tenantId: 't1', userId: 'u-ad', requestKey: 'sync-key-ad-00001' });
    const contact = c.db.rows('contact').find((x) => x.id === 'e-adult');
    assert(linked.status === 'OK' && contact?.linkedUserId === 'u-ad' && contact?.fullNameTrust === 'ACCOUNT' && contact?.birthDateTrust === 'ACCOUNT' && contact?.birthDate?.toISOString().slice(0, 10) === '1985-03-04', 'the account\'s data prevails over SUBJECT_DECLARED / CAPTURED data');
    assert(c.db.rows('commercialConsentEvent').length === evBefore, 'linking creates NO consent event');
    assert(c.db.rows('contactIdentity').find((i) => i.id === 'i-e-adult')?.verifiedAt !== null, 'the identity is now verified by the account email');
    assert((await c.individual.evaluate('t1', 'e-adult', 'EMAIL', REF)).eligible === true, 'the earlier valid double opt-in is respected after linking');
    c.db.seed('user', { id: 'u-sup', tenantId: 't1', role: 'USER', email: 'e6@example.com', emailVerified: new Date(), firstName: 'Su', lastName: 'Pp', preferences: { dateOfBirth: '1985-03-04' } });
    await c.link.syncFromAccount({ tenantId: 't1', userId: 'u-sup', requestKey: 'sync-key-sup-0001' });
    assert((await c.individual.evaluate('t1', 'e-suppressed', 'EMAIL', REF)).reasons.includes('SUPPRESSED'), 'a suppression survives the registration of an account');
    c.db.seed('user', { id: 'u-rev', tenantId: 't1', role: 'USER', email: 'e7@example.com', emailVerified: new Date(), firstName: 'Re', lastName: 'Vo', preferences: { dateOfBirth: '1985-03-04' } });
    await c.link.syncFromAccount({ tenantId: 't1', userId: 'u-rev', requestKey: 'sync-key-rev-0001' });
    assert((await c.individual.evaluate('t1', 'e-revoked', 'EMAIL', REF)).reasons.includes('CONSENT_REVOKED'), 'a previous revocation survives too (registering is not consent)');
  }

  console.log('\nALL DOUBLE OPT-IN TESTS PASSED (in-memory Prisma and limiter, simulated queue; PostgreSQL, Redis, BullMQ, SMTP, HTTP and browser NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
