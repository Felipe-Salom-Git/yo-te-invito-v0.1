/**
 * M5.1 — Unit assertions (pure logic; no React, DB, HTTP or browser) of the campaigns screens: status labels vs the backend lifecycle,
 * action permissions (MARKETING owns, ADMIN supervises), list state in the URL, time zone dates.
 * Run: pnpm --filter api run test:web-marketing-campaigns
 */
import { MARKETING_CAMPAIGN_STATUSES } from '@yo-te-invito/shared';
import {
  CAMPAIGN_STATUS_HELP,
  CAMPAIGN_STATUS_LABELS,
  CAMPAIGN_STATUS_TONE,
  DEFAULT_LIST_STATE,
  addDays,
  campaignActions,
  campaignDateLabel,
  formatInZone,
  hasActiveListFilters,
  listQueryOf,
  listStateToParams,
  parseListParams,
  startOfZonedDay,
  zoneOffsetMinutes,
} from './campaignsView';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const ZONE = 'America/Argentina/Buenos_Aires';

// ---- statuses are exactly the backend's (the UI never invents one)
assert(
  Object.keys(CAMPAIGN_STATUS_LABELS).sort().join() === [...MARKETING_CAMPAIGN_STATUSES].sort().join() &&
    Object.keys(CAMPAIGN_STATUS_TONE).sort().join() === [...MARKETING_CAMPAIGN_STATUSES].sort().join() &&
    Object.keys(CAMPAIGN_STATUS_HELP).sort().join() === [...MARKETING_CAMPAIGN_STATUSES].sort().join(),
  'labels, tones and help cover exactly the backend statuses',
);
assert(CAMPAIGN_STATUS_LABELS.PARTIAL === 'Parcial' && CAMPAIGN_STATUS_LABELS.SCHEDULE_MISSED === 'Programación vencida' && !Object.values(CAMPAIGN_STATUS_LABELS).some((l) => /entregad/i.test(l)), 'labels are coherent and never say «entregada»');
assert(!Object.values(CAMPAIGN_STATUS_HELP).some((h) => /entregad|abiert|clic/i.test(h)), 'status help never claims delivery, opens or clicks');

// ---- permissions of the UI (the server enforces them again)
const c = (status: any, mine = true) => ({ status, mine });
const m = (s: any, mine = true) => campaignActions('MARKETING', c(s, mine));
assert(m('DRAFT').canEdit && m('DRAFT').canConfirm && m('DRAFT').canCancel && !m('DRAFT').canStop && !m('DRAFT').canArchive, 'owner draft: edit, confirm, cancel');
assert(m('SCHEDULED').canEdit && m('SCHEDULED').canReopen && m('SCHEDULED').canCancel && !m('SCHEDULED').canConfirm, 'owner scheduled: edit (invalidates), reopen, cancel');
assert(m('SCHEDULE_MISSED').canReopen && m('SCHEDULE_MISSED').canEdit && m('SCHEDULE_MISSED').canCancel, 'missed schedule: review and reschedule');
assert(!m('SENDING').canEdit && m('SENDING').canCancel && m('SENDING').canResend && !m('PREPARING').canEdit && m('PREPARING').canCancel, 'running: cannot edit, can request cancellation');
assert(m('COMPLETED').canArchive && m('COMPLETED').canResend && m('PARTIAL').canResend && m('FAILED').canResend && !m('COMPLETED').canCancel && !m('CANCELLED').canResend && m('CANCELLED').canArchive, 'finished: archive; resend only where something was processed');
assert(!m('DRAFT', false).canEdit && !m('DRAFT', false).canCancel && !m('COMPLETED', false).canResend && m('DRAFT', false).canDuplicate, 'a teammate\'s campaign: read and duplicate only');
const a = (s: any) => campaignActions('ADMIN', c(s, false));
assert(['DRAFT', 'SCHEDULED', 'SENDING', 'COMPLETED'].every((s) => a(s).readOnly && !a(s).canEdit && !a(s).canConfirm && !a(s).canCancel && !a(s).canDuplicate && !a(s).canReopen && !a(s).canArchive && !a(s).canResend), 'ADMIN: no authoring action in any status');
assert(a('SCHEDULED').canStop && a('PREPARING').canStop && a('SENDING').canStop && !a('DRAFT').canStop && !a('COMPLETED').canStop, 'ADMIN may stop scheduled or running campaigns only');
assert(!campaignActions('ADMIN', c('DRAFT', true)).canEdit, 'even «mine» does not turn ADMIN into a writer');

// ---- list state in the URL
const p = parseListParams(new URLSearchParams('status=SENDING&q=verano&owner=mine&from=2026-12-01&to=2026-12-31&sort=name&dir=asc&page=3'));
assert(p.status === 'SENDING' && p.q === 'verano' && p.owner === 'mine' && p.scheduledFrom === '2026-12-01' && p.sort === 'name' && p.direction === 'asc' && p.page === 3, 'parses every filter');
const bad = parseListParams(new URLSearchParams('status=HACKED&sort=createdByUserId&page=-4&from=ayer&owner=all&dir=up&q=' + 'x'.repeat(200)));
assert(bad.status === null && bad.sort === 'createdAt' && bad.page === 1 && bad.scheduledFrom === '' && bad.owner === 'all' && bad.direction === 'desc' && bad.q.length === 80, 'tampered parameters fall back to safe defaults');
assert(listStateToParams(DEFAULT_LIST_STATE).toString() === '' && listStateToParams(p).toString() === 'status=SENDING&q=verano&owner=mine&from=2026-12-01&to=2026-12-31&sort=name&dir=asc&page=3', 'only non-default values reach the URL (round trip)');
assert(!hasActiveListFilters(DEFAULT_LIST_STATE) && hasActiveListFilters({ ...DEFAULT_LIST_STATE, q: 'x' }), 'active filters detection');

// ---- time zone (Buenos Aires is UTC-3, no DST)
assert(zoneOffsetMinutes(ZONE, new Date('2026-12-02T12:00:00Z')) === -180, 'Buenos Aires offset is -03:00');
assert(startOfZonedDay('2026-12-02', ZONE) === '2026-12-02T03:00:00.000Z', 'start of a day in Buenos Aires = 03:00Z');
assert(addDays('2026-12-31', 1) === '2027-01-01' && addDays('2026-03-01', -1) === '2026-02-28', 'calendar date arithmetic');
const q = listQueryOf({ ...DEFAULT_LIST_STATE, scheduledFrom: '2026-12-01', scheduledTo: '2026-12-31', owner: 'mine', q: ' playa ' }, ZONE);
assert(q.scheduledFrom === '2026-12-01T03:00:00.000Z' && q.scheduledTo === '2027-01-01T03:00:00.000Z' && q.owner === 'mine' && q.q === 'playa' && q.limit === 20, '«to» is inclusive (start of the next day) and filters map to the API query');
assert(listQueryOf(DEFAULT_LIST_STATE, ZONE).owner === undefined && listQueryOf(DEFAULT_LIST_STATE, ZONE).status === undefined, 'defaults send nothing extra');
assert(formatInZone('2026-12-02T18:30:00Z', ZONE).includes('15:30') && formatInZone(null, ZONE) === '—' && formatInZone('basura', ZONE) === '—', 'dates render in the campaign zone; bad input is a dash');
assert(formatInZone('2026-12-02T18:30:00Z', 'No/Zone').length > 0, 'an invalid zone never throws');

// ---- only real dates
const base = { timezone: ZONE, scheduledAt: null, startedAt: null, completedAt: null };
assert(campaignDateLabel({ ...base, status: 'DRAFT' }) === 'Sin fecha de envío', 'a draft has no invented date');
assert(campaignDateLabel({ ...base, status: 'SCHEDULED', scheduledAt: '2026-12-10T15:00:00Z' }).startsWith('Programada para') && campaignDateLabel({ ...base, status: 'SCHEDULE_MISSED', scheduledAt: '2026-12-10T15:00:00Z' }).startsWith('Estaba programada'), 'scheduled / missed wording');
assert(campaignDateLabel({ ...base, status: 'COMPLETED', scheduledAt: '2026-12-10T15:00:00Z', startedAt: '2026-12-10T15:01:00Z', completedAt: '2026-12-10T15:20:00Z' }).startsWith('Finalizó'), 'finished campaigns show the completion date');

// ---------------------------------------------------------------- M5.3: commercial objective (D-MKT-71)
import { MARKETING_CAMPAIGN_OBJECTIVES } from '@yo-te-invito/shared';
import { OBJECTIVE_FILTER_OPTIONS, OBJECTIVE_LABELS, OBJECTIVE_OPTIONS, UNCLASSIFIED_LABEL, objectiveLabel, parseObjectiveFilter } from './campaignsView';
assert(MARKETING_CAMPAIGN_OBJECTIVES.every((o) => OBJECTIVE_LABELS[o].length > 0) && Object.keys(OBJECTIVE_LABELS).length === MARKETING_CAMPAIGN_OBJECTIVES.length, 'every approved objective has a Spanish label (and none is invented)');
assert(OBJECTIVE_LABELS.CAPTACION === 'Captación' && OBJECTIVE_LABELS.REACTIVACION === 'Reactivación' && OBJECTIVE_LABELS.PROMOCION === 'Promoción', 'labels of the approved values');
assert(objectiveLabel(null) === 'Sin clasificar' && objectiveLabel(undefined) === UNCLASSIFIED_LABEL, 'a campaign without objective is shown as «Sin clasificar» (never inferred)');
assert(OBJECTIVE_OPTIONS[0].value === '' && OBJECTIVE_OPTIONS.length === 7, 'the selector starts at «Sin clasificar» and offers the six objectives');
assert(OBJECTIVE_FILTER_OPTIONS[0].label === 'Todos' && OBJECTIVE_FILTER_OPTIONS[OBJECTIVE_FILTER_OPTIONS.length - 1].value === 'NONE', 'the filter offers «Todos» and «Sin clasificar» (NONE)');
assert(parseObjectiveFilter('CAPTACION') === 'CAPTACION' && parseObjectiveFilter('NONE') === 'NONE' && parseObjectiveFilter('HACKED') === null && parseObjectiveFilter('') === null, 'an unknown objective in the URL is dropped');
{
  const st = parseListParams(new URLSearchParams('objective=CAPTACION&status=DRAFT'));
  assert(st.objective === 'CAPTACION' && listStateToParams(st).get('objective') === 'CAPTACION', 'the objective filter round-trips through the URL');
  assert(listQueryOf(st, ZONE).objective === 'CAPTACION' && listQueryOf({ ...st, objective: 'NONE' }, ZONE).objective === 'NONE' && listQueryOf({ ...st, objective: null }, ZONE).objective === undefined, 'the objective reaches the API query only when chosen');
  assert(hasActiveListFilters(st) && !hasActiveListFilters(DEFAULT_LIST_STATE) && !listStateToParams(DEFAULT_LIST_STATE).has('objective'), 'the objective counts as an active filter and the default writes nothing');
}

console.log('\nALL MARKETING CAMPAIGNS VIEW ASSERTIONS PASSED (pure logic; no browser/session/PostgreSQL/HTTP executed)');
