/**
 * M5-S4 — Audience materialization from frozen filters, the check before every attempt, unsubscribe links (campaign recipients and
 * legacy tokens), List-Unsubscribe headers, SMTP error classification and the isolation of the legacy engine.
 * In-memory Prisma / limiter / stubs: NOT PostgreSQL, NOT Redis, NOT SMTP.
 * Run: pnpm --filter api run test:marketing-campaign-audience
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { MemoryRateLimitStore } from '../src/common/rate-limit/memory-rate-limit.store';
import { RateLimiterService } from '../src/common/rate-limit/rate-limiter.service';
import { classifySmtpError } from '../src/email/smtp-error.util';
import { AdminCampaignsService } from '../src/modules/admin-campaigns/admin-campaigns.service';
import { CampaignEmailQueueService } from '../src/modules/admin-campaigns/campaign-email-queue.service';
import { isLegacyCampaignEngineEnabled } from '../src/modules/admin-campaigns/legacy-engine.util';
import { verifyFrozenIntegrity } from '../src/modules/marketing-campaigns/campaign-audience.service';
import { buildOneClickUrl, buildUnsubscribeUrl, deriveUnsubscribeToken, hashUnsubscribeToken, listUnsubscribeHeaders, messageIdFor } from '../src/modules/marketing-campaigns/campaign-token.util';
import { PublicMarketingController } from '../src/public/public-marketing.controller';
import { base, grant, VERIFIED } from './consent-fixture.util';
import { ADMIN, BLOCKS, MKT, OPEN_ENV, SENDER_ADDRESS, campaignFixture, code, type CampaignFixture } from './marketing-campaigns-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const SECRET = OPEN_ENV.MARKETING_UNSUBSCRIBE_SECRET;

/** Confirmed campaign (NOW) moved to PREPARING by hand (the real start is M5-S5) and materialised. */
async function startedCampaign(f: CampaignFixture, over: Record<string, unknown> = {}) {
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never).catch(() => null);
  const [sender] = await f.senders.list(MKT);
  const d = await f.campaigns.create(MKT, { name: 'Promo', subject: 'Novedades', blocks: BLOCKS, senderId: sender.id, audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } }, ...over } as never);
  await f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
  await (f.s.db.prisma as any).marketingCampaign.update({ where: { id: d.id }, data: { status: 'PREPARING', startedAt: new Date() } });
  const row = () => f.s.db.rows('marketingCampaign').find((r) => r.id === d.id)!;
  return { id: d.id, row };
}

async function withRecipient(setup?: (f: CampaignFixture) => Promise<void>) {
  const f = await campaignFixture();
  await f.s.consent.grantConsent(grant(f.v.id));
  if (setup) await setup(f);
  const c = await startedCampaign(f);
  const res = await f.audience.materialize(c.row() as never);
  const recipient = () => f.s.db.rows('marketingCampaignRecipient')[0];
  return { f, c, res, recipient };
}

async function main() {
  // ============================================================ A. Materialization from frozen filters
  {
    const f = await campaignFixture();
    await f.s.consent.grantConsent(grant(f.v.id)); // ana: GRANTED
    await f.s.consent.grantConsent(grant(f.v.id, { contactId: 'c-bob', actorUserId: 'bob' }));
    await f.s.consent.revokeConsent(base({ contactId: 'c-bob', actorType: 'SUBJECT', actorUserId: 'bob' })); // bob: REVOKED
    const c = await startedCampaign(f);
    const res = await f.audience.materialize(c.row() as never);
    assert(res.matching === 2 && res.eligible === 1 && res.excluded === 1 && res.recipients === 1, 'matching 2 (ana, bob), eligible 1, excluded 1: only the contact with an active explicit consent is a recipient');
    assert(res.excludedReasons !== null && res.excludedReasons.CONSENT_REVOKED === 1, 'the exclusion reasons are counted (no personal data)');
    const rows = f.s.db.rows('marketingCampaignRecipient');
    const r = rows[0];
    assert(r.contactId === 'c-ana' && r.identityId === 'i-ana' && r.status === 'PENDING' && r.attempts === 0, 'the recipient is bound to the CONCRETE identity that was selected');
    assert(r.identityFingerprint === sha('ana@example.com') && r.targetHint !== 'ana@example.com' && r.targetHint.includes('***'), 'identity fingerprint stored, the e-mail itself is NOT copied (only a masked hint)');
    assert(!JSON.stringify(rows).includes('ana@example.com'), 'no recipient row contains the e-mail address');
    const token = deriveUnsubscribeToken(SECRET, r.id);
    assert(/^[0-9a-f]{64}$/.test(token) && r.unsubscribeTokenHash === hashUnsubscribeToken(token) && r.unsubscribeTokenHash !== token, 'the unsubscribe token is derived (HMAC) and ONLY its hash is stored');
    assert(!JSON.stringify(f.s.db.snapshot()).includes(token), 'the raw token appears nowhere in the stored data');
    assert(deriveUnsubscribeToken(SECRET, r.id) === token && deriveUnsubscribeToken('another-secret-another-secret-123456', r.id) !== token, 'the same link is re-derived for every retry; another secret yields another token');
    const camp = c.row();
    assert(camp.status === 'PREPARING', 'materialization does not change the campaign state');
    const again = await f.audience.materialize(c.row() as never);
    assert(again.recipients === 1 && f.s.db.rows('marketingCampaignRecipient').length === 1, 're-running the materialization creates no duplicate recipient (idempotent)');
    assert(r.messageKey.length > 20 && new Set(rows.map((x) => x.messageKey)).size === rows.length, 'every recipient has its own stable Message-ID key');
  }
  {
    // legacy opt-ins and the pending intents never create an audience
    const f = await campaignFixture();
    f.s.db.seed('userMarketingPreference', { id: 'p1', tenantId: 't1', userId: 'ana', emailOptIn: true, emailOptInAt: new Date(), emailUnsubscribeToken: 'a'.repeat(64) });
    f.s.db.seed('userMarketingPreference', { id: 'p2', tenantId: 't1', userId: 'bob', emailOptIn: true, emailOptInAt: new Date() });
    const p = await f.confirmation.preview(MKT, (await startedDraft(f)).id, { mode: 'NOW' } as never);
    assert(p.estimatedEligible === 0 && p.estimatedMatching === 2, 'LEGACY_UNVERIFIED: a legacy emailOptIn=true is NOT consent for the new engine (0 eligible)');
  }
  {
    // the audience is the FROZEN one, not the segment as it is now
    const f = await campaignFixture();
    await f.s.consent.grantConsent(grant(f.v.id));
    f.s.db.seed('marketingSegment', { id: 'seg1', tenantId: 't1', name: 'Registrados', activeNameKey: 'registrados', filters: { account: 'REGISTERED' }, createdByRole: 'MARKETING' });
    const c = await startedCampaign(f, { audience: { kind: 'SEGMENT', segmentId: 'seg1' } });
    await (f.s.db.prisma as any).marketingSegment.update({ where: { id: 'seg1' }, data: { filters: { city: 'Nowhere' } } });
    const res = await f.audience.materialize(c.row() as never);
    assert(res.recipients === 1 && c.row().segmentRef.id === 'seg1' && c.row().segmentRef.name === 'Registrados', 'a later edit of the segment does not change the audience of a confirmed campaign; the reference to the segment is kept');
    assert(f.s.db.rows('marketingSegment')[0].filters.city === 'Nowhere', 'and the campaign never modified the segment');
  }
  {
    // integrity: what was confirmed is what runs
    const { f, c } = await withRecipient();
    assert(verifyFrozenIntegrity(c.row() as never) === true, 'the frozen content and filters match their hashes');
    const tampered = { ...c.row(), frozenContent: { ...c.row().frozenContent, subject: 'Otro asunto' } };
    assert(verifyFrozenIntegrity(tampered as never) === false, 'a modified frozen content no longer matches its hash');
    assert((await code(f.audience.materialize(tampered as never)))?.code === 'INVALID_CONTENT', 'a campaign whose frozen content was altered is NOT executed');
    const noSecret = await campaignFixture({ env: { ...OPEN_ENV, MARKETING_UNSUBSCRIBE_SECRET: '' } });
    assert((await code(noSecret.audience.materialize(c.row() as never)))?.code === 'SENDING_BLOCKED', 'without the unsubscribe secret no recipient is materialised (no link could be built)');
  }

  // ============================================================ B. The check before EVERY attempt (D-MKT-47)
  const cases: Array<[string, (f: CampaignFixture) => Promise<void>, string]> = [
    ['an explicit revocation after the audience was prepared', (f) => f.s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' })).then(() => undefined), 'CONSENT_REVOKED'],
    ['an operational suppression (HARD_BOUNCE)', (f) => f.s.consent.suppress(base({ actorType: 'SYSTEM', reasonCode: 'HARD_BOUNCE' })).then(() => undefined), 'SUPPRESSED'],
    ['a legacy unsubscribe made after the grant (LEGACY_OPT_OUT_AFTER_GRANT)', async (f) => void f.s.db.seed('userMarketingPreference', { id: 'pp', tenantId: 't1', userId: 'ana', emailOptIn: false, emailOptOutAt: new Date(Date.now() + 1000) }), 'LEGACY_OPT_OUT_AFTER_GRANT'],
    ['a suspended account', (f) => (f.s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { status: 'SUSPENDED' } }).then(() => undefined), 'ACCOUNT_INACTIVE'],
    ['an account turned into staff (MARKETING)', (f) => (f.s.db.prisma as any).user.update({ where: { id: 'ana' }, data: { role: 'MARKETING' } }).then(() => undefined), 'ROLE_EXCLUDED'],
    ['a contact that is now under 18', (f) => (f.s.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { birthDate: new Date(Date.now() - 10 * 365 * 86_400_000) } }).then(() => undefined), 'UNDER_MIN_AGE'],
    ['a deleted contact', (f) => (f.s.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { deletedAt: new Date() } }).then(() => undefined), 'CONTACT_UNAVAILABLE'],
    ['an e-mail identity that lost its verification', (f) => (f.s.db.prisma as any).contactIdentity.update({ where: { id: 'i-ana' }, data: { verifiedAt: null, verifiedVia: null } }).then(() => undefined), 'IDENTITY_NOT_VERIFIED'],
  ];
  for (const [label, mutate, reason] of cases) {
    const { f, recipient } = await withRecipient();
    const before = await f.guard.check(recipient() as never);
    assert(before.ok === true && (before as any).email === 'ana@example.com' && (before as any).firstName === 'Ana', 'baseline: still eligible, e-mail resolved from the bound identity');
    await mutate(f);
    const after = await f.guard.check(recipient() as never);
    assert(after.ok === false && (after as any).skipReason === reason, `${label} → the attempt is skipped (${reason})`);
  }
  {
    // the address changes: the recipient is invalidated, never silently redirected to the new address
    const { f, recipient } = await withRecipient();
    await (f.s.db.prisma as any).contactIdentity.update({ where: { id: 'i-ana' }, data: { isPrimary: false, primaryKey: null, retiredAt: new Date(), emailUniqueKey: null } });
    f.s.db.seed('contactIdentity', { id: 'i-ana-new', tenantId: 't1', contactId: 'c-ana', type: 'EMAIL', valueNormalized: 'ana.nueva@example.com', emailUniqueKey: 'ana.nueva@example.com', isPrimary: true, primaryKey: 'EMAIL', verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' });
    const r = await f.guard.check(recipient() as never);
    assert(r.ok === false && (r as any).skipReason === 'IDENTITY_CHANGED', 'a changed address invalidates the recipient (IDENTITY_CHANGED); the new address is never substituted');
  }
  {
    const { f, recipient } = await withRecipient();
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: recipient().id }, data: { unsubscribedAt: new Date() } });
    const r = await f.guard.check(recipient() as never);
    assert(r.ok === false && (r as any).skipReason === 'UNSUBSCRIBED_LINK', 'a recipient that used the unsubscribe link is never sent to again');
    // the link was used through ANOTHER campaign of the same contact
    const f2 = await campaignFixture();
    await f2.s.consent.grantConsent(grant(f2.v.id));
    const c1 = await startedCampaign(f2);
    await f2.audience.materialize(c1.row() as never);
    const first = f2.s.db.rows('marketingCampaignRecipient')[0];
    await (f2.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: first.id }, data: { unsubscribedAt: new Date() } });
    f2.s.db.seed('marketingCampaignRecipient', { id: 'r2', tenantId: 't1', campaignId: first.campaignId, contactId: 'c-ana', identityId: 'i-ana', identityFingerprint: first.identityFingerprint, targetHint: 'a***@example.com', messageKey: 'mk2', unsubscribeTokenHash: 'e'.repeat(64) });
    const r2 = await f2.guard.check(f2.s.db.rows('marketingCampaignRecipient').find((x) => x.id === 'r2') as never);
    assert(r2.ok === false && (r2 as any).skipReason === 'UNSUBSCRIBED_LINK', 'an unsubscribe through one campaign blocks the contact in every other campaign');
  }

  // ============================================================ C. Unsubscribe links
  {
    const { f, recipient } = await withRecipient();
    const token = deriveUnsubscribeToken(SECRET, recipient().id);
    const preview = await f.prefs.previewUnsubscribeByToken(token);
    assert(preview.valid === true && preview.emailOptIn === true && preview.alreadyUnsubscribed === false, 'the existing public route previews a campaign link');
    const res = await f.prefs.unsubscribeByToken(token);
    assert(res.ok === true && res.emailOptIn === false && res.alreadyUnsubscribed === false, 'the existing public route registers the unsubscribe (no session needed)');
    const revoked = f.s.db.rows('commercialConsentEvent').filter((e) => e.contactId === 'c-ana' && e.action === 'REVOKED');
    assert(revoked.length === 1 && recipient().unsubscribedAt !== null, 'the REVOCATION is recorded in the ledger (single source) and the recipient is marked');
    const again = await f.prefs.unsubscribeByToken(token);
    assert(again.alreadyUnsubscribed === true && f.s.db.rows('commercialConsentEvent').filter((e) => e.action === 'REVOKED' && e.contactId === 'c-ana').length === 1, 'idempotent: repeating it changes nothing and adds no event');
    assert((await f.prefs.previewUnsubscribeByToken(token)).alreadyUnsubscribed === true, 'the link keeps working after the campaign finished (independent of the campaign state)');
    const eligible = await f.eligibility.evaluate('t1', 'c-ana', 'EMAIL');
    assert(eligible.eligible === false && eligible.reasons.includes('CONSENT_REVOKED'), 'after unsubscribing the contact is not eligible for any future campaign');
    assert((await code(f.prefs.unsubscribeByToken('f'.repeat(64))))?.getStatus?.() === 404 && (await code(f.prefs.previewUnsubscribeByToken('xyz')))?.getStatus?.() === 404, 'an unknown or malformed token is a uniform 404');
    assert(JSON.stringify(f.s.db.rows('userMarketingPreference')).includes('"emailOptIn":true') === false, 'the unsubscribe never writes an opt-in');
    // legacy token still works
    f.s.db.seed('userMarketingPreference', { id: 'lp', tenantId: 't1', userId: 'bob', emailOptIn: true, emailOptInAt: new Date(), emailUnsubscribeToken: 'b'.repeat(64) });
    const legacy = await f.prefs.unsubscribeByToken('b'.repeat(64));
    assert(legacy.ok === true && legacy.alreadyUnsubscribed === false && f.s.db.rows('userMarketingPreference').find((p) => p.id === 'lp')!.emailOptIn === false, 'the historical unsubscribe links (legacy tokens) keep working');
  }
  {
    // a link only affects ITS recipient
    const f = await campaignFixture();
    await f.s.consent.grantConsent(grant(f.v.id));
    await f.s.consent.grantConsent(grant(f.v.id, { contactId: 'c-bob', actorUserId: 'bob' }));
    const c = await startedCampaign(f);
    await f.audience.materialize(c.row() as never);
    const [ra, rb] = ['c-ana', 'c-bob'].map((id) => f.s.db.rows('marketingCampaignRecipient').find((r) => r.contactId === id)!);
    await f.prefs.unsubscribeByToken(deriveUnsubscribeToken(SECRET, ra.id));
    assert((await f.eligibility.evaluate('t1', 'c-bob', 'EMAIL')).eligible === true && f.s.db.rows('marketingCampaignRecipient').find((r) => r.id === rb.id)!.unsubscribedAt === null, 'unsubscribing one recipient does not affect another');
    assert(deriveUnsubscribeToken(SECRET, ra.id) !== deriveUnsubscribeToken(SECRET, rb.id), 'each recipient has its own token');
  }
  {
    // a recipient whose contact has no linked account: the mark alone stops every campaign
    const f = await campaignFixture();
    await f.s.consent.grantConsent(grant(f.v.id));
    const c = await startedCampaign(f);
    await f.audience.materialize(c.row() as never);
    await (f.s.db.prisma as any).contact.update({ where: { id: 'c-ana' }, data: { linkedUserId: null } });
    const r = f.s.db.rows('marketingCampaignRecipient')[0];
    const res = await f.prefs.unsubscribeByToken(deriveUnsubscribeToken(SECRET, r.id));
    assert(res.ok === true && f.s.db.rows('marketingCampaignRecipient')[0].unsubscribedAt !== null, 'without a linked account the recipient is still marked (the revocation is honoured)');
    assert((await f.guard.check(f.s.db.rows('marketingCampaignRecipient')[0] as never)).ok === false, 'and the send check blocks it');
  }

  // ============================================================ D. Public route: only INVALID tokens are limited; a valid one is never lost
  {
    const { f, recipient } = await withRecipient();
    const token = deriveUnsubscribeToken(SECRET, recipient().id);
    const req = { headers: { 'x-real-ip': '203.0.113.7' } } as never;
    const query = (t: string) => ({ token: t }) as never;
    const down = new PublicMarketingController(f.prefs, new RateLimiterService(null));
    const ok = await down.unsubscribePost(req, query(token));
    assert(ok.ok === true && f.s.db.rows('marketingCampaignRecipient')[0].unsubscribedAt !== null, 'limiter DOWN: a valid unsubscribe is processed and truly registered (not lost, not falsely reported)');
    const notFound = await code(down.unsubscribeGet(req, query('c'.repeat(64))));
    assert(notFound?.getStatus?.() === 404, 'limiter DOWN: an invalid token is a plain 404 (degraded guard)');
    const limited = new PublicMarketingController(f.prefs, new RateLimiterService(new MemoryRateLimitStore()));
    let last: any = null;
    for (let i = 0; i < 31; i++) last = await code(limited.unsubscribeGet(req, query(`${(i + 16).toString(16).padStart(2, '0')}`.repeat(32))));
    assert(last?.getStatus?.() === 429, 'repeated INVALID tokens from one (hashed) address are rate limited (anti-guessing)');
    const { f: g, recipient: gr } = await withRecipient();
    const lim2 = new PublicMarketingController(g.prefs, new RateLimiterService(new MemoryRateLimitStore()));
    for (let i = 0; i < 31; i++) await code(lim2.unsubscribeGet(req, query(`${(i + 16).toString(16).padStart(2, '0')}`.repeat(32))));
    const stillOk = await lim2.unsubscribePost(req, query(deriveUnsubscribeToken(SECRET, gr().id)));
    assert(stillOk.ok === true && gr().unsubscribedAt !== null, 'even from a limited address, a VALID unsubscribe is processed');
  }

  // ============================================================ E. Headers and Message-ID
  {
    const token = deriveUnsubscribeToken(SECRET, 'r1');
    const page = buildUnsubscribeUrl('https://app.yoteinvito.test/', token);
    const one = buildOneClickUrl('https://api.yoteinvito.test/', token);
    const h = listUnsubscribeHeaders(one);
    assert(page === `https://app.yoteinvito.test/baja-promos?token=${token}`, 'the visible link uses the existing unsubscribe page');
    assert(h['List-Unsubscribe'] === `<https://api.yoteinvito.test/public/marketing/unsubscribe?token=${token}>` && h['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click', 'List-Unsubscribe (https) and List-Unsubscribe-Post (one click) point at the idempotent public POST');
    assert(messageIdFor('mkabc', 'news@yoteinvito.test') === '<mkabc@yoteinvito.test>', 'a stable Message-ID per recipient (same value on every retry)');
  }

  // ============================================================ F. SMTP failure classification
  {
    const k = (e: object) => classifySmtpError(e);
    assert(k({ code: 'EAUTH' }) === 'AUTH' && k({ responseCode: 535 }) === 'AUTH', 'authentication errors are ours (AUTH)');
    assert(k({ responseCode: 550, command: 'RCPT TO', response: '550 5.1.1 The email account that you tried to reach does not exist' }) === 'RECIPIENT_REJECTED', 'a 550 5.1.1 at RCPT TO is a confirmed rejection of the recipient');
    assert(k({ responseCode: 554, command: 'RCPT TO', response: '554 5.7.1 Message rejected as spam' }) === 'CONFIG', 'a policy/reputation block (554 5.7.1) is OUR problem, never a bad recipient');
    assert(k({ responseCode: 550, command: 'RCPT TO', response: '550 Relay access denied' }) === 'CONFIG', 'a 550 that is not about the mailbox is not a recipient rejection');
    assert(k({ responseCode: 550, command: 'MAIL FROM', response: '550 sender not allowed' }) === 'CONFIG', 'a sender rejection is ours');
    assert(k({ responseCode: 452, response: '452 4.2.2 mailbox full' }) === 'TEMPORARY' && k({ responseCode: 421 }) === 'TEMPORARY', '4xx replies are temporary');
    assert(k({ responseCode: 451, response: '451 rate limit exceeded' }) === 'QUOTA' && k({ responseCode: 552, response: '552 daily quota exceeded' }) === 'QUOTA', 'quota/rate replies are provider-level');
    assert(k({ code: 'ECONNECTION' }) === 'CONNECTION' && k({ code: 'ETIMEDOUT', command: 'CONN' }) === 'CONNECTION', 'a failure to connect means nothing was handed over');
    assert(k({ code: 'ETIMEDOUT', command: 'DATA' }) === 'TIMEOUT' && k({ code: 'ECONNRESET' }) === 'TIMEOUT', 'a timeout after connecting is UNCERTAIN (the provider may have accepted it)');
    assert(k(new Error('boom')) === 'UNKNOWN' && k(null as never) === 'UNKNOWN', 'anything else is UNKNOWN (uncertain)');
  }

  // ============================================================ G. Legacy engine isolation (D-MKT-41)
  {
    assert(isLegacyCampaignEngineEnabled({}) === false, 'the legacy engine is CLOSED by default');
    assert(isLegacyCampaignEngineEnabled({ LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true' }) === true, 'it opens only with an explicit switch');
    assert(isLegacyCampaignEngineEnabled({ LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true', MARKETING_EMAIL_SENDING_ENABLED: 'true' }) === false, 'it can NEVER be open together with the new engine');
    assert(isLegacyCampaignEngineEnabled({ MARKETING_EMAIL_SENDING_ENABLED: 'true' }) === false, 'the new engine alone does not open it');
    const saved = { l: process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED, m: process.env.MARKETING_EMAIL_SENDING_ENABLED };
    delete process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED;
    delete process.env.MARKETING_EMAIL_SENDING_ENABLED;
    try {
      const svc = Object.create(AdminCampaignsService.prototype) as AdminCampaignsService;
      const e = await code(svc.send('t1', { id: 'admin', role: 'ADMIN' }, 'any'));
      assert(e?.getStatus?.() === 503 && e.getResponse().code === 'LEGACY_ENGINE_DISABLED', 'the legacy send endpoint is blocked (before touching anything)');
      // a job left in Redis from before the switch
      const updates: any[] = [];
      const fakeQueue = Object.create(CampaignEmailQueueService.prototype) as any;
      fakeQueue.logger = { warn: () => undefined, error: () => undefined };
      fakeQueue.email = { send: async () => { throw new Error('the legacy engine must not send'); } };
      fakeQueue.prisma = {
        adminCampaignDelivery: {
          findUnique: async () => ({ id: 'd1', status: 'QUEUED', userId: 'u1', tenantId: 't1', campaignId: 'c1', channel: 'EMAIL', campaign: {} }),
          update: async (a: any) => void updates.push(a),
          count: async () => 0,
        },
        adminCampaign: { findUnique: async () => ({ cancelRequestedAt: null, status: 'SENDING' }), update: async () => ({}) },
      };
      await fakeQueue.processDelivery('d1');
      assert(updates.length === 1 && updates[0].data.status === 'SKIPPED' && updates[0].data.skipReason === 'LEGACY_ENGINE_DISABLED', 'a leftover legacy job is SKIPPED with a reason and nothing is sent');
      await fakeQueue.enqueueCampaign('t1', 'c1');
      assert(updates.length === 1, 'the legacy enqueue does nothing while closed');
    } finally {
      if (saved.l === undefined) delete process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED;
      else process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED = saved.l;
      if (saved.m === undefined) delete process.env.MARKETING_EMAIL_SENDING_ENABLED;
      else process.env.MARKETING_EMAIL_SENDING_ENABLED = saved.m;
    }
  }

  // ============================================================ H. Static: the new engine never reads legacy consent
  {
    const dir = join(__dirname, '..', 'src', 'modules', 'marketing-campaigns');
    for (const file of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
      const src = readFileSync(join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
      assert(!/userMarketingPreference/i.test(src) && !/emailOptIn/.test(src), `${file}: does not read UserMarketingPreference / emailOptIn (the ledger is the only source)`);
    }
    const unsub = readFileSync(join(__dirname, '..', 'src', 'modules', 'marketing-preferences', 'recipient-unsubscribe.service.ts'), 'utf8');
    assert(!/data:\s*\{[^}]*emailOptIn:\s*true/.test(unsub), 'the unsubscribe bridge never writes an opt-in (it only turns the flag OFF)');
  }

  console.log('\nALL MARKETING CAMPAIGN AUDIENCE TESTS PASSED (in-memory Prisma, limiter and stubs; PostgreSQL, Redis and SMTP NOT executed)');
}

/** Draft ready to preview (valid content, sender, ad-hoc audience of registered accounts). */
async function startedDraft(f: CampaignFixture) {
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never).catch(() => null);
  const [sender] = await f.senders.list(MKT);
  return f.campaigns.create(MKT, { name: 'Promo', subject: 'Novedades', blocks: BLOCKS, senderId: sender.id, audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } } } as never);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
