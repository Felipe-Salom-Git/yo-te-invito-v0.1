/**
 * M5.3 / H-12 (D-MKT-80) — The unsubscribe link of an EXTERNAL contact (no account) is recorded in the consent ledger through the
 * existing `ConsentService.revokeConsent` (SUBJECT without user), keeps the operational mark as defence in depth, never becomes a
 * permanent suppression and does not touch any other channel. In-memory Prisma / limiter / stubs: NOT PostgreSQL, NOT Redis, NOT SMTP.
 * Run: pnpm --filter api run test:recipient-unsubscribe-external
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMERCIAL_PROMOTIONS_PURPOSE, DOI_SOURCE_CHANNELS } from '@yo-te-invito/shared';
import { RateLimiterService } from '../src/common/rate-limit/rate-limiter.service';
import { ConsentDomainError } from '../src/modules/consent/consent.util';
import { ContactsLinkService } from '../src/modules/contacts/contacts-link.service';
import { deriveUnsubscribeToken } from '../src/modules/marketing-campaigns/campaign-token.util';
import { RecipientUnsubscribeService } from '../src/modules/marketing-preferences/recipient-unsubscribe.service';
import { PublicMarketingController } from '../src/public/public-marketing.controller';
import { grant } from './consent-fixture.util';
import { ADMIN, BLOCKS, MKT, OPEN_ENV, SENDER_ADDRESS, campaignFixture, type CampaignFixture } from './marketing-campaigns-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const SECRET = OPEN_ENV.MARKETING_UNSUBSCRIBE_SECRET;
const ADULT = { birthDate: new Date('1990-01-01T00:00:00Z'), birthDateTrust: 'SUBJECT_DECLARED' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;

function external(f: CampaignFixture, id: string, email: string, fullName = 'Lucía Gómez', tenantId = 't1') {
  f.s.db.seed('contact', { id, tenantId, fullName, fullNameTrust: 'CAPTURED', ...ADULT });
  f.s.db.seed('contactIdentity', { id: `i-${id}`, tenantId, contactId: id, type: 'EMAIL', valueNormalized: email, emailUniqueKey: email, isPrimary: true, primaryKey: 'EMAIL' });
  f.s.db.seed('contactInteraction', { id: `ix-${id}`, tenantId, contactId: id, kind: 'MARKETING_IMPORT_CAPTURE', sourceChannel: 'MARKETING_IMPORT', outcome: 'CREATED', requestKey: `cap-${id}-0000001`, occurredAt: new Date('2026-11-20T10:00:00Z'), declaredSource: 'WEB_FORM' });
}
function event(f: CampaignFixture, id: string, action: string, seq: number, over: Record<string, unknown> = {}, tenantId = 't1', textVersionId = f.v.id) {
  const isText = action === 'GRANTED' || action === 'REQUESTED';
  f.s.db.seed('commercialConsentEvent', {
    id: `${action[0]}-${id}-${seq}`, tenantId, contactId: id, identityId: `i-${id}`, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action,
    actorType: action === 'SUPPRESSED' ? 'SYSTEM' : 'SUBJECT', subjectProof: action === 'GRANTED' ? 'DOUBLE_OPT_IN' : null, reasonCode: action === 'SUPPRESSED' ? 'HARD_BOUNCE' : null,
    textVersionId: isText ? textVersionId : null, sourceChannel: 'TEST_SEED', requestKey: `seed-${id}-${action}-${seq}-${++n}`, payloadHash: 'a'.repeat(64), streamSeq: seq, ...over,
  });
}
const granted = (f: CampaignFixture, id: string, seq = 1) => event(f, id, 'GRANTED', seq);

async function fixture() {
  const f = await campaignFixture();
  await f.s.consent.grantConsent(grant(f.v.id)); // ana: registered
  for (const [id, email, name] of [['e-lucia', 'lucia@example.com', 'Lucía Gómez'], ['e-sin', 'sin@example.com', 'Sin Nombre'], ['e-rev', 'rev@example.com', 'Rev Uno'], ['e-sup', 'sup@example.com', 'Sup Dos']] as const) {
    external(f, id, email, name);
    granted(f, id);
  }
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never);
  const [sender] = await f.senders.list(MKT);
  return { f, sender };
}
async function campaign(f: CampaignFixture, senderId: string, name: string, filters: Record<string, unknown> = { population: 'EXTERNAL', eligibleEmail: true }) {
  const d = await f.campaigns.create(MKT, { name, objective: 'CAPTACION', subject: 'Sumate', blocks: BLOCKS, senderId, audience: { kind: 'FILTERS', filters } } as never);
  return (await f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never)).id as string;
}
const rcps = (f: CampaignFixture) => f.s.db.rows('marketingCampaignRecipient');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rcp = (f: CampaignFixture, campaignId: string, contactId: string): any => rcps(f).find((r) => r.campaignId === campaignId && r.contactId === contactId);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tokenOf = (r: any) => deriveUnsubscribeToken(SECRET, r.id);
const ledger = (f: CampaignFixture, contactId: string, tenantId = 't1') => f.s.db.rows('commercialConsentEvent').filter((e) => e.tenantId === tenantId && e.contactId === contactId).sort((a, b) => a.streamSeq - b.streamSeq);
const revocations = (f: CampaignFixture, contactId: string) => ledger(f, contactId).filter((e) => e.action === 'REVOKED');
/** Materialise + queue only (nothing sent): what the reconciler does before the workers run. */
async function materialise(f: CampaignFixture, now = new Date(Date.now() + 1000)) {
  await f.runner.tick(now);
  const jobs = [...f.queue.jobs];
  f.queue.jobs = [];
  return jobs;
}

async function main() {
  // ============================================================ 1-3. A confirmed, eligible external contact unsubscribes
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A');
    const jobs = await materialise(f);
    const lucia = rcp(f, a, 'e-lucia');
    assert((await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL')).eligible === true && jobs.length >= 4, 'before the link the external contact is confirmed and eligible');
    const usersBefore = f.s.db.rows('user').length;
    const res = await f.unsub.unsubscribe(tokenOf(lucia));
    assert(res !== null && lucia !== undefined, 'the valid link is accepted without a session');
    const rev = revocations(f, 'e-lucia');
    assert(rev.length === 1 && rev[0].actorType === 'SUBJECT' && rev[0].actorUserId === null && rev[0].userId === null && rev[0].subjectProof === null, 'H-12: a REVOKED event is written by the SUBJECT with NO user, NO account and NO proof invented');
    assert(rev[0].identityId === 'i-e-lucia' && rev[0].channel === 'EMAIL' && rev[0].purpose === 'COMMERCIAL_PROMOTIONS' && rev[0].sourceChannel === 'UNSUBSCRIBE_TOKEN' && rev[0].sourceEntityType === 'MarketingCampaignRecipient' && rev[0].sourceEntityId === lucia.id, 'the event is bound to the concrete identity, to EMAIL and to the recipient whose link was used (verifiable evidence)');
    assert(rev[0].subjectProof !== 'DOUBLE_OPT_IN' && f.s.db.rows('user').length === usersBefore, 'DOUBLE_OPT_IN is not reused as proof of a revocation and no user was fabricated');
    assert(ledger(f, 'e-lucia').map((e) => e.action).join() === 'GRANTED,REVOKED', 'append-only: the grant is kept and the revocation is added after it');
    assert(rcps(f).find((r) => r.id === lucia.id)!.unsubscribedAt !== null, 'the operational mark of the recipient is written in the same operation');
    const one = await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL');
    assert(one.eligible === false && one.reasons.includes('CONSENT_REVOKED'), 'individual evaluator: no longer eligible (CONSENT_REVOKED)');
    const many = (await f.batch.evaluate('t1', ['e-lucia', 'e-sin'], ['EMAIL'])).get('e-lucia')?.EMAIL?.result;
    assert(JSON.stringify(one) === JSON.stringify(many), 'batch evaluator: IDENTICAL decision and reasons as the individual one');
    const sinOne = await f.eligibility.evaluate('t1', 'e-sin', 'EMAIL');
    const sinMany = (await f.batch.evaluate('t1', ['e-lucia', 'e-sin'], ['EMAIL'])).get('e-sin')?.EMAIL?.result;
    assert(sinOne.eligible && JSON.stringify(sinOne) === JSON.stringify(sinMany), 'other contacts are untouched and both evaluators still agree');

    // ============================================================ 5-6. Estimates and new campaigns
    const est = await f.planning.estimateAudience(MKT, { audience: { kind: 'FILTERS', filters: { population: 'EXTERNAL', eligibleEmail: true } } } as never);
    assert(est.eligible === 3, 'new estimates exclude the contact (3 of 4 left)');
    const crm = await f.contacts.list(MKT, { population: 'EXTERNAL', eligibleEmail: true } as never, { page: 1, limit: 25, sort: 'createdAt', direction: 'desc' } as never, new Date());
    const crmLucia = (await f.contacts.list(MKT, { population: 'EXTERNAL' } as never, { page: 1, limit: 25, sort: 'createdAt', direction: 'desc' } as never, new Date())).items.find((i) => i.id === 'e-lucia');
    assert(crm.total === 3 && crmLucia?.email.consentStatus === 'REVOKED' && crmLucia.email.eligible === false, 'the CRM reflects the revocation (consent REVOKED, not eligible)');
    const b = await campaign(f, sender.id, 'B');
    await materialise(f, new Date(Date.now() + 3000));
    assert(!rcps(f).some((r) => r.campaignId === b && r.contactId === 'e-lucia') && rcps(f).filter((r) => r.campaignId === b).length === 3, 'a NEW campaign never materialises the contact');

    // ============================================================ 7-9. Already materialised, retries, manual resend
    const b2Recipient = rcp(f, a, 'e-sin'); // another contact of A stays eligible
    const before = f.mail.calls.length;
    for (const j of jobs) await f.dispatcher.attempt(j.recipientId, new Date(Date.now() + 4000));
    assert(!f.mail.calls.slice(before).some((c) => c.to === 'lucia@example.com') && rcp(f, a, 'e-lucia').status === 'SKIPPED', 'campaign A (materialised BEFORE the link): the contact is skipped, nothing is sent to it');
    assert(f.mail.calls.slice(before).some((c) => c.to === 'sin@example.com') && b2Recipient !== undefined, 'the rest of campaign A is still sent');
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: lucia.id }, data: { status: 'PENDING', attempts: 1, lastResult: 'TEMPORARY', nextAttemptAt: new Date(0) } });
    const m1 = f.mail.calls.length;
    const retry = await f.dispatcher.attempt(lucia.id, new Date(Date.now() + 5000));
    assert(f.mail.calls.length === m1 && retry.kind !== 'SENT', 'a RETRY after the link sends nothing');
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: lucia.id }, data: { status: 'FAILED', attempts: 3, lastResult: 'PERMANENT_PROVIDER', failureCode: 'SMTP_SEND_FAILED', nextAttemptAt: null } });
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id: a }, data: { status: 'PARTIAL', completedAt: new Date() } });
    const rs = await f.resend.request(MKT, a, { recipientIds: [lucia.id], requestKey: 'resend-unsub-ext-0001', acknowledgeDuplicates: true } as never).catch(() => null);
    const m2 = f.mail.calls.length;
    for (const j of [...f.queue.jobs]) await f.dispatcher.attempt(j.recipientId, new Date(Date.now() + 6000));
    await f.dispatcher.attempt(lucia.id, new Date(Date.now() + 6000));
    assert(f.mail.calls.length === m2 && (rs === null || rcp(f, a, 'e-lucia').status !== 'SENT'), 'a MANUAL RESEND after the link never reaches the contact (revalidated before the attempt)');

    // ============================================================ 10. Same link again
    const eventsBefore = f.s.db.rows('commercialConsentEvent').length;
    const again = await f.unsub.unsubscribe(tokenOf(lucia));
    const again2 = await f.unsub.unsubscribe(tokenOf(lucia));
    assert(again !== null && again2 !== null && f.s.db.rows('commercialConsentEvent').length === eventsBefore && revocations(f, 'e-lucia').length === 1, 'repeating the SAME link has no duplicate effects (idempotent, one REVOKED)');
    assert((await f.unsub.preview(tokenOf(lucia)))?.alreadyUnsubscribed === true, 'the preview of a used link says it was already used');

    // ============================================================ 22. Independent of other channels and transactional mail
    assert(f.s.db.rows('commercialConsentEvent').every((e) => e.channel === 'EMAIL') && !f.s.db.rows('commercialConsentEvent').some((e) => e.channel === 'WHATSAPP'), 'only the EMAIL stream is written: WhatsApp is not touched');
    assert(!f.s.db.rows('commercialConsentEvent').some((e) => e.action === 'SUPPRESSED' && e.contactId === 'e-lucia') && ledger(f, 'e-lucia').every((e) => e.action !== 'SUPPRESSED'), 'a voluntary revocation is NOT a suppression');
    assert(f.s.db.rows('userMarketingPreference').length === 0 || !f.s.db.rows('userMarketingPreference').some((p) => p.userId === 'e-lucia'), 'no legacy preference is created for an external contact');
  }

  // ============================================================ 11-12. Invalid token and tenant isolation
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A');
    await materialise(f);
    // the same person in ANOTHER tenant, confirmed there
    const tv2 = await f.s.text.register({ tenantId: 't2', channel: 'EMAIL', text: 'Acepto recibir promociones por email de Yo Te Invito.', actorUserId: 'other-admin' });
    external(f, 'x-lucia', 'lucia@example.com', 'Lucía Gómez', 't2');
    event(f, 'x-lucia', 'GRANTED', 1, {}, 't2', tv2.id);
    const t2Before = JSON.stringify(ledger(f, 'x-lucia', 't2'));
    const all = f.s.db.rows('commercialConsentEvent').length;
    assert((await f.unsub.unsubscribe('f'.repeat(64))) === null && (await f.unsub.unsubscribe('not-a-token')) === null && f.s.db.rows('commercialConsentEvent').length === all, 'an invalid token changes nothing and answers like any invalid link');
    await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'e-lucia')));
    assert(JSON.stringify(ledger(f, 'x-lucia', 't2')) === t2Before && (await f.eligibility.evaluate('t2', 'x-lucia', 'EMAIL')).eligible === true, 'the link of tenant t1 never touches the same address in tenant t2');
    assert(revocations(f, 'e-lucia').every((e) => e.tenantId === 't1'), 'the event belongs to the tenant of the recipient');
  }

  // ============================================================ 13-14. Previously revoked / suppressed contacts
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A');
    await materialise(f);
    event(f, 'e-rev', 'REVOKED', 2); // the holder had already revoked (e.g. from the preference centre)
    const evBefore = ledger(f, 'e-rev').length;
    await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'e-rev')));
    assert(ledger(f, 'e-rev').length === evBefore && rcp(f, a, 'e-rev').unsubscribedAt !== null, 'a contact already revoked: no second REVOKED, the recipient is still marked');
    event(f, 'e-sup', 'SUPPRESSED', 2);
    await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'e-sup')));
    const st = await f.s.consent.getEffectiveState('t1', 'e-sup', 'EMAIL');
    assert(st.suppressed === true && !ledger(f, 'e-sup').some((e) => e.action === 'SUPPRESSION_LIFTED'), 'a suppressed contact: the suppression stays in force (independent; nothing lifts it)');
    assert((await f.eligibility.evaluate('t1', 'e-sup', 'EMAIL')).reasons.includes('SUPPRESSED'), 'and it remains ineligible because of the suppression');
  }

  // ============================================================ 15. A confirmation requested BEFORE the unsubscribe cannot bring the consent back
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A');
    await materialise(f);
    event(f, 'e-lucia', 'REQUESTED', 2); // a fresh confirmation was requested after the grant
    f.s.db.seed('contactConfirmationRequest', { id: 'rq-old', tenantId: 't1', contactId: 'e-lucia', identityId: 'i-e-lucia', status: 'PENDING', purpose: 'COMMERCIAL_PROMOTIONS', origin: 'PUBLIC_SIGNUP', tokenHash: 'e'.repeat(64), textVersionId: f.v.id, createdAt: new Date(Date.now() - 3600_000), expiresAt: new Date(Date.now() + 3600_000), activeKey: 'e-lucia:i-e-lucia:EMAIL:COMMERCIAL_PROMOTIONS' });
    await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'e-lucia')));
    const req = f.s.db.rows('contactConfirmationRequest').find((r) => r.id === 'rq-old')!;
    assert(req.status === 'INVALIDATED' && req.activeKey === null && req.resolvedAt !== null, 'the open confirmation request of that identity is invalidated in the same operation');
    const doi = (key: string) => f.s.consent.confirmDoubleOptIn(
      { tenantId: 't1', contactId: 'e-lucia', identityId: 'i-e-lucia', channel: 'EMAIL', purpose: COMMERCIAL_PROMOTIONS_PURPOSE, sourceChannel: DOI_SOURCE_CHANNELS.CONFIRM, sourceEntityType: 'ContactConfirmationRequest', sourceEntityId: 'rq-old', requestKey: key, textVersionId: f.v.id },
      { verifyRequest: async () => undefined, afterWrite: async () => undefined },
    );
    const late = await doi('doi-late-confirm-001').then(() => null, (e) => e);
    assert(late instanceof ConsentDomainError && late.code === 'NO_PENDING_REQUEST' && (await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL')).eligible === false, 'the old link of that request can no longer grant: the ledger has no pending request');

    // ============================================================ 17. A NEW legitimate consent after the unsubscribe
    await sleep(8);
    await f.s.consent.requestConsent({ tenantId: 't1', contactId: 'e-lucia', identityId: 'i-e-lucia', channel: 'EMAIL', sourceChannel: DOI_SOURCE_CHANNELS.REQUEST, sourceEntityType: 'ContactConfirmationRequest', sourceEntityId: 'rq-new', requestKey: 'doi-req-new-0000001', textVersionId: f.v.id });
    const ok = await f.s.consent.confirmDoubleOptIn(
      { tenantId: 't1', contactId: 'e-lucia', identityId: 'i-e-lucia', channel: 'EMAIL', purpose: COMMERCIAL_PROMOTIONS_PURPOSE, sourceChannel: DOI_SOURCE_CHANNELS.CONFIRM, sourceEntityType: 'ContactConfirmationRequest', sourceEntityId: 'rq-new', requestKey: 'doi-confirm-new-0001', textVersionId: f.v.id },
      { verifyRequest: async () => undefined, afterWrite: async () => undefined },
    );
    assert(ok.status === 'OK' && (await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL')).eligible === true, 'a new legitimate double opt-in after the unsubscribe makes the contact eligible again (ledger decides)');
    const c = await campaign(f, sender.id, 'C');
    const before = f.mail.calls.length;
    for (const j of await materialise(f, new Date(Date.now() + 9000))) await f.dispatcher.attempt(j.recipientId, new Date(Date.now() + 9000));
    assert(rcp(f, c, 'e-lucia')?.status === 'SENT' && f.mail.calls.slice(before).some((m) => m.to === 'lucia@example.com'), 'UNSUBSCRIBED_LINK of an OLD campaign does not shadow the newer consent: the new campaign reaches the contact');
    // a mark that is NEWER than the grant still blocks (defence kept)
    const cr = rcp(f, c, 'e-lucia');
    await f.unsub.unsubscribe(tokenOf(cr));
    assert(rcp(f, c, 'e-lucia').unsubscribedAt !== null && (await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL')).eligible === false, 'a new unsubscribe after the new consent revokes again');
  }

  // ============================================================ 16. Linking an account later does not reactivate anything
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A');
    await materialise(f);
    await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'e-lucia')));
    const evBefore = f.s.db.rows('commercialConsentEvent').length;
    f.s.db.seed('user', { id: 'u-lucia', tenantId: 't1', role: 'USER', email: 'lucia@example.com', emailVerified: new Date(), firstName: 'Lucía', lastName: 'Gómez', preferences: { dateOfBirth: '1990-01-01', city: 'Salta' } });
    const linked = await new ContactsLinkService(f.s.db.prisma as never).syncFromAccount({ tenantId: 't1', userId: 'u-lucia', requestKey: 'sync-key-lucia-0001' });
    assert(linked.status === 'OK' && f.s.db.rows('contact').find((x) => x.id === 'e-lucia')?.linkedUserId === 'u-lucia', 'the account is linked later');
    assert(f.s.db.rows('commercialConsentEvent').length === evBefore && (await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL')).eligible === false, 'linking creates NO consent event and the contact stays revoked');
    const link2 = await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'e-lucia')));
    assert(link2 !== null && revocations(f, 'e-lucia').length === 1, 'the old link of a contact that now has an account still works and adds nothing duplicated');
  }

  // ============================================================ 18. The ledger fails: honoured anyway, not presented as updated, recoverable
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A');
    await materialise(f);
    const failing = { revokeConsent: async () => { throw new ConsentDomainError('CONTACT_UNAVAILABLE', 'simulated'); } };
    const broken = new RecipientUnsubscribeService(f.s.db.prisma as never, f.optOut, failing as never);
    const r = rcp(f, a, 'e-sin');
    assert((await broken.unsubscribe(tokenOf(r))) !== null, 'the link answers normally even if the ledger cannot take the event');
    assert(rcp(f, a, 'e-sin').unsubscribedAt !== null && revocations(f, 'e-sin').length === 0, 'the operational mark is kept and NO ledger event is invented');
    assert((await f.eligibility.evaluate('t1', 'e-sin', 'EMAIL')).eligible === true, 'the consent is NOT presented as updated (the ledger still says granted)');
    const chk = await f.guard.check(rcp(f, a, 'e-sin') as never);
    assert(!chk.ok && chk.skipReason === 'UNSUBSCRIBED_LINK', 'sending stays blocked by the operational protection');
    assert(await f.guard.check({ ...rcp(f, a, 'e-sin'), id: 'other', unsubscribedAt: null } as never).then((x) => !x.ok && x.skipReason === 'UNSUBSCRIBED_LINK'), 'also through ANOTHER campaign of the same contact');
    assert((await f.unsub.reconcile('missing')) === 'NOT_APPLICABLE' && (await f.unsub.reconcile(rcp(f, a, 'e-lucia').id)) === 'NOT_APPLICABLE', 'reconcile ignores unknown recipients and recipients that never unsubscribed');
    assert((await f.unsub.reconcile(r.id)) === 'REVOKED' && revocations(f, 'e-sin').length === 1 && (await f.eligibility.evaluate('t1', 'e-sin', 'EMAIL')).eligible === false, 'a controlled reconcile (explicit, not automatic) writes the revocation once');
    assert(['REVOKED', 'NOOP'].includes(await f.unsub.reconcile(r.id)) && revocations(f, 'e-sin').length === 1, 'reconcile is idempotent (a replay of the same request key adds no event)');
    // retry through the link itself
    const r2 = rcp(f, a, 'e-rev');
    await broken.unsubscribe(tokenOf(r2));
    await f.unsub.unsubscribe(tokenOf(r2));
    assert(revocations(f, 'e-rev').length === 1, 'using the same link again retries the ledger write idempotently');
  }

  // ============================================================ 19-21. Redis down, registered users, historical links
  {
    const { f, sender } = await fixture();
    const a = await campaign(f, sender.id, 'A', { eligibleEmail: true });
    await materialise(f);
    const store = { consume: async () => { throw new Error('redis down'); }, release: async () => { throw new Error('redis down'); }, settle: async () => { throw new Error('redis down'); } };
    const ctrl = new PublicMarketingController(f.prefs, new RateLimiterService(store as never));
    const req = { headers: {}, ip: '203.0.113.9', socket: { remoteAddress: '203.0.113.9' } } as never;
    const out = await ctrl.unsubscribePost(req, { token: tokenOf(rcp(f, a, 'e-lucia')) } as never);
    assert(out !== null && revocations(f, 'e-lucia').length === 1, 'Redis unavailable: a valid unsubscribe is still processed and recorded (never lost)');
    const bad = await ctrl.unsubscribePost(req, { token: 'f'.repeat(64) } as never).then(() => null, (e) => e);
    assert(bad !== null, 'an invalid token is still rejected with the limiter down');
    // registered user through the same recipient link: unchanged behaviour
    f.s.db.seed('userMarketingPreference', { id: 'pp-ana', tenantId: 't1', userId: 'ana', emailOptIn: true, emailOptInAt: new Date() });
    await f.unsub.unsubscribe(tokenOf(rcp(f, a, 'c-ana')));
    const ana = revocations(f, 'c-ana');
    assert(ana.length === 1 && ana[0].actorUserId === 'ana' && ana[0].userId === 'ana', 'regression: a REGISTERED user keeps being revoked through the account (with the user)');
    assert(f.s.db.rows('userMarketingPreference').find((p) => p.id === 'pp-ana')?.emailOptIn === false, 'regression: the legacy flag of a registered user is turned off, never on');
    // historical (legacy) links
    f.s.db.seed('userMarketingPreference', { id: 'pp-bob', tenantId: 't1', userId: 'bob', emailOptIn: true, emailOptInAt: new Date(), emailUnsubscribeToken: 'b'.repeat(64) });
    const legacy = await f.prefs.unsubscribeByToken('b'.repeat(64));
    assert(legacy !== null && f.s.db.rows('userMarketingPreference').find((p) => p.id === 'pp-bob')?.emailOptIn === false, 'regression: historical (legacy) unsubscribe links keep working');
  }

  // ============================================================ Static guarantees
  {
    const src = readFileSync(join(__dirname, '..', 'src', 'modules', 'marketing-preferences', 'recipient-unsubscribe.service.ts'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert(!/commercialConsentEvent\.(create|update|delete)|\$executeRaw|emailQueue|EmailQueueService|WHATSAPP/i.test(code), 'the unsubscribe service has no second writer of the ledger, no raw SQL, no transactional mail and no other channel');
    assert(/this\.consent\.revokeConsent\(/.test(src) && /actorType: 'SUBJECT'/.test(src) && !/DOUBLE_OPT_IN/.test(code), 'the revocation goes through ConsentService.revokeConsent as SUBJECT and never claims a DOUBLE_OPT_IN proof');
    const guard = readFileSync(join(__dirname, '..', 'src', 'modules', 'marketing-campaigns', 'campaign-recipient-guard.service.ts'), 'utf8');
    assert(/UNSUBSCRIBED_LINK/.test(guard) && /latestGrant/.test(guard), 'the UNSUBSCRIBED_LINK protection is kept (and compared with the latest grant)');
    const svc = readFileSync(join(__dirname, '..', 'src', 'modules', 'consent', 'consent.service.ts'), 'utf8');
    assert(!/UNSUBSCRIBE_TOKEN|MarketingCampaignRecipient/.test(svc), 'ConsentService needed no change for H-12 (no special case for this flow)');
  }

  console.log('ALL OK: external contact unsubscribe recorded in the ledger (H-12)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
