/**
 * M4-S3 — Unit assertions (pure logic + source scan; no React rendering, no browser, no HTTP) for the Marketing contacts UI.
 * NOT covered here (needs a browser / real session / migrated PostgreSQL): rendering, responsive layout, real API answers.
 * Those stay «NO EJECUTADO» (docs/audits/M4_QA_STAGING_CHECKLIST.md).
 *
 * Run: pnpm --filter api run test:web-marketing-contacts
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ELIGIBILITY_REASONS, CONSENT_DISPLAY_STATUSES } from '@yo-te-invito/shared';
import {
  CONSENT_STATUS_LABELS,
  ELIGIBILITY_REASON_LABELS,
  accountLabel,
  contactsStateToParams,
  contactsStateToQuery,
  formatCalendarDate,
  hasActiveFilters,
  parseContactsSearchParams,
  sourceLabel,
} from './contactsView';
import { draftToFilters } from '../../components/marketing/contacts/ContactsFilterBar';
import { MARKETING_NAV_GROUPS } from './marketingNavConfig';
import { calendarDaysBefore, contactsHrefForFilters, creatorLabel, describeFilters, indicatorText, recipientsHrefForSegment } from './segmentsView';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

// ---- labels cover every code the backend can send
assert(ELIGIBILITY_REASONS.every((r) => ELIGIBILITY_REASON_LABELS[r]?.length > 3), 'every eligibility reason has a Spanish label');
assert(CONSENT_DISPLAY_STATUSES.every((s) => CONSENT_STATUS_LABELS[s]?.length > 3), 'every consent status has a Spanish label');
assert(CONSENT_STATUS_LABELS.LEGACY_UNVERIFIED.includes('heredada') && CONSENT_STATUS_LABELS.SUPPRESSED.includes('Supresión'), 'legacy and suppression are told apart from plain «no consent»');
assert(accountLabel(true) === 'Usuario registrado' && accountLabel(false) === 'Contacto sin cuenta', 'account vs. no-account labels');
assert(sourceLabel(null) === 'Sin dato' && sourceLabel(undefined) === 'Sin dato', 'a contact without interactions has NO source («Sin dato»), never an invented one');
assert(sourceLabel('ACCOUNT') !== 'ACCOUNT' && sourceLabel('SOME_NEW_CHANNEL') === 'Some new channel', 'known sources are named; unknown ones are shown prettified, not hidden');
assert(formatCalendarDate('1990-05-10') === '10/05/1990' && formatCalendarDate(null) === '—' && formatCalendarDate('garbage') === '—', 'calendar dates are formatted without a timezone shift');

// ---- URL state
{
  const empty = parseContactsSearchParams(new URLSearchParams(''));
  assert(!hasActiveFilters(empty.filters) && empty.paging.page === 1 && empty.paging.limit === 25 && empty.paging.sort === 'createdAt', 'an empty URL gives the default view');
  const s = parseContactsSearchParams(new URLSearchParams('name=Ana&ageMin=18&eligibleEmail=true&consentChannel=EMAIL&consentStatus=GRANTED&page=2&sort=fullName&direction=asc'));
  assert(s.filters.name === 'Ana' && s.filters.ageMin === 18 && s.filters.eligibleEmail === true && s.paging.page === 2 && s.paging.sort === 'fullName', 'filters and paging are read from the URL');
  const round = contactsStateToParams(s).toString();
  const again = parseContactsSearchParams(new URLSearchParams(round));
  assert(JSON.stringify(again) === JSON.stringify(s), 'URL state round-trips');
  assert(!contactsStateToParams(empty).toString(), 'defaults are omitted from the URL');
  const hostile = parseContactsSearchParams(new URLSearchParams('tenantId=t2&name=Ana&limit=9999&ageMin=abc&sort=password&page=-3&foo=bar'));
  assert(hostile.filters.name === 'Ana' && !('tenantId' in hostile.filters) && !('foo' in hostile.filters), 'unknown keys (tenantId included) are dropped, valid ones are kept');
  assert(hostile.paging.limit === 25 && hostile.paging.sort === 'createdAt' && hostile.paging.page === 1 && hostile.filters.ageMin === undefined, 'invalid values fall back to defaults instead of being sent to the server');
  const q = contactsStateToQuery(s);
  assert(!('tenantId' in q) && Object.values(q).every((v) => ['string', 'number', 'boolean'].includes(typeof v)), 'the API query is a flat record with no tenant');
}

// ---- filter form
{
  const ok = draftToFilters({ name: ' Ana ', phone: '54 9 11', consentStatus: 'REVOKED' });
  assert(ok.errors.length === 0 && ok.filters.name === 'Ana' && ok.filters.consentChannel === 'EMAIL' && ok.filters.phone === '+54911', 'the form validates with the shared Zod contract (consent status always asks for EMAIL)');
  assert(draftToFilters({ ageMin: '40', ageMax: '20' }).errors.length > 0 && draftToFilters({ email: 'ab' }).errors.length > 0, 'invalid ranges and too-short searches are reported before any request');
  assert(Object.keys(draftToFilters({ name: '   ' }).filters).length === 0, 'blank fields are ignored');
}

// ---- navigation
{
  const items = MARKETING_NAV_GROUPS.flatMap((g) => g.items);
  assert(items.find((i) => i.id === 'contacts-base')?.href === '/marketing/contactos', 'the contacts base is linked from the Marketing navigation');
  assert(items.filter((i) => i.soon).every((i) => i.href === undefined), 'unavailable sections keep having no link');
}

// ---- source scan of the UI: no business rules, no network, no export
{
  const root = path.join(__dirname, '..', '..');
  const dir = path.join(root, 'components', 'marketing', 'contacts');
  const files = [
    ...fs.readdirSync(dir).map((f) => path.join(dir, f)),
    path.join(root, 'lib', 'marketing', 'contactsView.ts'),
    path.join(root, 'app', '(marketing)', 'marketing', 'contactos', 'page.tsx'),
    path.join(root, 'app', '(marketing)', 'marketing', 'contactos', '[id]', 'page.tsx'),
  ];
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const f of files) {
    const src = strip(fs.readFileSync(f, 'utf8'));
    const name = path.relative(root, f).replace(/\\/g, '/');
    assert(!/\bfetch\(|localStorage|sessionStorage|XMLHttpRequest/.test(src), `${name}: no direct network or browser storage (repositories only)`);
    assert(!/evaluateCommercialEligibility|deriveEffectiveConsent|deriveConsentDisplayStatus|calculateAge|MIN_COMMERCIAL_AGE|birthDateBoundsForAgeRange/.test(src), `${name}: no eligibility, consent or age rule in the frontend`);
    assert(!/createObjectURL|new Blob\(|text\/csv|\.csv|\.xlsx|download=|navigator\.clipboard/.test(src), `${name}: no download, export or clipboard mechanism`);
    assert(!/dangerouslySetInnerHTML/.test(src), `${name}: no raw HTML injection`);
    assert(!/method:\s*['"](POST|PUT|PATCH|DELETE)/i.test(src) && !/useMutation/.test(src), `${name}: read-only (no mutation)`);
  }
  const detail = strip(fs.readFileSync(path.join(dir, 'ContactDetailClient.tsx'), 'utf8'));
  assert(/refetchOnWindowFocus: false/.test(strip(fs.readFileSync(path.join(root, 'lib', 'query', 'marketing.ts'), 'utf8'))) && /useMarketingContact\(/.test(detail), 'the audited detail is not refetched on focus');
}

// ---- M4-S4: segments, recipients and dashboard (pure logic)
{
  assert(describeFilters({ account: 'REGISTERED', eligibleEmail: true, ageMin: 18 }).join('|') === 'Edad 18–120|Usuarios registrados|Elegible para Email', 'filters are described in Spanish');
  assert(indicatorText({ status: 'OK', value: 0 }).text === '0' && indicatorText({ status: 'OK', value: 0 }).ok, 'a real zero is shown as 0');
  const nc = indicatorText({ status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: 5000 });
  assert(!nc.ok && !/^\d/.test(nc.text) && nc.text.includes('No calculable'), 'a calculation that could not be completed is NEVER shown as a number');
  assert(!indicatorText({ status: 'UNAVAILABLE', reason: 'x' }).ok, 'unavailable indicators are shown as unavailable');
  assert(recipientsHrefForSegment('a b') === '/marketing/destinatarios?segmentId=a%20b', 'the recipients link of a segment carries only its id (never its filters or any contact data)');
  assert(contactsHrefForFilters({ account: 'REGISTERED' }) === '/marketing/contactos?account=REGISTERED' && contactsHrefForFilters(null) === '/marketing/contactos', 'segment filters open the contacts base');
  assert(calendarDaysBefore('2026-12-02T15:00:00Z', 30) === '2026-11-02', 'the «last 30 days» link uses the Argentina calendar');
  assert(creatorLabel({ role: 'MARKETING', name: null, isYou: false }).includes('ya no existe') && creatorLabel({ role: 'ADMIN', name: 'Ana', isYou: false }) === 'Ana (administrador)', 'the creator label survives a deleted account');
  const items = MARKETING_NAV_GROUPS.flatMap((g) => g.items);
  assert(items.find((i) => i.id === 'segmentation')?.href === '/marketing/segmentos' && items.find((i) => i.id === 'lists')?.href === '/marketing/destinatarios', 'segments and recipients are linked from the navigation');
}

// ---- M4-S4: source scan of the segments, recipients and dashboard UI
{
  const root = path.join(__dirname, '..', '..');
  const dir = path.join(root, 'components', 'marketing');
  const files = [
    ...fs.readdirSync(path.join(dir, 'segments')).map((f) => path.join(dir, 'segments', f)),
    path.join(dir, 'MarketingDashboard.tsx'),
    path.join(root, 'lib', 'marketing', 'segmentsView.ts'),
    path.join(root, 'app', '(marketing)', 'marketing', 'segmentos', 'page.tsx'),
    path.join(root, 'app', '(marketing)', 'marketing', 'destinatarios', 'page.tsx'),
  ];
  const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const f of files) {
    const src = strip(fs.readFileSync(f, 'utf8'));
    const name = path.relative(root, f).split(path.sep).join('/');
    assert(!/\bfetch\(|localStorage|sessionStorage|XMLHttpRequest/.test(src), `${name}: no direct network or browser storage`);
    assert(!/evaluateCommercialEligibility|deriveEffectiveConsent|deriveConsentDisplayStatus|calculateAge|MIN_COMMERCIAL_AGE|birthDateBoundsForAgeRange/.test(src), `${name}: no eligibility, consent or age rule in the frontend`);
    assert(!/createObjectURL|new Blob\(|text\/csv|\.csv|\.xlsx|download=|navigator\.clipboard|window\.print|mailto:/.test(src), `${name}: no download, export, copy, print or mail mechanism`);
    assert(!/dangerouslySetInnerHTML/.test(src), `${name}: no raw HTML injection`);
  }
  const rec = strip(fs.readFileSync(path.join(dir, 'segments', 'RecipientsPageClient.tsx'), 'utf8'));
  assert(/requested && hasSource/.test(rec) && /setRequested\(true\)/.test(rec), 'recipients are loaded only after an explicit click (every read is audited and charged to the quota)');
  assert(!/Enviar|Exportar|Descargar|Copiar/.test(rec.replace(/no se puede descargar ni exportar/gi, '')), 'the recipients view offers no send, export, download or copy action');
  const q = strip(fs.readFileSync(path.join(root, 'lib', 'query', 'marketing.ts'), 'utf8'));
  const recipientsHook = q.slice(q.indexOf('export function useMarketingRecipients'), q.indexOf('export function useMarketingSegments'));
  assert(/refetchOnWindowFocus: false/.test(recipientsHook) && /refetchOnMount: false/.test(recipientsHook) && /refetchOnReconnect: false/.test(recipientsHook), 'the recipients query is never refetched automatically');
  const keys = fs.readFileSync(path.join(root, 'lib', 'query', 'keys.ts'), 'utf8');
  assert(/recipients: \(userId: string/.test(keys) && /segments: \(userId: string/.test(keys) && /stats: \(userId: string/.test(keys), 'cached Marketing data is keyed by user (never shown to another account)');
}

// ---------------------------------------------------------------- M5.3: population, confirmation and declared source (D-MKT-72…74)
import { CONTACT_ACQUISITION_SOURCES, CONTACT_CONFIRMATION_FILTERS, CONTACT_POPULATION_FILTERS } from '@yo-te-invito/shared';
import { CONFIRMATION_LABELS, DECLARED_SOURCE_LABELS, POPULATION_FILTER_OPTIONS, POPULATION_LABELS } from './contactsView';
assert(CONTACT_POPULATION_FILTERS.every((p) => POPULATION_LABELS[p]) && POPULATION_FILTER_OPTIONS.length === CONTACT_POPULATION_FILTERS.length, 'every population has a label and a filter option');
assert(CONTACT_CONFIRMATION_FILTERS.every((c) => CONFIRMATION_LABELS[c]), 'every confirmation state has a label');
assert(CONTACT_ACQUISITION_SOURCES.every((s) => DECLARED_SOURCE_LABELS[s]), 'every declared source has a label');
assert(CONFIRMATION_LABELS.EXPIRED === 'Solicitud vencida' && CONFIRMATION_LABELS.PENDING === 'Confirmación pendiente' && CONFIRMATION_LABELS.CONFIRMED === 'Confirmado por el titular', 'a live request, an expired one and a confirmation are told apart');
{
  const st = parseContactsSearchParams(new URLSearchParams('population=EXTERNAL&confirmation=PENDING&declaredSource=IN_PERSON'));
  assert(st.filters.population === 'EXTERNAL' && st.filters.confirmation === 'PENDING' && st.filters.declaredSource === 'IN_PERSON', 'the new filters are read from the URL');
  const bad = parseContactsSearchParams(new URLSearchParams('population=EVERYONE&confirmation=MAYBE&declaredSource=x%40y.com&city=Mendoza'));
  assert(bad.filters.population === undefined && bad.filters.confirmation === undefined && bad.filters.declaredSource === undefined && bad.filters.city === 'Mendoza', 'unknown values are dropped and the valid filter survives');
  assert(contactsStateToParams({ filters: st.filters }).get('population') === 'EXTERNAL', 'the new filters are written back to the URL');
  const d = describeFilters(st.filters);
  assert(d.includes('Contactos externos (sin cuenta)') && d.includes('Confirmación pendiente') && d.includes('Fuente declarada: En persona'), 'a segment or an audience describes the new criteria in Spanish');
  const form = draftToFilters({ population: 'CONVERTED', confirmation: 'CONFIRMED' });
  assert(form.errors.length === 0 && form.filters.population === 'CONVERTED', 'the filter form validates with the shared contract');
  assert(draftToFilters({ population: 'EXTERNAL', account: 'REGISTERED' }).errors.length > 0, 'a contradictory combination is rejected by the form');
}

console.log('\nALL MARKETING CONTACTS UI ASSERTIONS PASSED (pure logic + source scan; no browser/session/PostgreSQL/HTTP executed)');
