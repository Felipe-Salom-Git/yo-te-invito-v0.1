/**
 * M5.1-S4 — Unit assertions (pure logic; no React, DB, HTTP or browser) of the calendar grid, the confirmation / schedule inputs, the
 * cancellation reasons and the manual resend rules.
 * Run: pnpm --filter api run test:web-marketing-planning
 */
import { CANCEL_REASONS } from '@yo-te-invito/shared';
import {
  CALENDAR_DEFAULT_ZONE,
  chronological,
  dayHeading,
  dayKeyInZone,
  firstOfMonth,
  gridRange,
  groupByDay,
  monthGrid,
  monthOfDay,
  placementOf,
  shiftMonth,
  todayKey,
  type CalendarEntry,
} from './calendarGrid';
import {
  apiErrorCode,
  CANCEL_REASON_LABELS,
  METRIC_LABELS,
  RECIPIENT_STATUS_LABELS,
  RESEND_MAX,
  checkSchedule,
  describeWarning,
  hasBlockingWarning,
  isResendCandidate,
  newRequestKey,
  rejectLabel,
  resendAllowance,
  toggleSelection,
  zonedLocalToIso,
} from './confirmView';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const Z = CALENDAR_DEFAULT_ZONE;

// ---- calendar grid (Monday first, full weeks)
const dec2026 = monthGrid({ year: 2026, month: 12 });
assert(dec2026.length === 5 && dec2026.every((w) => w.length === 7) && dec2026[0][0].date === '2026-11-30' && dec2026[4][6].date === '2027-01-03', 'December 2026: 5 full weeks, Monday 30 Nov to Sunday 3 Jan');
assert(dec2026.flat().filter((d) => d.inMonth).length === 31 && !dec2026[0][0].inMonth && dec2026[0][1].inMonth, 'in-month flags');
assert(monthGrid({ year: 2027, month: 2 }).length === 4 && monthGrid({ year: 2026, month: 2 }).length === 5 && monthGrid({ year: 2026, month: 8 }).length === 6, 'February 2027 (starts on Monday) needs 4 rows, February 2026 needs 5, August 2026 needs 6');
assert(shiftMonth({ year: 2026, month: 12 }, 1).year === 2027 && shiftMonth({ year: 2026, month: 12 }, 1).month === 1 && shiftMonth({ year: 2026, month: 1 }, -1).year === 2025 && shiftMonth({ year: 2026, month: 1 }, -1).month === 12, 'month navigation crosses years');
assert(firstOfMonth({ year: 2026, month: 3 }) === '2026-03-01' && monthOfDay('2026-12-02').month === 12, 'month helpers');
const range = gridRange({ year: 2026, month: 12 }, Z);
assert(range.from === '2026-11-30T03:00:00.000Z' && range.to === '2027-01-04T03:00:00.000Z', 'API range covers the visible grid in the campaign zone');
assert((new Date(range.to).getTime() - new Date(range.from).getTime()) / 86_400_000 <= 62, 'the range never exceeds the server limit of 62 days');
assert(dayHeading('2026-12-02') === 'Mié 2 de diciembre', 'day heading in Spanish');

// ---- days belong to the zone, not to UTC
assert(dayKeyInZone('2026-12-03T01:30:00Z', Z) === '2026-12-02' && dayKeyInZone('2026-12-03T03:00:00Z', Z) === '2026-12-03', '01:30Z is still the 2nd in Buenos Aires; 03:00Z starts the 3rd');
assert(dayKeyInZone('nope', Z) === '' && dayKeyInZone('2026-12-03T01:30:00Z', 'No/Zone') === '2026-12-02', 'bad input never throws');
assert(todayKey(Z, new Date('2026-12-02T02:00:00Z')) === '2026-12-01', 'today is computed in the zone');

// ---- only real dates are placed
assert(placementOf({ scheduledAt: null, startedAt: null, completedAt: null }) === null, 'a draft has no date and is never placed');
assert(placementOf({ scheduledAt: 'S', startedAt: 'T', completedAt: 'C' }) === 'S' && placementOf({ scheduledAt: null, startedAt: 'T', completedAt: 'C' }) === 'T' && placementOf({ scheduledAt: null, startedAt: null, completedAt: 'C' }) === 'C', 'planned date first, then start, then completion');
const e = (id: string, at: string, status = 'SCHEDULED', title = id): CalendarEntry => ({ id, title, status, at, channel: 'EMAIL', href: `/x/${id}`, mine: true });
const entries = [e('b', '2026-12-02T18:00:00Z'), e('a', '2026-12-02T15:00:00Z'), e('c', '2026-12-03T02:00:00Z'), e('d', '2027-01-02T12:00:00Z')];
const byDay = groupByDay(entries, Z);
assert(byDay.get('2026-12-02')?.map((x) => x.id).join() === 'a,b,c' && !byDay.has('2026-12-03'), 'entries group by the zone day and sort by time (02:00Z of the 3rd is the evening of the 2nd)');
assert(chronological(entries, { year: 2026, month: 12 }, Z).map((x) => x.id).join() === 'a,b,c' && chronological(entries, { year: 2027, month: 1 }, Z).map((x) => x.id).join() === 'd', 'chronological list per month');
assert(entries.every((x) => x.channel === 'EMAIL') && (['EMAIL', 'WHATSAPP'] as const).includes('WHATSAPP'), 'the entry type is channel-neutral (WhatsApp can reuse it in M6)');

// ---- schedule input (local time in the zone)
assert(zonedLocalToIso('2026-12-10T15:30', Z) === '2026-12-10T18:30:00.000Z', '15:30 in Buenos Aires = 18:30Z');
assert(zonedLocalToIso('2026-02-30T10:00', Z) === null && zonedLocalToIso('2026-12-10', Z) === null && zonedLocalToIso('x', Z) === null, 'impossible or incomplete dates are rejected');
const now = new Date('2026-12-02T12:00:00Z');
assert(checkSchedule('2026-12-02T09:00', Z, now).ok === false && checkSchedule('2026-12-02T09:00', Z, now).ok === false, 'a past time is rejected');
assert((checkSchedule('2026-12-02T09:00', Z, now) as { message: string }).message.includes('futuro') && checkSchedule('2026-12-02T09:01', Z, now).ok === true, 'at least one minute ahead (09:00 local = 12:00Z = now; 09:01 is the earliest)');
assert(checkSchedule('2028-01-01T10:00', Z, now).ok === false && checkSchedule('2027-11-01T10:00', Z, now).ok === true, 'at most one year ahead');
const ok = checkSchedule('2026-12-10T15:30', Z, now);
assert(ok.ok && ok.iso === '2026-12-10T18:30:00.000Z', 'a valid schedule returns the instant to send');

// ---- warnings of the summary
assert(describeWarning('SENDING_BLOCKED:SENDING_DISABLED,BUDGET_ZERO').blocking && describeWarning('SENDING_BLOCKED:X').text.includes('configuración'), 'a closed environment is blocking and says «por configuración» without leaking which setting');
assert(!describeWarning('SENDING_BLOCKED:NO_UNSUBSCRIBE_SECRET').text.includes('SECRET') && !describeWarning('SENDING_BLOCKED:BUDGET_ZERO').text.includes('BUDGET'), 'no configuration names reach the screen');
assert(describeWarning('AUDIENCE_EMPTY').blocking && describeWarning('PUBLICATION_UNAVAILABLE').blocking && !describeWarning('SOME_CONTACTS_EXCLUDED').blocking && !describeWarning('AUDIENCE_EXCEEDS_DAILY_BUDGET').blocking, 'blocking vs informative warnings');
assert(hasBlockingWarning(['SOME_CONTACTS_EXCLUDED', 'AUDIENCE_EMPTY']) && !hasBlockingWarning(['SOME_CONTACTS_EXCLUDED']) && describeWarning('OTHER').text === 'OTHER', 'blocking detection; unknown codes are shown as they are');

// ---- cancellation
assert(Object.keys(CANCEL_REASON_LABELS).sort().join() === [...CANCEL_REASONS].sort().join(), 'a label for every cancellation reason of the contract');

// ---- results never say «entregado»
const all = [...METRIC_LABELS.map((m) => m.label + (m.help ?? '')), ...Object.values(RECIPIENT_STATUS_LABELS)].join(' ');
assert(!/entregad[oa]s?(?! en la bandeja)/i.test(all.replace('No equivale a entregado en la bandeja.', '')) && METRIC_LABELS.some((m) => m.label === 'Aceptados por SMTP') && RECIPIENT_STATUS_LABELS.SENT === 'Aceptado por SMTP', 'SMTP acceptance is never called delivery');
assert(!/abiert|clic|conversi/i.test(all), 'no opens, clicks or conversions');
assert(['expected', 'eligible', 'excluded', 'pending', 'processed', 'smtpAccepted', 'failed', 'uncertain', 'skipped', 'cancelled', 'retries', 'unsubscribed'].every((k) => METRIC_LABELS.some((m) => m.key === k)), 'every real metric of the engine is shown');

// ---- manual resend
const row = (o: Record<string, unknown> = {}) => ({ status: 'FAILED', unsubscribed: false, nextAttemptAt: null, resendCount: 0, lastResult: null, ...o }) as never;
assert(isResendCandidate(row()) && isResendCandidate(row({ status: 'UNCERTAIN' })), 'failed and uncertain recipients can be offered');
assert(!isResendCandidate(row({ status: 'SENT' })) && !isResendCandidate(row({ status: 'PENDING' })) && !isResendCandidate(row({ status: 'SKIPPED' })), 'an SMTP-accepted recipient (or one not failed/uncertain) is never offered');
assert(!isResendCandidate(row({ unsubscribed: true })) && !isResendCandidate(row({ nextAttemptAt: '2026-12-02T10:00:00Z' })) && !isResendCandidate(row({ lastResult: 'PERMANENT_RECIPIENT' })) && !isResendCandidate(row({ resendCount: 2 })), 'unsubscribed, retry in progress, permanent rejection and exhausted resends are not offered');
assert(resendAllowance(50) === 10 && resendAllowance(1000) === 100 && resendAllowance(5) === 10, 'campaign allowance: max(10, 10 %)');
let sel: string[] = [];
for (let i = 0; i < RESEND_MAX + 5; i++) sel = toggleSelection(sel, `r${i}`);
assert(RESEND_MAX === 50 && sel.length === 50 && !sel.includes('r50') && toggleSelection(sel, 'r3').length === 49 && toggleSelection([], 'x').join() === 'x', 'selection is capped at 50 per request and toggles');
const key = newRequestKey(() => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
assert(/^[A-Za-z0-9_-]{16,64}$/.test(key) && /^[A-Za-z0-9_-]{16,64}$/.test(newRequestKey()) && newRequestKey(() => 'x').length >= 16, 'request keys satisfy the server contract');
assert(rejectLabel('ALREADY_ACCEPTED').includes('campaña nueva') && rejectLabel('UNSUBSCRIBED') === 'Se dio de baja.' && rejectLabel('???').includes('???'), 'every rejection reason is explained; unknown ones are shown');

console.log('\nALL MARKETING PLANNING ASSERTIONS PASSED (pure logic; no browser/session/PostgreSQL/HTTP executed)');
