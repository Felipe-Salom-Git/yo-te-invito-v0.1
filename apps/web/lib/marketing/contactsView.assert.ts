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

console.log('\nALL MARKETING CONTACTS UI ASSERTIONS PASSED (pure logic + source scan; no browser/session/PostgreSQL/HTTP executed)');
