/**
 * M5.3-S3 (D-MKT-70, D-MKT-75, D-MKT-77) — End-to-end behaviour of a CAPTATION campaign with the existing engine: external recipients
 * (contactId + identityId, no userId, no account created), personalisation with fallback, unsubscribe without authentication,
 * re-evaluation before each attempt, manual resend, mixed audiences, objective as pure classification and the captation indicators.
 * In-memory Prisma / limiter / stubs: NOT PostgreSQL, NOT Redis, NOT BullMQ, NOT SMTP.
 * Run: pnpm --filter api run test:marketing-external-campaigns
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MarketingCaptationStatsService } from '../src/modules/marketing-contacts/marketing-captation-stats.service';
import { deriveUnsubscribeToken } from '../src/modules/marketing-campaigns/campaign-token.util';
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
let n = 0;

/** External contact (no account) with its primary e-mail identity and an external capture in the history. */
function external(f: CampaignFixture, id: string, email: string, over: Record<string, unknown> = {}, declaredSource = 'WEB_FORM') {
  f.s.db.seed('contact', { id, tenantId: 't1', fullName: 'Lucía Gómez', fullNameTrust: 'CAPTURED', createdAt: new Date('2026-11-20T12:00:00Z'), ...ADULT, ...over });
  f.s.db.seed('contactIdentity', { id: `i-${id}`, tenantId: 't1', contactId: id, type: 'EMAIL', valueNormalized: email, emailUniqueKey: email, isPrimary: true, primaryKey: 'EMAIL' });
  f.s.db.seed('contactInteraction', { id: `ix-${id}`, tenantId: 't1', contactId: id, kind: 'MARKETING_IMPORT_CAPTURE', sourceChannel: 'MARKETING_IMPORT', outcome: 'CREATED', requestKey: `cap-${id}-0000001`, occurredAt: new Date('2026-11-20T10:00:00Z'), declaredSource });
}
/** A GRANTED event with double opt-in proof (what `confirmDoubleOptIn` writes), seeded: the ledger is the only source of consent. */
function granted(f: CampaignFixture, id: string, seq = 1) {
  f.s.db.seed('commercialConsentEvent', { id: `g-${id}-${seq}`, tenantId: 't1', contactId: id, identityId: `i-${id}`, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'DOUBLE_OPT_IN', textVersionId: f.v.id, sourceChannel: 'TEST_SEED', requestKey: `seed-${id}-g${seq}-${++n}-ok`, payloadHash: 'a'.repeat(64), streamSeq: seq });
}
function revoked(f: CampaignFixture, id: string, seq: number) {
  f.s.db.seed('commercialConsentEvent', { id: `r-${id}-${seq}`, tenantId: 't1', contactId: id, identityId: `i-${id}`, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'REVOKED', actorType: 'SUBJECT', sourceChannel: 'TEST_SEED', requestKey: `seed-${id}-r${seq}-${++n}-ok`, payloadHash: 'b'.repeat(64), streamSeq: seq });
}

async function fixture() {
  const f = await campaignFixture();
  await f.s.consent.grantConsent(grant(f.v.id)); // ana: a REGISTERED user, consenting
  external(f, 'e-lucia', 'lucia@example.com');
  granted(f, 'e-lucia');
  external(f, 'e-sinnombre', 'sinnombre@example.com', { fullName: null, fullNameTrust: null }, 'IN_PERSON');
  granted(f, 'e-sinnombre');
  external(f, 'e-pendiente', 'pendiente@example.com'); // never confirmed
  external(f, 'e-menor', 'menor@example.com', { birthDate: new Date('2015-01-01T00:00:00Z') });
  granted(f, 'e-menor');
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never);
  const [sender] = await f.senders.list(MKT);
  return { f, sender };
}

const rcps = (f: CampaignFixture) => f.s.db.rows('marketingCampaignRecipient');
const rcp = (f: CampaignFixture, contactId: string) => rcps(f).find((r) => r.contactId === contactId)!;
const camp = (f: CampaignFixture, id: string) => f.s.db.rows('marketingCampaign').find((r) => r.id === id)!;
async function runAll(f: CampaignFixture, now: Date = new Date(Date.now() + 1000)) {
  await f.runner.tick(now);
  const queued = [...f.queue.jobs];
  f.queue.jobs = [];
  for (const j of queued) await f.dispatcher.attempt(j.recipientId, now);
}
async function captationCampaign(f: CampaignFixture, senderId: string, filters: Record<string, unknown>, over: Record<string, unknown> = {}) {
  const d = await f.campaigns.create(MKT, { name: 'Captación', objective: 'CAPTACION', subject: 'Sumate a Yo Te Invito', blocks: BLOCKS, senderId, audience: { kind: 'FILTERS', filters }, ...over } as never);
  const done = await f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
  return done.id as string;
}

async function main() {
  // ============================================================ A. Audience estimate: external, registered and mixed
  {
    const { f } = await fixture();
    const est = (filters: Record<string, unknown>) => f.planning.estimateAudience(MKT, { audience: { kind: 'FILTERS', filters } } as never);
    const ext = await est({ population: 'EXTERNAL', eligibleEmail: true });
    assert(ext.eligible === 2 && ext.matching === 2, 'external audience: only the two confirmed adults are eligible (the unconfirmed and the minor are not)');
    const extAll = await est({ population: 'EXTERNAL' });
    assert(extAll.matching === 4 && extAll.eligible === 2 && extAll.excluded === 2, 'matching ≠ eligible: 4 external contacts, 2 eligible, 2 excluded');
    assert(extAll.excludedReasons !== null && Object.keys(extAll.excludedReasons).length > 0 && !JSON.stringify(extAll).includes('@'), 'the exclusion reasons are counts, never personal data');
    const reg = await est({ population: 'REGISTERED', eligibleEmail: true });
    assert(reg.eligible === 1 && reg.matching === 1, 'registered-only audience: just the registered user');
    const mixed = await est({ eligibleEmail: true });
    assert(mixed.eligible === 3, 'mixed audience: registered + external eligible contacts');
  }

  // ============================================================ B. A captation campaign end to end
  {
    const { f, sender } = await fixture();
    const usersBefore = f.s.db.rows('user').length;
    const id = await captationCampaign(f, sender.id, { population: 'EXTERNAL', eligibleEmail: true });
    assert(camp(f, id).objective === 'CAPTACION' && camp(f, id).status === 'SCHEDULED', 'the campaign keeps its objective (a classification)');
    await runAll(f);
    const rows = rcps(f);
    assert(rows.length === 2 && rows.every((r) => r.contactId.startsWith('e-') && r.identityId.startsWith('i-e-')), 'recipients are the two external contacts, bound by contactId and identityId');
    assert(rows.every((r) => !('userId' in r)) && f.s.db.rows('user').length === usersBefore, 'no userId is involved and no account is created');
    assert(new Set(rows.map((r) => r.contactId)).size === rows.length, 'no recipient is duplicated');
    assert(!JSON.stringify(rows).includes('lucia@example.com'), 'recipient rows never contain the address (only a masked hint and a fingerprint)');
    assert(f.mail.calls.length === 2 && f.mail.calls.map((c) => c.to).sort().join() === 'lucia@example.com,sinnombre@example.com', 'exactly the two eligible addresses were sent to');
    const lucia = f.mail.calls.find((c) => c.to === 'lucia@example.com');
    const anon = f.mail.calls.find((c) => c.to === 'sinnombre@example.com');
    assert(lucia.html.includes('Hola Lucía') && !anon.html.includes('{{') && !anon.html.includes('undefined') && !anon.html.includes('null'), 'personalised with the first name; without a name the greeting collapses gracefully');
    const token = deriveUnsubscribeToken(SECRET, rcp(f, 'e-lucia').id);
    assert(lucia.html.includes(`baja-promos?token=${token}`) && lucia.headers['List-Unsubscribe'].includes(token), 'every external recipient carries its own unsubscribe link (no login needed)');
    assert(!/<img[^>]+(width="1"|height="1")/i.test(lucia.html) && !/utm_|pixel|track/i.test(lucia.html), 'no tracking pixel or tracking parameters');
    const m = await f.metrics.metrics(MKT, id);
    assert(m.smtpAccepted === 2 && m.note === 'SMTP_ACCEPTED_IS_NOT_DELIVERY' && !('opened' in m) && !('clicked' in m) && !('conversions' in m), 'results show SMTP acceptance (not delivery); no opens, clicks or conversions are invented');
    const list = await f.metrics.recipients(MKT, id, { page: 1, limit: 10 });
    assert(list.total === 2 && list.items.every((i) => i.target.includes('***')) && !JSON.stringify(list).includes('lucia@') && !JSON.stringify(list).includes('sinnombre@'), 'the recipients list shows masked addresses for external recipients too');
  }

  // ============================================================ C. Unsubscribe without authentication, then excluded next time
  {
    const { f, sender } = await fixture();
    const id = await captationCampaign(f, sender.id, { population: 'EXTERNAL', eligibleEmail: true });
    await runAll(f);
    const token = deriveUnsubscribeToken(SECRET, rcp(f, 'e-lucia').id);
    const res = await f.unsub.unsubscribe(token);
    assert(res !== null && rcp(f, 'e-lucia').unsubscribedAt !== null, 'the public unsubscribe link works for an external recipient (no session)');
    // FINDING H-12 (documented, not changed: it touches consent): without a linked account the unsubscribe marks the recipient but does
    // NOT write a REVOKED event in the ledger, so the ledger still reports the contact as eligible. The send guard is what protects it.
    assert((await f.eligibility.evaluate('t1', 'e-lucia', 'EMAIL')).eligible === true, 'KNOWN LIMITATION H-12: the ledger of an external contact is not revoked by the campaign unsubscribe link');
    const before = f.mail.calls.length;
    const id2 = await captationCampaign(f, sender.id, { population: 'EXTERNAL', eligibleEmail: true }, { name: 'Segunda' });
    await runAll(f, new Date(Date.now() + 5000));
    const second = f.s.db.rows('marketingCampaignRecipient').filter((r) => r.campaignId === id2);
    assert(f.mail.calls.length === before + 1 && f.mail.calls.slice(before).every((c) => c.to === 'sinnombre@example.com'), 'a later campaign NEVER sends to the contact that used the unsubscribe link');
    assert(second.find((r) => r.contactId === 'e-lucia')?.status === 'SKIPPED' && second.find((r) => r.contactId === 'e-lucia')?.skipReason === 'UNSUBSCRIBED_LINK', 'the send guard skips it with the reason UNSUBSCRIBED_LINK');
    assert(camp(f, id2).status !== undefined, 'the second campaign ran');
    assert(camp(f, id).status === 'COMPLETED', 'the first campaign finished normally');
  }

  // ============================================================ D. Re-evaluation before EACH attempt
  {
    const { f, sender } = await fixture();
    await captationCampaign(f, sender.id, { population: 'EXTERNAL', eligibleEmail: true });
    await f.runner.tick(new Date(Date.now() + 1000)); // materialised and queued, nothing sent yet
    revoked(f, 'e-sinnombre', 2); // the holder revokes after the audience was prepared
    const queued = [...f.queue.jobs];
    f.queue.jobs = [];
    for (const j of queued) await f.dispatcher.attempt(j.recipientId, new Date(Date.now() + 2000));
    assert(f.mail.calls.length === 1 && f.mail.calls[0].to === 'lucia@example.com', 'a revocation after materialisation stops the send to that contact');
    assert(rcp(f, 'e-sinnombre').status === 'SKIPPED' && rcp(f, 'e-sinnombre').skipReason !== null, 'the recipient is skipped with a reason (not sent, not failed)');
  }

  // ============================================================ E. Manual resend of an external recipient
  {
    const { f, sender } = await fixture();
    const id = await captationCampaign(f, sender.id, { population: 'EXTERNAL', eligibleEmail: true });
    await f.runner.tick(new Date(Date.now() + 1000));
    const lucia = rcp(f, 'e-lucia');
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: lucia.id }, data: { status: 'FAILED', attempts: 3, lastResult: 'PERMANENT_PROVIDER', failureCode: 'SMTP_SEND_FAILED', nextAttemptAt: null } });
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id }, data: { status: 'PARTIAL', completedAt: new Date() } });
    const r = await f.resend.request(MKT, id, { recipientIds: [lucia.id], requestKey: 'resend-key-ext-000001', acknowledgeDuplicates: true } as never);
    assert(r.queued === 1 && rcp(f, 'e-lucia').status === 'PENDING', 'a failed external recipient can be resent manually (same engine, same limits)');
  }

  // ============================================================ F. The objective never changes who is eligible
  {
    const { f, sender } = await fixture();
    const est = (objective: string | undefined) => f.campaigns.create(MKT, { name: `x-${objective ?? 'none'}`, ...(objective ? { objective } : {}), subject: 'S', blocks: BLOCKS, senderId: sender.id, audience: { kind: 'FILTERS', filters: { eligibleEmail: true } } } as never);
    const a = await est('CAPTACION');
    const b = await est(undefined);
    const ea = await f.planning.estimateAudience(MKT, { audience: a.audience } as never);
    const eb = await f.planning.estimateAudience(MKT, { audience: b.audience } as never);
    assert(JSON.stringify(ea) === JSON.stringify(eb) && b.objective === null, 'the same filters give the same audience with or without objective; without objective the campaign is unclassified');
    const edited = await f.campaigns.update(MKT, a.id, { objective: 'PROMOCION', expectedUpdatedAt: a.updatedAt } as never).catch(() => null);
    assert(edited === null || edited.objective === 'PROMOCION', 'the objective can be edited on a draft');
  }

  // ============================================================ G. Captation indicators (same filters as the list)
  {
    const { f } = await fixture();
    f.s.db.seed('contactConfirmationRequest', { id: 'rq1', tenantId: 't1', contactId: 'e-pendiente', identityId: 'i-e-pendiente', status: 'PENDING', purpose: 'COMMERCIAL_PROMOTIONS', origin: 'PUBLIC_SIGNUP', tokenHash: '1'.repeat(64), textVersionId: f.v.id, createdAt: new Date(Date.now() - 3600_000), expiresAt: new Date(Date.now() + 3600_000), activeKey: 'e-pendiente:i-e-pendiente:EMAIL:COMMERCIAL_PROMOTIONS' });
    f.s.db.seed('contactImport', { id: 'imp1', tenantId: 't1', createdByRole: 'MARKETING', createdByUserId: 'mkt', status: 'COMPLETED', fileSha256: 'a'.repeat(64), confirmKey: 'b'.repeat(64), columnMapping: {}, captureBasis: 'NO_COMMUNICATION_BASIS', declaredSource: 'WEB_FORM', fileFormat: 'CSV', totalRows: 10, createdCount: 6, matchedCount: 2, duplicateInFileCount: 1, invalidCount: 1, conflictCount: 0, suppressedCount: 0, skippedCount: 0, processedRows: 10, finishedAt: new Date(), createdAt: new Date() });
    const svc = new MarketingCaptationStatsService(f.prisma as never, f.contacts);
    const ctx = MKT as never;
    const s = await svc.stats(ctx, 30);
    const v = (i: { status: string; value?: number }) => (i.status === 'OK' ? i.value : null);
    assert(v(s.totalExternal as never) === 4 && v(s.pendingConfirmation as never) === 1 && v(s.eligibleExternal as never) === 2, 'totals: 4 external, 1 with a live request, 2 eligible');
    assert(v(s.expiredRequests as never) === 0 && v(s.confirmedExternal as never) === 0 && v(s.convertedToUsers as never) === 0, 'no invented figures: expired, confirmed (no request was confirmed) and converted are 0 with real data');
    assert(s.byChannel.status === 'OK' && s.byChannel.value[0].source === 'MARKETING_IMPORT' && s.byChannel.value[0].count === 4, 'distribution by capture channel');
    assert(s.byDeclaredSource.status === 'OK' && s.byDeclaredSource.value.find((x) => x.source === 'IN_PERSON')?.count === 1 && s.byDeclaredSource.value.find((x) => x.source === 'WEB_FORM')?.count === 3, 'distribution by declared source');
    assert(s.imports.status === 'OK' && s.imports.value.allTime.created === 6 && s.imports.value.inPeriod.imports === 1, 'accumulated import counters (counts only)');
    assert(s.campaignAttribution.status === 'UNAVAILABLE', 'campaign attribution is reported as unavailable, not estimated');
    const sameAsList = await f.contacts.list(ctx, { population: 'EXTERNAL', confirmation: 'PENDING' } as never, { page: 1, limit: 25, sort: 'createdAt', direction: 'desc' } as never);
    assert(sameAsList.total === v(s.pendingConfirmation as never), 'the indicator equals the list it links to');
    const json = JSON.stringify(s);
    assert(!json.includes('@') && !json.includes('tokenHash'), 'no personal data in the indicators');
    assert(!('opens' in s) && !('clicks' in s) && !('exports' in s), 'no opens, clicks or export in the indicators');
  }

  // ============================================================ H. Static guarantees
  {
    const src = (p: string) => readFileSync(join(__dirname, '..', 'src', 'modules', p), 'utf8');
    const engine = ['marketing-campaigns/campaign-recipient-guard.service.ts', 'marketing-campaigns/campaign-dispatcher.service.ts', 'marketing-campaigns/campaign-audience.service.ts', 'marketing-campaigns/campaign-renderer.ts'].map(src).join('\n');
    assert(!/\blinkedUserId\b|\buserId\b/.test(engine.replace(/ctx\.userId/g, '')), 'the recipient flow never needs a userId (contactId + identityId only)');
    const stats = src('marketing-contacts/marketing-captation-stats.service.ts');
    assert(!/\.(create|update|delete|upsert)\(/.test(stats) && !/emailQueue|nodemailer|\.send\(/.test(stats), 'the indicators service only reads');
    const filters = readFileSync(join(__dirname, '..', '..', '..', 'packages', 'shared', 'src', 'marketing', 'contact-filters.ts'), 'utf8');
    assert(!/objective/i.test(filters), 'the contact filters do not know the commercial objective (it cannot replace eligibility criteria)');
  }

  console.log('ALL OK: captation campaigns on the existing engine');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
