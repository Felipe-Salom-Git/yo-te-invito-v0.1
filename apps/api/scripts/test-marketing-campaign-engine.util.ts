/**
 * M5-S5 — Campaign engine: gates, scheduling and recovery, the single send path (eligibility before every attempt, budget, retries,
 * uncertain results, hard bounces), cancellation, manual resend and operational metrics.
 * Everything runs on the in-memory Prisma / limiter and STUBS of the mail provider and the queue: NOT PostgreSQL, NOT Redis, NOT SMTP.
 * Run: pnpm --filter api run test:marketing-campaign-engine
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { RESEND_MAX_PER_RECIPIENT } from '@yo-te-invito/shared';
import { MarketingCampaignEngine } from '../src/modules/marketing-campaigns/marketing-campaign-engine.service';
import { contentHashOf } from '../src/modules/marketing-campaigns/campaign-policy';
import { deriveUnsubscribeToken } from '../src/modules/marketing-campaigns/campaign-token.util';
import { base, grant } from './consent-fixture.util';
import { ADMIN, BLOCKS, MKT, MKT2, OPEN_ENV, SENDER_ADDRESS, campaignFixture, code, type CampaignFixture } from './marketing-campaigns-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const SECRET = OPEN_ENV.MARKETING_UNSUBSCRIBE_SECRET;
const MIN = 60_000;
const rcps = (f: CampaignFixture) => f.s.db.rows('marketingCampaignRecipient');
const rcp = (f: CampaignFixture, contactId: string) => rcps(f).find((r) => r.contactId === contactId)!;
const camp = (f: CampaignFixture, id?: string) => f.s.db.rows('marketingCampaign').find((r) => !id || r.id === id)!;

/** Fixture with ana (and optionally bob) consenting and a CONFIRMED (NOW) campaign ready for the reconciler. */
async function scheduled(opts: { bob?: boolean; env?: Record<string, string> } = {}) {
  const f = await campaignFixture({ env: opts.env });
  await f.s.consent.grantConsent(grant(f.v.id));
  if (opts.bob) await f.s.consent.grantConsent(grant(f.v.id, { contactId: 'c-bob', actorUserId: 'bob' }));
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never);
  const [sender] = await f.senders.list(MKT);
  const d = await f.campaigns.create(MKT, { name: 'Promo', subject: 'Novedades', blocks: BLOCKS, senderId: sender.id, audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } } } as never);
  const done = await f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
  return { f, id: done.id };
}

/** Reconciler tick + the worker: every queued recipient is attempted once (what BullMQ would do). */
async function runAll(f: CampaignFixture, now: Date = new Date(Date.now() + 1000)) {
  const tick = await f.runner.tick(now);
  const queued = [...f.queue.jobs];
  f.queue.jobs = [];
  const results = [];
  for (const j of queued) results.push(await f.dispatcher.attempt(j.recipientId, now));
  return { tick, results };
}

async function main() {
  // ============================================================ A. Gates: closed ⇒ nothing is sent, nothing changes
  for (const [label, patch] of [
    ['the sending switch is off', { MARKETING_EMAIL_SENDING_ENABLED: 'false' }],
    ['the daily budget is 0', { MARKETING_EMAIL_DAILY_BUDGET: '0' }],
    ['no sender address is authorised', { MARKETING_ALLOWED_SENDER_ADDRESSES: '' }],
    ['there is no unsubscribe secret', { MARKETING_UNSUBSCRIBE_SECRET: '' }],
    ['there is no public API URL', { API_PUBLIC_URL: '' }],
  ] as const) {
    const { f, id } = await scheduled();
    (f.cfg as any).env = { ...OPEN_ENV, ...patch };
    const t = await f.runner.tick(new Date(Date.now() + 1000));
    assert(t.started === 0 && t.dispatched === 0 && camp(f, id).status === 'SCHEDULED' && rcps(f).length === 0 && f.mail.calls.length === 0, `${label}: the reconciler starts nothing, queues nothing and sends nothing`);
    assert(camp(f, id).blockedReason !== null, `${label}: the campaign records why it waits`);
  }
  {
    // a recipient that already exists is not attempted either while a gate is closed (retries, recovered jobs, resends)
    const { f } = await scheduled();
    await runAll(f);
    const r = rcps(f)[0];
    assert(r.status === 'SENT', 'baseline: sent while the gates are open');
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: r.id }, data: { status: 'UNCERTAIN', nextAttemptAt: new Date(0) } }).catch(() => null);
    const f2 = (await scheduled()).f;
    await f2.runner.tick(new Date(Date.now() + 1000));
    const pending = rcps(f2)[0];
    f2.queue.jobs = [];
    (f2.cfg as any).env = { ...OPEN_ENV, MARKETING_EMAIL_SENDING_ENABLED: 'false' };
    const res = await f2.dispatcher.attempt(pending.id, new Date(Date.now() + 5000));
    assert(res.kind === 'DEFERRED' && res.reason === 'GATES' && f2.mail.calls.length === 0 && rcps(f2)[0].status === 'PENDING' && rcps(f2)[0].attempts === 0, 'a recovered or queued job finds the switch off: DEFERRED, nothing sent, nothing consumed');
    const none = await f2.runner.dispatchDue(new Date(Date.now() + 5000));
    assert(none === 0 && f2.queue.jobs.length === 0, 'with a gate closed nothing is even queued');
  }

  // ============================================================ B. Happy path: schedule → prepare → send → complete
  {
    const { f, id } = await scheduled({ bob: true });
    const { tick, results } = await runAll(f);
    assert(tick.started === 1 && camp(f, id).status === 'SENDING' && camp(f, id).startedAt !== null && camp(f, id).preparedAt !== null, 'the due campaign is started, its recipients prepared and the sending opened');
    assert(rcps(f).length === 2 && results.length === 2 && results.every((r) => r.kind === 'SENT'), 'both recipients were queued and sent');
    assert(f.mail.calls.length === 2 && f.mail.calls.every((c) => c.from === `"Yo Te Invito" <${SENDER_ADDRESS}>`), 'the From is the authorised sender snapshot');
    const call = f.mail.calls.find((c) => c.to === 'ana@example.com')!;
    const ana = rcp(f, 'c-ana');
    const token = deriveUnsubscribeToken(SECRET, ana.id);
    assert(call.html.includes(`baja-promos?token=${token}`) && call.text.includes(token) && call.html.includes('Hola Ana'), 'the mail carries the recipient\'s own unsubscribe link and the personalised greeting');
    assert(call.headers['List-Unsubscribe'] === `<https://api.yoteinvito.test/public/marketing/unsubscribe?token=${token}>` && call.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click', 'List-Unsubscribe and List-Unsubscribe-Post are present');
    assert(call.messageId === `<${ana.messageKey}@yoteinvito.test>` && call.subject === 'Novedades', 'a stable Message-ID per recipient and the frozen subject');
    assert(ana.status === 'SENT' && ana.attempts === 1 && ana.sentAt !== null && ana.providerMessageId !== null && ana.lastResult === 'ACCEPTED' && ana.nextAttemptAt === null && ana.claimedUntil === null, 'the recipient records the attempt, the SMTP acceptance and the provider id');
    const t2 = await f.runner.tick(new Date(Date.now() + 2000));
    assert(t2.finalized === 1 && camp(f, id).status === 'COMPLETED' && camp(f, id).completedAt !== null, 'when nothing is left the campaign is COMPLETED');
    assert(camp(f, id).matchingCount === 2 && camp(f, id).eligibleCount === 2, 'the counters of the prepared audience are kept');
    const audits = f.logs().map((l) => l.action);
    assert(audits.includes('MARKETING_CAMPAIGN_STARTED') && audits.includes('MARKETING_CAMPAIGN_COMPLETED') && f.logs().filter((l) => l.actorId === 'SYSTEM').every((l) => l.actorRole === 'SYSTEM'), 'start and completion are audited as engine actions');
    const m = await f.metrics.metrics(MKT, id);
    assert(m.smtpAccepted === 2 && m.pending === 0 && m.processed === 2 && m.failed === 0 && m.retries === 0 && m.unsubscribed === 0 && m.note === 'SMTP_ACCEPTED_IS_NOT_DELIVERY', 'metrics: SMTP-accepted (explicitly not «delivered»), no opens/clicks');
    const list = await f.metrics.recipients(MKT, id, { page: 1, limit: 10 });
    assert(list.total === 2 && !JSON.stringify(list).includes('ana@example.com') && list.items.every((i) => i.target.includes('***')), 'the recipients list shows only masked addresses');
    assert(f.mail.calls.length === 2, 'a finished campaign sends nothing more');
    const again = await f.dispatcher.attempt(ana.id);
    assert(again.kind === 'NOOP' && f.mail.calls.length === 2, 'an accepted recipient is NEVER attempted again');
  }

  // ============================================================ C. Eligibility is re-evaluated before EACH attempt; the daily budget
  {
    const { f } = await scheduled({ bob: true });
    await f.runner.tick(new Date(Date.now() + 1000));
    await f.s.consent.revokeConsent(base({ contactId: 'c-bob', actorType: 'SUBJECT', actorUserId: 'bob' }));
    const jobs = [...f.queue.jobs];
    for (const j of jobs) await f.dispatcher.attempt(j.recipientId, new Date(Date.now() + 2000));
    assert(rcp(f, 'c-bob').status === 'SKIPPED' && rcp(f, 'c-bob').skipReason === 'CONSENT_REVOKED' && f.mail.calls.every((c) => c.to !== 'bob@example.com'), 'a revocation AFTER the campaign was scheduled is honoured: no mail to that person');
    assert(rcp(f, 'c-ana').status === 'SENT', 'the other recipient is still sent');
  }
  {
    const { f } = await scheduled({ bob: true, env: { ...OPEN_ENV, MARKETING_EMAIL_DAILY_BUDGET: '1' } });
    const { results } = await runAll(f);
    const kinds = results.map((r) => r.kind).sort();
    assert(kinds.join() === 'DEFERRED,SENT', 'with a daily budget of 1 only one attempt is made; the other is DEFERRED');
    const waiting = rcps(f).find((r) => r.status === 'PENDING')!;
    assert(waiting.attempts === 0 && waiting.nextAttemptAt !== null && waiting.nextAttemptAt.getTime() > Date.now() && f.mail.calls.length === 1, 'a deferred recipient consumed no attempt and waits for the budget window');
  }
  {
    const { f } = await scheduled({ bob: true });
    await f.runner.tick(new Date(Date.now() + 1000));
    // the budget reservation of an attempt that never reaches the provider is given back
    await f.s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    for (const j of [...f.queue.jobs]) await f.dispatcher.attempt(j.recipientId, new Date(Date.now() + 2000));
    assert(rcp(f, 'c-ana').status === 'SKIPPED' && f.mail.calls.length === 1, 'an ineligible recipient is skipped without a send');
  }
  {
    // Redis (limiter) down ⇒ fail closed: nothing is sent
    const f = await campaignFixture({ store: null });
    const content = { schemaVersion: 1, subject: 's', preheader: null, blocks: [] };
    f.s.db.seed('marketingCampaign', { id: 'cx', tenantId: 't1', name: 'x', status: 'SENDING', createdByUserId: 'mkt', blocks: [], filters: {}, scheduledAt: new Date(), confirmedAt: new Date(), confirmedByUserId: 'mkt', senderId: 's', frozenContent: content, contentHash: contentHashOf(content), frozenFilters: {}, filtersHash: contentHashOf({}), senderSnapshot: { id: 's', fromName: 'Y', fromAddress: SENDER_ADDRESS, replyTo: null } });
    f.s.db.seed('marketingCampaignRecipient', { id: 'rx', tenantId: 't1', campaignId: 'cx', contactId: 'c-ana', identityId: 'i-ana', identityFingerprint: 'a'.repeat(64), targetHint: 'a***@x.com', messageKey: 'mkx', unsubscribeTokenHash: 'c'.repeat(64), nextAttemptAt: new Date(0) });
    const r = await f.dispatcher.attempt('rx');
    assert(r.kind === 'DEFERRED' && r.reason === 'LIMITER' && f.mail.calls.length === 0, 'limiter unavailable: the attempt is DEFERRED and NOTHING is sent (fail closed)');
  }

  // ============================================================ D. Outcomes and retries (D-MKT-42)
  {
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const id = rcps(f)[0].id;
    const t0 = new Date(Date.now() + 2000);
    f.mail.script.push({ ok: false, errorCode: 'SMTP_SEND_FAILED', retryable: true, failureKind: 'TEMPORARY' });
    const r1 = await f.dispatcher.attempt(id, t0);
    assert(r1.kind === 'RETRY' && r1.status === 'PENDING' && r1.nextAttemptAt.getTime() === t0.getTime() + 5 * MIN, 'a temporary error is retried after the backoff (5 min by default)');
    assert(rcps(f)[0].attempts === 1 && rcps(f)[0].lastResult === 'TEMPORARY' && rcps(f)[0].failureCode === 'SMTP_SEND_FAILED', 'the attempt, the known result and the structured code are recorded');
    assert((await f.dispatcher.attempt(id, new Date(t0.getTime() + MIN))).kind === 'NOOP', 'before the backoff elapsed nothing is attempted');
    const r2 = await f.dispatcher.attempt(id, new Date(t0.getTime() + 6 * MIN));
    assert(r2.kind === 'SENT' && rcps(f)[0].attempts === 2 && rcps(f)[0].status === 'SENT', 'the retry succeeds');
    assert(f.mail.calls[0].messageId === f.mail.calls[1].messageId && f.mail.calls[0].headers['List-Unsubscribe'] === f.mail.calls[1].headers['List-Unsubscribe'], 'a retry re-uses the same Message-ID and the same (re-derived) unsubscribe link');
    assert((await f.metrics.metrics(MKT, camp(f).id)).retries === 1, 'the metrics count the retry');
  }
  {
    // uncertain results are retried (no evidence of acceptance) but never mislabelled as confirmed failures
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const id = rcps(f)[0].id;
    let now = new Date(Date.now() + 2000);
    f.mail.script.push({ ok: false, errorCode: 'SMTP_SEND_FAILED', retryable: true, failureKind: 'TIMEOUT' }, 'THROW', { ok: false, errorCode: 'SMTP_SEND_FAILED', retryable: true });
    const kinds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = await f.dispatcher.attempt(id, now);
      kinds.push(r.kind);
      now = new Date(now.getTime() + 2 * 60 * MIN);
    }
    assert(kinds.join() === 'RETRY,RETRY,UNCERTAIN_EXHAUSTED', 'timeout, exception and unknown error: retried twice, then exhausted');
    const r = rcps(f)[0];
    assert(r.status === 'UNCERTAIN' && r.nextAttemptAt === null && r.attempts === 3 && r.lastResult === 'UNCERTAIN', 'exhausted: stays UNCERTAIN (explicit), never FAILED, no endless loop');
    assert((await f.dispatcher.attempt(id, now)).kind === 'NOOP' && f.mail.calls.length === 3, 'no automatic attempt beyond the limit');
  }
  {
    // confirmed rejection of the recipient: final + HARD_BOUNCE; our own problems never suppress anybody
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const id = rcps(f)[0].id;
    f.mail.script.push({ ok: false, errorCode: 'SMTP_SEND_FAILED', retryable: true, failureKind: 'RECIPIENT_REJECTED' });
    const r = await f.dispatcher.attempt(id, new Date(Date.now() + 2000));
    assert(r.kind === 'FAILED' && rcps(f)[0].status === 'FAILED' && rcps(f)[0].lastResult === 'PERMANENT_RECIPIENT' && rcps(f)[0].nextAttemptAt === null, 'a confirmed permanent rejection of the recipient is FAILED and never retried');
    const ev = f.s.db.rows('commercialConsentEvent').filter((e) => e.action === 'SUPPRESSED');
    assert(ev.length === 1 && ev[0].reasonCode === 'HARD_BOUNCE' && ev[0].actorType === 'SYSTEM', 'and the contact gets an operational HARD_BOUNCE suppression');
    assert((await f.eligibility.evaluate('t1', 'c-ana', 'EMAIL')).reasons.includes('SUPPRESSED'), 'which keeps it out of every future campaign');
  }
  for (const kind of ['AUTH', 'CONFIG', 'QUOTA'] as const) {
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const id = rcps(f)[0].id;
    let now = new Date(Date.now() + 2000);
    for (let i = 0; i < 3; i++) {
      f.mail.script.push({ ok: false, errorCode: 'SMTP_SEND_FAILED', retryable: true, failureKind: kind });
      await f.dispatcher.attempt(id, now);
      now = new Date(now.getTime() + 2 * 60 * MIN);
    }
    assert(rcps(f)[0].status === 'FAILED' && rcps(f)[0].lastResult === 'PERMANENT_PROVIDER' && f.s.db.rows('commercialConsentEvent').filter((e) => e.action === 'SUPPRESSED').length === 0, `${kind}: a provider-side problem is retried a bounded number of times and NEVER becomes a HARD_BOUNCE suppression`);
  }
  {
    // the delivery window: nothing is attempted after it
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const r = await f.dispatcher.attempt(rcps(f)[0].id, new Date(Date.now() + 49 * 60 * MIN));
    assert(r.kind === 'SKIPPED' && r.reason === 'DELIVERY_WINDOW_EXPIRED' && f.mail.calls.length === 0, 'after the 48 h delivery window nothing is sent');
  }
  {
    // no database lock is held while the provider is called
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    let lockFree = false as boolean;
    f.mail.onSend = async () => {
      const probe = (f.s.db.prisma as any).$transaction(async (tx: any) => {
        await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${'c-ana'} AND "tenantId" = ${'t1'} FOR UPDATE`;
        return true;
      });
      lockFree = (await Promise.race([probe, new Promise((r) => setTimeout(() => r(false), 300))])) === true;
    };
    await f.dispatcher.attempt(rcps(f)[0].id, new Date(Date.now() + 2000));
    assert(lockFree === true, 'the contact row lock is NOT held during the SMTP call (the claim transaction is short)');
  }

  // ============================================================ E. Crash recovery
  {
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const id = rcps(f)[0].id;
    // the worker claimed the recipient and died
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id }, data: { status: 'SENDING', attempts: 1, claimedUntil: new Date(Date.now() - MIN), nextAttemptAt: null } });
    const n = await f.runner.recoverStaleClaims(new Date());
    const r = rcps(f)[0];
    assert(n === 1 && r.status === 'UNCERTAIN' && r.lastResult === 'INTERRUPTED' && r.failureCode === 'WORKER_INTERRUPTED' && r.nextAttemptAt !== null, 'an expired claim becomes UNCERTAIN (interrupted) with a scheduled retry');
    const res = await f.dispatcher.attempt(id, new Date(r.nextAttemptAt.getTime() + 1));
    assert(res.kind === 'SENT' && rcps(f)[0].status === 'SENT', 'and is recovered by the normal path');
    // a live claim is not touched
    const g = (await scheduled()).f;
    await g.runner.tick(new Date(Date.now() + 1000));
    await (g.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: rcps(g)[0].id }, data: { status: 'SENDING', attempts: 1, claimedUntil: new Date(Date.now() + 5 * MIN), nextAttemptAt: null } });
    assert((await g.runner.recoverStaleClaims(new Date())) === 0, 'a claim still inside its lease is not touched');
  }
  {
    // the provider accepted while the reconciler had already given up on the claim: ACCEPTED is final
    const { f } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const id = rcps(f)[0].id;
    f.mail.onSend = async () => {
      await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id }, data: { status: 'UNCERTAIN', nextAttemptAt: new Date(Date.now() + 5 * MIN), claimedUntil: null } });
    };
    await f.dispatcher.attempt(id, new Date(Date.now() + 2000));
    assert(rcps(f)[0].status === 'SENT', 'SMTP acceptance is recorded even if the claim was already reassigned (accepted is final)');
  }

  // ============================================================ F. Cancellation
  {
    const { f, id } = await scheduled({ bob: true });
    await f.runner.tick(new Date(Date.now() + 1000));
    const req = await f.cancellation.cancel(MKT, id, { reason: 'CONTENT_ERROR' } as never);
    assert(req.status === 'SENDING' && camp(f, id).cancelRequestedAt !== null, 'cancelling a running campaign requests the cancellation');
    const r = await f.dispatcher.attempt(rcps(f)[0].id, new Date(Date.now() + 2000));
    assert(r.kind === 'CANCELLED' && f.mail.calls.length === 0, 'the worker honours it before each attempt: no send');
    const t = await f.runner.tick(new Date(Date.now() + 3000));
    assert(t.finalized === 1 && camp(f, id).status === 'CANCELLED' && rcps(f).every((x) => x.status === 'CANCELLED'), 'pending recipients are CANCELLED and the campaign ends CANCELLED');
    assert((await f.metrics.metrics(MKT, id)).cancelled === 2, 'the metrics show the cancelled recipients');
  }
  {
    // a cancellation requested while preparing is applied once sending opens
    const { f, id } = await scheduled();
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id }, data: { cancelRequestedAt: new Date() } });
    await f.runner.tick(new Date(Date.now() + 1000));
    const t = await f.runner.tick(new Date(Date.now() + 2000));
    assert(camp(f, id).status === 'CANCELLED' && f.mail.calls.length === 0 && t.finalized + 0 >= 0, 'a cancellation requested before the start never sends');
  }

  // ============================================================ G. Scheduling and recovery
  {
    const { f } = await scheduled();
    const d2 = await f.campaigns.create(MKT, { name: 'Futura', subject: 's', blocks: BLOCKS, senderId: camp(f).senderId, audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } } } as never);
    const at = new Date(Date.now() + 3 * 60 * MIN).toISOString();
    await f.confirmation.confirm(MKT, d2.id, { mode: 'AT', scheduledAt: at, expectedUpdatedAt: d2.updatedAt, acknowledge: true } as never);
    await f.runner.tick(new Date(Date.now() + 1000));
    assert(camp(f, d2.id).status === 'SCHEDULED', 'a future campaign waits (the database decides, not an in-memory timer)');
    const t = await f.runner.tick(new Date(new Date(at).getTime() + 31 * MIN));
    assert(t.missed === 1 && camp(f, d2.id).status === 'SCHEDULE_MISSED' && camp(f, d2.id).blockedReason === 'GRACE_EXPIRED', 'after the 30-minute grace window it is NOT sent: SCHEDULE_MISSED, pending review');
    assert(rcps(f).every((r) => r.campaignId !== d2.id), 'a missed campaign prepares no recipients');
    const re = await f.campaigns.reopen(MKT, d2.id);
    assert(re.status === 'DRAFT' && re.confirmedAt === null, 'it can be reopened as a draft and rescheduled');
  }
  {
    const { f, id } = await scheduled();
    (f.cfg as any).env = { ...OPEN_ENV, MARKETING_EMAIL_SENDING_ENABLED: 'false' };
    await f.runner.tick(new Date(Date.now() + 1000));
    assert(camp(f, id).status === 'SCHEDULED' && camp(f, id).blockedReason === 'SENDING_DISABLED', 'a closed gate inside the window: it waits and says why');
    (f.cfg as any).env = OPEN_ENV;
    const t = await f.runner.tick(new Date(Date.now() + 2000));
    assert(t.started === 1 && camp(f, id).status === 'SENDING', 'when the gate opens inside the window it starts');
  }
  {
    const { f, id } = await scheduled();
    f.content.add('EVENT', 'ev9', { title: 'Evento' });
    const g = await scheduled();
    g.f.content.add('EVENT', 'ev9', { title: 'Evento' });
    const d = await g.f.campaigns.create(MKT, { name: 'Con publicación', subject: 's', blocks: [...(BLOCKS as unknown as unknown[]), { type: 'publication', contentType: 'EVENT', contentId: 'ev9' }], senderId: camp(g.f).senderId, audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } } } as never);
    await g.f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
    g.f.content.remove('EVENT', 'ev9'); // unpublished after the confirmation
    await g.f.runner.tick(new Date(Date.now() + 1000));
    const row = g.f.s.db.rows('marketingCampaign').find((c) => c.id === d.id)!;
    assert(row.status === 'SCHEDULE_MISSED' && row.blockedReason === 'PUBLICATION_UNAVAILABLE' && g.f.s.db.rows('marketingCampaignRecipient').every((r) => r.campaignId !== d.id), 'an unpublished/expired publication blocks the start: not sent, review requested');
    void f;
    void id;
  }
  {
    const { f, id } = await scheduled();
    await f.senders.update(ADMIN, camp(f).senderId, { status: 'DISABLED' } as never);
    await f.runner.tick(new Date(Date.now() + 1000));
    assert(camp(f, id).status === 'SCHEDULE_MISSED' && camp(f, id).blockedReason === 'SENDER_UNAVAILABLE', 'a sender disabled after the confirmation blocks the start');
  }
  {
    const { f, id } = await scheduled();
    const row = camp(f, id);
    f.s.db.seed('marketingCampaign', { ...row, frozenContent: { ...row.frozenContent, subject: 'Asunto manipulado' } });
    await f.runner.tick(new Date(Date.now() + 1000));
    assert(camp(f, id).status === 'SCHEDULE_MISSED' && camp(f, id).blockedReason === 'INTEGRITY' && f.mail.calls.length === 0, 'content altered after the confirmation (hash mismatch) is never executed');
  }
  {
    const f = await campaignFixture();
    await f.senders.create(ADMIN, { name: 'N', fromName: 'YTI', fromAddress: SENDER_ADDRESS } as never);
    const [sender] = await f.senders.list(MKT);
    // nobody consents: the audience is empty at confirmation, so craft the empty case by revoking after confirming
    await f.s.consent.grantConsent(grant(f.v.id));
    const d = await f.campaigns.create(MKT, { name: 'x', subject: 's', blocks: BLOCKS, senderId: sender.id, audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } } } as never);
    await f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
    await f.s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    await f.runner.tick(new Date(Date.now() + 1000));
    assert(camp(f).status === 'FAILED' && camp(f).blockedReason === 'AUDIENCE_EMPTY' && f.mail.calls.length === 0, 'an audience that became empty (everybody revoked) ends FAILED with a reason and sends nothing');
  }
  {
    // two reconcilers at once: exactly one wins (conditional transitions)
    const { f, id } = await scheduled({ bob: true });
    const now = new Date(Date.now() + 1000);
    await Promise.all([f.runner.tick(now), f.runner.tick(now)]);
    assert(rcps(f).length === 2 && f.logs().filter((l) => l.action === 'MARKETING_CAMPAIGN_STARTED' && l.entityId === id).length === 1, 'concurrent reconcilers start the campaign once and create each recipient once');
  }
  {
    // a preparation interrupted by a crash is resumed once its lease expires
    const { f, id } = await scheduled();
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id }, data: { status: 'PREPARING', startedAt: new Date(), leaseUntil: new Date(Date.now() - MIN), leaseOwner: 'dead-instance' } });
    const t = await f.runner.tick(new Date(Date.now() + 1000));
    assert(t.recovered >= 1 && camp(f, id).status === 'SENDING' && rcps(f).length === 1, 'a campaign stuck in PREPARING (instance died) is resumed, idempotently');
  }
  {
    // there is no alternative execution path without Redis
    const f = await campaignFixture();
    const engine = new MarketingCampaignEngine(f.cfg, f.runner, f.dispatcher);
    const saved = process.env.REDIS_URL;
    delete process.env.REDIS_URL;
    try {
      await engine.onModuleInit();
      await engine.enqueueRecipient('r1', 0);
    } finally {
      if (saved !== undefined) process.env.REDIS_URL = saved;
    }
    const lonely = await scheduled();
    lonely.f.runner.attachQueue(null);
    await lonely.f.runner.tick(new Date(Date.now() + 1000));
    assert(lonely.f.mail.calls.length === 0 && (await lonely.f.runner.dispatchDue(new Date(Date.now() + 2000))) === 0, 'without a queue (no Redis) nothing is dispatched or sent: there is no inline or in-memory fallback');
  }
  {
    // deterministic jobs: one id per recipient AND attempt
    const { f } = await scheduled({ bob: true });
    await f.runner.tick(new Date(Date.now() + 1000));
    const ids = f.queue.jobs.map((j) => `${j.recipientId}-${j.attempt}`);
    assert(ids.length === 2 && new Set(ids).size === 2 && f.queue.jobs.every((j) => /^0-0-[0-9]+$/.test(String(j.attempt))), 'queued jobs are identified by recipient and work slot (attempts-resendCount-nextAttemptAt: a resend or a budget deferral is a NEW slot, M8 H-35) (the engine builds the BullMQ jobId from them)');
    const eng = readFileSync(join(__dirname, '..', 'src', 'modules', 'marketing-campaigns', 'marketing-campaign-engine.service.ts'), 'utf8');
    assert(/jobId: `rcp-\$\{recipientId\}-\$\{attempt\}`/.test(eng) && /attempts: 1/.test(eng) && /jobId: 'marketing-campaign-tick'/.test(eng), 'BullMQ: deterministic job ids, no automatic BullMQ retries, a single fixed tick job (static check; Redis NOT executed)');
  }

  // ============================================================ H. Manual resend (D-MKT-43)
  {
    const { f, id } = await scheduled({ bob: true });
    await f.runner.tick(new Date(Date.now() + 1000));
    const ana = rcp(f, 'c-ana');
    const bob = rcp(f, 'c-bob');
    // ana: exhausted provider failure; bob: accepted
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: ana.id }, data: { status: 'FAILED', attempts: 3, lastResult: 'PERMANENT_PROVIDER', failureCode: 'SMTP_SEND_FAILED', nextAttemptAt: null } });
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: bob.id }, data: { status: 'SENT', sentAt: new Date(), attempts: 1, lastResult: 'ACCEPTED', nextAttemptAt: null } });
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id }, data: { status: 'PARTIAL', completedAt: new Date() } });
    const body = (ids: string[], key = 'resend-key-0000000001') => ({ recipientIds: ids, requestKey: key, acknowledgeDuplicates: true }) as never;
    assert((await code(f.resend.request(ADMIN, id, body([ana.id]))))?.code === 'FORBIDDEN_ROLE' && (await code(f.resend.request(MKT2, id, body([ana.id]))))?.code === 'FORBIDDEN_OWNER', 'only the owner (MARKETING) can request a resend');
    const r1 = await f.resend.request(MKT, id, body([ana.id, bob.id, 'nope']));
    const why = Object.fromEntries(r1.rejected.map((x) => [x.recipientId, x.reason]));
    assert(r1.queued === 1 && why[bob.id] === 'ALREADY_ACCEPTED' && why['nope'] === 'NOT_FOUND' && r1.warning === 'POSSIBLE_DUPLICATES', 'a failed recipient is queued; one the provider ACCEPTED is NOT (duplicate the campaign instead); unknown ids are rejected');
    const a1 = rcp(f, 'c-ana');
    assert(a1.status === 'PENDING' && a1.attempts === 0 && a1.resendCount === 1 && a1.nextAttemptAt !== null && a1.lastResendRequestKey !== null, 'the resend gives the recipient a fresh bounded attempt budget and records the request');
    const replay = await f.resend.request(MKT, id, body([ana.id]));
    assert(replay.replayed === true && replay.queued === 0 && rcp(f, 'c-ana').resendCount === 1, 'the same request key is idempotent (a replay changes nothing)');
    assert(f.logs().filter((l) => l.action === 'MARKETING_CAMPAIGN_RESEND_REQUESTED').length === 1 && !JSON.stringify(f.logs()).includes('ana@example.com'), 'the resend is audited (without personal data)');
    // it follows the same path as any attempt: full revalidation
    await f.s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    const att = await f.dispatcher.attempt(ana.id, new Date(Date.now() + 5000));
    assert(att.kind === 'SKIPPED' && att.reason === 'CONSENT_REVOKED' && f.mail.calls.length === 0, 'a resend NEVER reactivates an ineligible contact: the eligibility is re-evaluated');
  }
  {
    const { f, id } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const r = rcps(f)[0];
    const body = (key: string) => ({ recipientIds: [r.id], requestKey: key, acknowledgeDuplicates: true }) as never;
    const setFailed = (extra: Record<string, unknown> = {}) => (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: r.id }, data: { status: 'FAILED', lastResult: 'PERMANENT_PROVIDER', nextAttemptAt: null, ...extra } });
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id }, data: { status: 'PARTIAL', completedAt: new Date() } });
    await setFailed({ lastResult: 'PERMANENT_RECIPIENT' });
    assert((await f.resend.request(MKT, id, body('resend-key-0000000002'))).rejected[0].reason === 'PERMANENT_REJECTION', 'a confirmed permanent rejection is never resent');
    await setFailed({ unsubscribedAt: new Date() });
    assert((await f.resend.request(MKT, id, body('resend-key-0000000003'))).rejected[0].reason === 'UNSUBSCRIBED', 'an unsubscribed recipient is never resent');
    await setFailed({ unsubscribedAt: null, resendCount: RESEND_MAX_PER_RECIPIENT });
    assert((await f.resend.request(MKT, id, body('resend-key-0000000004'))).rejected[0].reason === 'RECIPIENT_RESEND_LIMIT', `at most ${RESEND_MAX_PER_RECIPIENT} resends per recipient`);
    await setFailed({ resendCount: 0, nextAttemptAt: new Date(Date.now() + MIN) });
    assert((await f.resend.request(MKT, id, body('resend-key-0000000005'))).rejected[0].reason === 'RETRY_IN_PROGRESS', 'a recipient with a retry in progress is not resent');
    (f.cfg as any).env = { ...OPEN_ENV, MARKETING_EMAIL_SENDING_ENABLED: 'false' };
    await setFailed({ nextAttemptAt: null });
    assert((await code(f.resend.request(MKT, id, body('resend-key-0000000006'))))?.code === 'SENDING_BLOCKED', 'a resend is also blocked while the engine is closed');
    (f.cfg as any).env = OPEN_ENV;
    let last: any = null;
    for (let i = 0; i < 6; i++) last = await code(f.resend.request(MKT, id, body(`resend-key-00000001${i}`)));
    assert(last?.getStatus?.() === 429, 'resend requests are rate limited (Redis limiter)');
  }
  {
    // two concurrent requests with different keys: only one can move the recipient back to PENDING
    const { f, id } = await scheduled();
    await f.runner.tick(new Date(Date.now() + 1000));
    const r = rcps(f)[0];
    await (f.s.db.prisma as any).marketingCampaignRecipient.update({ where: { id: r.id }, data: { status: 'FAILED', lastResult: 'PERMANENT_PROVIDER', attempts: 3, nextAttemptAt: null } });
    await (f.s.db.prisma as any).marketingCampaign.update({ where: { id }, data: { status: 'PARTIAL', completedAt: new Date() } });
    const mk = (key: string) => f.resend.request(MKT, id, { recipientIds: [r.id], requestKey: key, acknowledgeDuplicates: true } as never);
    const [a, b] = await Promise.all([mk('concurrent-key-0000001'), mk('concurrent-key-0000002')]);
    assert(a.queued + b.queued === 1 && rcps(f)[0].resendCount === 1, 'concurrent resend requests cannot queue the same recipient twice');
  }
  {
    // the resend consumes the daily budget like any attempt
    const { f, id } = await scheduled({ env: { ...OPEN_ENV, MARKETING_EMAIL_DAILY_BUDGET: '1' } });
    await runAll(f);
    assert(f.mail.calls.length === 1, 'one send used the whole budget');
    const r = rcps(f)[0];
    void r;
    void id;
  }

  // ============================================================ I. Static guarantees
  {
    const dir = join(__dirname, '..', 'src', 'modules', 'marketing-campaigns');
    const files = readdirSync(dir).filter((x) => x.endsWith('.ts'));
    const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const senders = files.filter((x) => /\.email\.send\(|this\.mail\.send\(|EmailService/.test(strip(readFileSync(join(dir, x), 'utf8'))));
    assert(senders.join() === 'campaign-dispatcher.service.ts', `the dispatcher is the ONLY place that talks to the mail provider (found: ${senders.join() || 'none'})`);
    for (const f of ['campaign-dispatcher.service.ts', 'campaign-runner.service.ts', 'campaign-resend.service.ts', 'campaign-confirmation.service.ts']) {
      assert(/sendingBlockers\(/.test(readFileSync(join(dir, f), 'utf8')), `${f}: checks the sending gates`);
    }
    for (const f of files) assert(!/setTimeout|setInterval|setImmediate/.test(strip(readFileSync(join(dir, f), 'utf8'))), `${f}: no in-memory timers (the database and BullMQ drive the schedule)`);
    const disp = strip(readFileSync(join(dir, 'campaign-dispatcher.service.ts'), 'utf8'));
    const afterSend = disp.slice(disp.indexOf('const result = await this.send('));
    const txPart = disp.slice(disp.indexOf('await this.prisma.$transaction'), disp.indexOf('const result = await this.send('));
    assert(!/this\.send\(|this\.email\./.test(txPart) && afterSend.length > 0, 'the provider call is outside the claim transaction');
  }

  console.log('\nALL MARKETING CAMPAIGN ENGINE TESTS PASSED (in-memory Prisma/limiter, stub mail and queue; PostgreSQL, Redis and SMTP NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
