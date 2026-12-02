/**
 * M5-S3 — Pure contracts of the campaigns: block schema (closed variables, https only, no free HTML), lifecycle, schedule decision,
 * retry policy and outcome classification. No database, no Redis, no SMTP.
 * Run: pnpm --filter api run test:marketing-campaign-shared
 */
import {
  CAMPAIGN_MAX_BLOCKS,
  CAMPAIGN_TRANSITIONS,
  DEFAULT_RETRY_POLICY,
  MARKETING_CAMPAIGN_STATUSES,
  SCHEDULE_GRACE_MS,
  campaignDraftBlocksSchema,
  campaignSendableBlocksSchema,
  canTransition,
  canonicalJson,
  classifySendOutcome,
  confirmCampaignBodySchema,
  createCampaignBodySchema,
  decideAfterAttempt,
  decideScheduleStart,
  finalizeCampaignOutcome,
  isTerminalCampaignStatus,
  isValidTemplateText,
  parseRetryPolicy,
  resendBodySchema,
  retryDelayMs,
  updateCampaignBodySchema,
  variablesIn,
  type SendFailureKind,
} from '@yo-te-invito/shared';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => schema.safeParse(v).success;

// ============================================================ A. Blocks
assert(ok(campaignSendableBlocksSchema, [{ type: 'heading', text: 'Hola {{firstName}}' }, { type: 'paragraph', text: 'Texto' }]), 'heading + paragraph with {{firstName}} are valid');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'paragraph', text: 'Hola {{email}}' }]), 'a variable outside the closed list is rejected');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'paragraph', text: 'Hola {{firstName' }]), 'a stray brace is rejected');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'paragraph', text: 'a\u0000b' }]), 'control characters are rejected');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'script', src: 'https://x.test/a.js' }]) && !ok(campaignSendableBlocksSchema, [{ type: 'html', html: '<b>x</b>' }]), 'there is no free-HTML or script block');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'paragraph', text: 'x', style: 'color:red' }]), 'unknown keys are rejected (strict)');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'button', label: 'Ir', url: 'http://x.test' }]) && !ok(campaignSendableBlocksSchema, [{ type: 'button', label: 'Ir', url: 'javascript:alert(1)' }]) && !ok(campaignSendableBlocksSchema, [{ type: 'button', label: 'Ir', url: 'https://user:pw@x.test' }]), 'button URLs must be https without credentials (no http, no javascript:)');
assert(ok(campaignSendableBlocksSchema, [{ type: 'button', label: 'Ir', url: 'https://x.test/a?b=1' }]), 'an https URL is accepted by the contract (the host allow-list is enforced by the server)');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'image', url: 'https://x.test/a.png', alt: '' }]), 'an image needs alt text');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'publication', contentType: 'GASTRO_LOCAL', contentId: 'x' }]), 'PUBLICATION only supports content types that exist in the platform');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'publication', contentType: 'EVENT', contentId: 'e1', url: 'https://evil.test' }]), 'a PUBLICATION block cannot carry a client URL');
assert(!ok(campaignSendableBlocksSchema, []) && ok(campaignDraftBlocksSchema, []), 'an empty email is a valid draft but not sendable');
assert(!ok(campaignSendableBlocksSchema, [{ type: 'divider' }]), 'only dividers is not content');
assert(!ok(campaignDraftBlocksSchema, Array.from({ length: CAMPAIGN_MAX_BLOCKS + 1 }, () => ({ type: 'divider' }))), 'the number of blocks is bounded');
assert(!ok(campaignDraftBlocksSchema, Array.from({ length: 11 }, (_, i) => ({ type: 'publication', contentType: 'EVENT', contentId: `e${i}` }))), 'at most 10 publications per email');
assert(variablesIn('a {{ firstName }} b {{x}}').join() === 'firstName,x' && isValidTemplateText('Hola {{firstName}}') && !isValidTemplateText('{{x}}'), 'variable helpers');
assert(canonicalJson({ b: 1, a: [2, { d: 1, c: undefined }] }) === '{"a":[2,{"d":1}],"b":1}', 'canonicalJson is stable (sorted keys, undefined dropped)');

// ============================================================ B. Bodies are strict
assert(!ok(createCampaignBodySchema, { name: 'x', tenantId: 't2' }) && !ok(createCampaignBodySchema, { name: 'x', status: 'SCHEDULED' }) && !ok(createCampaignBodySchema, { name: 'x', createdByUserId: 'u' }), 'tenant, status and owner can never come from the body');
assert(!ok(updateCampaignBodySchema, {}), 'an empty update is rejected');
assert(!ok(createCampaignBodySchema, { name: 'x', subject: 'a\nb' }), 'a subject with a line break is rejected (header injection)');
assert(!ok(createCampaignBodySchema, { name: 'x', timezone: 'Mars/Base' }) && ok(createCampaignBodySchema, { name: 'x', timezone: 'America/Argentina/Buenos_Aires' }), 'only IANA time zones');
assert(ok(createCampaignBodySchema, { name: 'x', audience: { kind: 'FILTERS', filters: { account: 'REGISTERED' } } }) && !ok(createCampaignBodySchema, { name: 'x', audience: { kind: 'FILTERS', filters: {} } }), 'ad-hoc audiences need a filter (never «everybody» by omission)');
assert(!ok(createCampaignBodySchema, { name: 'x', audience: { kind: 'FILTERS', filters: { email: 'a@b.com' } } }), 'an audience cannot be defined by an email');
const confirm = { expectedUpdatedAt: '2026-12-02T10:00:00.000Z', acknowledge: true };
assert(ok(confirmCampaignBodySchema, { ...confirm, mode: 'NOW' }) && ok(confirmCampaignBodySchema, { ...confirm, mode: 'AT', scheduledAt: '2026-12-03T10:00:00-03:00' }), 'confirmation: NOW or AT with a date');
assert(!ok(confirmCampaignBodySchema, { ...confirm, mode: 'AT' }) && !ok(confirmCampaignBodySchema, { ...confirm, mode: 'NOW', scheduledAt: '2026-12-03T10:00:00Z' }) && !ok(confirmCampaignBodySchema, { mode: 'NOW', expectedUpdatedAt: confirm.expectedUpdatedAt, acknowledge: false }), 'AT needs a date, NOW cannot have one, acknowledge must be true');
const rs = { requestKey: 'abcdefghijklmnop1234', acknowledgeDuplicates: true };
assert(ok(resendBodySchema, { ...rs, recipientIds: ['a'] }) && !ok(resendBodySchema, { ...rs, recipientIds: [] }) && !ok(resendBodySchema, { ...rs, recipientIds: Array.from({ length: 51 }, (_, i) => `r${i}`) }) && !ok(resendBodySchema, { ...rs, recipientIds: ['a', 'a'] }) && !ok(resendBodySchema, { ...rs, recipientIds: ['a'], acknowledgeDuplicates: false }) && !ok(resendBodySchema, { recipientIds: ['a'], requestKey: 'short', acknowledgeDuplicates: true }), 'resend: 1..50 distinct recipients, explicit acknowledgement and a request key');

// ============================================================ C. Lifecycle
assert(canTransition('DRAFT', 'SCHEDULED') && canTransition('SCHEDULED', 'PREPARING') && canTransition('PREPARING', 'SENDING') && canTransition('SENDING', 'COMPLETED'), 'happy path transitions');
assert(!canTransition('DRAFT', 'SENDING') && !canTransition('DRAFT', 'PREPARING') && !canTransition('SCHEDULED', 'SENDING') && !canTransition('SENDING', 'DRAFT') && !canTransition('SENDING', 'SCHEDULED'), 'no skipping states; a running campaign never goes back');
assert(MARKETING_CAMPAIGN_STATUSES.filter(isTerminalCampaignStatus).sort().join() === 'CANCELLED,COMPLETED,FAILED,PARTIAL', 'terminal states: completed, partial, failed, cancelled (SCHEDULE_MISSED can be reopened)');
assert(canTransition('SCHEDULE_MISSED', 'DRAFT') && canTransition('SCHEDULED', 'DRAFT') && !canTransition('PREPARING', 'DRAFT'), 'a missed or scheduled campaign can be reopened as a draft; a started one cannot');
assert(Object.values(CAMPAIGN_TRANSITIONS).every((l) => l.every((t) => MARKETING_CAMPAIGN_STATUSES.includes(t))), 'transitions only reference known states');

// ============================================================ D. Schedule decision (30 min grace)
const T0 = 1_000_000_000_000;
assert(SCHEDULE_GRACE_MS === 30 * 60_000, 'the grace window is 30 minutes (D-MKT-47)');
assert(decideScheduleStart({ now: T0 - 5_000, scheduledAt: T0, gatesOpen: true }).action === 'WAIT', 'before the time: wait');
assert(decideScheduleStart({ now: T0, scheduledAt: T0, gatesOpen: true }).action === 'START', 'at the time: start');
assert(decideScheduleStart({ now: T0 + 29 * 60_000, scheduledAt: T0, gatesOpen: true }).action === 'START', 'inside the grace window: start');
assert(decideScheduleStart({ now: T0 + 31 * 60_000, scheduledAt: T0, gatesOpen: true }).action === 'MISSED', 'after the grace window: MISSED (needs review and a new schedule)');
assert(decideScheduleStart({ now: T0 + 1_000, scheduledAt: T0, gatesOpen: false }).action === 'WAIT', 'gates closed inside the window: never starts');
assert(decideScheduleStart({ now: T0 + 31 * 60_000, scheduledAt: T0, gatesOpen: false }).action === 'MISSED', 'gates closed and window over: MISSED');
const zero = { total: 0, pending: 0, sending: 0, sent: 0, skipped: 0, failed: 0, uncertain: 0, cancelled: 0 };
assert(finalizeCampaignOutcome({ ...zero, total: 3, pending: 1, sent: 2 }, false) === null, 'work remains: no final state');
assert(finalizeCampaignOutcome({ ...zero, total: 3, sent: 2, skipped: 1 }, false) === 'COMPLETED', 'all accepted or skipped: COMPLETED');
assert(finalizeCampaignOutcome({ ...zero, total: 3, sent: 2, failed: 1 }, false) === 'PARTIAL' && finalizeCampaignOutcome({ ...zero, total: 3, sent: 2, uncertain: 1 }, false) === 'PARTIAL', 'some failed or uncertain: PARTIAL');
assert(finalizeCampaignOutcome({ ...zero, total: 3, failed: 3 }, false) === 'FAILED' && finalizeCampaignOutcome({ ...zero, total: 2, skipped: 2 }, false) === 'FAILED', 'nothing accepted: FAILED');
assert(finalizeCampaignOutcome({ ...zero, total: 3, sent: 1, cancelled: 2 }, true) === 'CANCELLED', 'a requested cancellation ends as CANCELLED');

// ============================================================ E. Retry policy and outcomes (D-MKT-42)
const P = DEFAULT_RETRY_POLICY;
assert(P.maxAttempts === 3 && P.baseDelayMs === 300_000 && P.deliveryWindowMs === 48 * 3_600_000, 'conservative defaults documented in the plan');
assert(retryDelayMs(P, 1) === 300_000 && retryDelayMs(P, 2) === 1_200_000 && retryDelayMs(P, 20) === P.maxDelayMs, 'exponential backoff, capped');
const env = parseRetryPolicy({ MARKETING_EMAIL_MAX_ATTEMPTS: '5', MARKETING_EMAIL_RETRY_BASE_SECONDS: '60' });
assert(env.maxAttempts === 5 && env.baseDelayMs === 60_000, 'limits are configurable');
const bad = parseRetryPolicy({ MARKETING_EMAIL_MAX_ATTEMPTS: '999', MARKETING_EMAIL_RETRY_BASE_SECONDS: '-4', MARKETING_EMAIL_RETRY_FACTOR: 'x' });
assert(bad.maxAttempts === P.maxAttempts && bad.baseDelayMs === P.baseDelayMs && bad.factor === P.factor, 'out-of-range or malformed values fall back to the defaults (never an unbounded loop)');
const kinds: SendFailureKind[] = ['RECIPIENT_REJECTED', 'AUTH', 'CONFIG', 'QUOTA', 'TEMPORARY', 'CONNECTION', 'TIMEOUT', 'UNKNOWN'];
const res = Object.fromEntries(kinds.map((k) => [k, classifySendOutcome({ ok: false, kind: k })]));
assert(classifySendOutcome({ ok: true }) === 'ACCEPTED' && res.RECIPIENT_REJECTED === 'PERMANENT_RECIPIENT' && res.AUTH === 'PERMANENT_PROVIDER' && res.CONFIG === 'PERMANENT_PROVIDER' && res.QUOTA === 'PERMANENT_PROVIDER' && res.TEMPORARY === 'TEMPORARY' && res.CONNECTION === 'TEMPORARY' && res.TIMEOUT === 'UNCERTAIN' && res.UNKNOWN === 'UNCERTAIN', 'classification of provider outcomes');
const dl = T0 + P.deliveryWindowMs;
const d = (result: Parameters<typeof decideAfterAttempt>[0]['result'], attemptsMade = 1, now = T0) => decideAfterAttempt({ policy: P, result, attemptsMade, now, deadline: dl });
assert(d('ACCEPTED').status === 'SENT' && d('ACCEPTED').nextAttemptAt === null, 'accepted by SMTP: SENT and never retried');
assert(d('PERMANENT_RECIPIENT').status === 'FAILED' && d('PERMANENT_RECIPIENT').suppressHardBounce === true && d('PERMANENT_RECIPIENT').nextAttemptAt === null, 'a confirmed permanent rejection of the recipient: FAILED, not retried, HARD_BOUNCE allowed');
for (const r of ['PERMANENT_PROVIDER', 'TEMPORARY', 'UNCERTAIN', 'INTERRUPTED'] as const) assert(d(r).suppressHardBounce === false, `${r}: never suppresses the contact (our problem, not the recipient's)`);
assert(d('TEMPORARY').status === 'PENDING' && d('TEMPORARY').nextAttemptAt === T0 + 300_000, 'a temporary error is retried with backoff');
assert(d('UNCERTAIN').status === 'UNCERTAIN' && d('UNCERTAIN').nextAttemptAt === T0 + 300_000, 'an uncertain result keeps an explicit UNCERTAIN status while it is retried');
assert(d('INTERRUPTED').status === 'UNCERTAIN', 'a worker interruption is uncertain (no evidence of acceptance)');
assert(d('TEMPORARY', 3).status === 'FAILED' && d('TEMPORARY', 3).nextAttemptAt === null, 'attempts exhausted: FAILED, no more retries');
assert(d('UNCERTAIN', 3).status === 'UNCERTAIN' && d('UNCERTAIN', 3).nextAttemptAt === null, 'attempts exhausted: still UNCERTAIN (never mislabelled as a confirmed failure), eligible for a manual resend');
assert(d('TEMPORARY', 1, dl - 1000).nextAttemptAt === null && d('TEMPORARY', 1, dl - 1000).status === 'FAILED', 'after the delivery window nothing is retried');
assert(d('PERMANENT_PROVIDER').status === 'PENDING' && d('PERMANENT_PROVIDER', 3).status === 'FAILED', 'provider problems are retried a bounded number of times, then FAILED');

console.log('\nALL MARKETING CAMPAIGN SHARED TESTS PASSED (pure functions)');
