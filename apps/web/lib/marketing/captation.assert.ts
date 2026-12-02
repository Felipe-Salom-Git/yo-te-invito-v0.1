/**
 * M5.2-S4 — Assertions of the captation portal: pure logic (file pre-check, mapping, evidence reference, confirmation gate, labels) and a
 * scan of the UI sources (no direct network or storage, no export, no consent writing, the file only in memory and sent again at the
 * confirmation, ADMIN/MARKETING affordances). No React rendering, no browser (NO EJECUTADO).
 * Run: pnpm --filter api run test:web-marketing-captation
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CONTACT_ACQUISITION_SOURCES, CONTACT_EVIDENCE_KINDS, IMPORT_DEFAULT_MAX_BYTES, type ImportPreviewView } from '@yo-te-invito/shared';
import {
  BASIS_LABELS,
  COUNT_ROWS,
  DECLARABLE_SOURCE_OPTIONS,
  EVIDENCE_KIND_LABELS,
  FILE_PROBLEM_MESSAGES,
  IMPORT_BASIS_OPTIONS,
  IMPORT_STATUS_LABELS,
  ISSUE_LABELS,
  MANUAL_OUTCOME_MESSAGES,
  REVIEW_LABELS,
  SKIP_LABELS,
  SOURCE_LABELS,
  canOfferCorrection,
  captationErrorMessage,
  confirmGate,
  importHeadline,
  importProblemCount,
  mappingToSelection,
  newSubmissionKey,
  precheckFile,
  provenanceFromDraft,
  selectionToMapping,
} from './captation';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

// ---- file pre-check (early feedback only)
assert(precheckFile(null) === 'NO_FILE' && precheckFile({ name: 'a.csv', size: 0 }) === 'EMPTY', 'no file / empty file are reported');
assert(precheckFile({ name: 'a.csv', size: 10 }) === null && precheckFile({ name: 'A.XLSX', size: 10 }) === null, 'csv and xlsx pass the pre-check');
for (const n of ['a.xls', 'a.xlsm', 'a.zip', 'a.txt', 'a.csv.exe', 'a']) assert(precheckFile({ name: n, size: 10 }) === 'FORMAT', `«${n}» is refused before uploading`);
assert(precheckFile({ name: 'a.csv', size: 6 * 1024 * 1024 }) === 'SIZE' && precheckFile({ name: 'a.csv', size: IMPORT_DEFAULT_MAX_BYTES }) === null, 'only the hard ceiling is pre-checked (the operator limit is the server\'s)');
assert(Object.values(FILE_PROBLEM_MESSAGES).every((m) => m.length > 10), 'every file problem has a message');

// ---- mapping
const ok = selectionToMapping({ email: '0', firstName: '1', lastName: '2', phone: '', city: '4' });
assert(ok.ok && JSON.stringify(ok.mapping) === JSON.stringify({ email: 0, firstName: 1, lastName: 2, city: 4 }), 'the selection becomes a strict mapping (blank = not used)');
assert(!selectionToMapping({ firstName: '1' }).ok, 'the email column is mandatory');
assert(!selectionToMapping({ email: '0', phone: '0' }).ok, 'a column cannot feed two fields');
assert(!selectionToMapping({ email: '0', fullName: '1', firstName: '2' }).ok, 'full name and first/last name are exclusive');
assert(!selectionToMapping({ email: 'x' }).ok && !selectionToMapping({ email: '-1' }).ok, 'a malformed column is rejected');
assert(JSON.stringify(mappingToSelection({ email: 0, city: 3 })) === JSON.stringify({ email: '0', city: '3' }), 'the server suggestion is shown as a selection');

// ---- provenance and evidence
assert(!provenanceFromDraft('', { basis: 'NO_COMMUNICATION_BASIS', kind: '', reference: '', date: '' }).ok, 'a source is required');
const noBasis = provenanceFromDraft('IN_PERSON', { basis: 'NO_COMMUNICATION_BASIS', kind: 'SIGNUP_FORM_RECORD', reference: 'x', date: '2026-01-01' });
assert(noBasis.ok && !('evidenceKind' in noBasis.provenance), 'without a claim, no evidence is sent');
assert(!provenanceFromDraft('WEB_FORM', { basis: 'PRIOR_REQUEST_EVIDENCED', kind: '', reference: 'a', date: '2026-01-01' }).ok, 'a prior-request claim needs the evidence kind');
assert(!provenanceFromDraft('WEB_FORM', { basis: 'PRIOR_REQUEST_EVIDENCED', kind: 'SIGNUP_FORM_RECORD', reference: 'ana@example.com pidió', date: '2026-01-01' }).ok, 'the reference is a code: no free text or addresses');
assert(!provenanceFromDraft('WEB_FORM', { basis: 'PRIOR_REQUEST_EVIDENCED', kind: 'SIGNUP_FORM_RECORD', reference: 'form-1', date: '' }).ok, 'the evidence date is required');
const full = provenanceFromDraft('WEB_FORM', { basis: 'PRIOR_REQUEST_EVIDENCED', kind: 'SIGNUP_FORM_RECORD', reference: ' form-2026-03 ', date: '2026-03-01' });
assert(full.ok && full.provenance.evidenceRef === 'form-2026-03' && full.provenance.captureBasis === 'PRIOR_REQUEST_EVIDENCED', 'a structured evidence reference is built');
assert(!IMPORT_BASIS_OPTIONS.some((o) => (o.value as string) === 'SUBJECT_REQUEST') && !DECLARABLE_SOURCE_OPTIONS.some((o) => (o.value as string) === 'PUBLIC_SIGNUP'), '«the holder asked» and the public-signup source are never offered to an employee');

// ---- confirmation gate and honesty
const counts = { totalRows: 10, created: 6, matched: 1, duplicateInFile: 1, invalid: 1, conflict: 0, suppressed: 1, skipped: 0 };
const preview = (over: Partial<ImportPreviewView>): ImportPreviewView => ({ stage: 'PREVIEW', format: 'CSV', totalRows: 10, headers: [], suggestedMapping: {}, counts, issues: [], issuesTruncated: false, clean: false, ...over });
assert(!confirmGate(null).canConfirm && !confirmGate(preview({ stage: 'NEEDS_MAPPING', counts: null })).canConfirm, 'nothing can be confirmed before the preview');
assert(confirmGate(preview({})).canConfirm && confirmGate(preview({})).needsAcknowledgement, 'a preview with problems needs an explicit acknowledgement');
assert(!confirmGate(preview({ clean: true })).needsAcknowledgement, 'a clean preview needs none');
assert(!confirmGate(preview({ counts: { ...counts, created: 0, matched: 0 } })).canConfirm, 'a file with nothing to incorporate cannot be confirmed');
assert(importProblemCount(counts) === 3 && COUNT_ROWS.filter((r) => r.problem).map((r) => r.key).join() === 'duplicateInFile,invalid,conflict,suppressed,skipped', 'the problem rows are the not-incorporated ones');
const partial = importHeadline({ status: 'PARTIAL', counts, complete: false });
assert(/parcial/i.test(partial) && /no es una importación completa/i.test(partial), 'a partial import is never described as successful');
assert(/completa/i.test(importHeadline({ status: 'COMPLETED', counts: { ...counts, duplicateInFile: 0, invalid: 0, suppressed: 0 }, complete: true })), 'a complete import says so');
assert(/interrumpi/i.test(importHeadline({ status: 'FAILED', counts, complete: false })), 'an interrupted import says how to resume');

// ---- labels cover every code the server can send
assert(CONTACT_ACQUISITION_SOURCES.every((s) => SOURCE_LABELS[s]) && CONTACT_EVIDENCE_KINDS.every((k) => EVIDENCE_KIND_LABELS[k]), 'every source and evidence kind has a label');
assert(Object.keys(IMPORT_STATUS_LABELS).length === 4 && Object.keys(REVIEW_LABELS).length === 4 && Object.keys(BASIS_LABELS).length === 3, 'statuses, reviews and bases are labelled');
assert(Object.keys(ISSUE_LABELS).length === 12 && Object.keys(SKIP_LABELS).length === 11, 'every issue and skip code has a label');
assert(Object.keys(MANUAL_OUTCOME_MESSAGES).length === 5 && /no puede recibir comunicaciones/i.test(MANUAL_OUTCOME_MESSAGES.CREATED), 'a created contact is explained as NOT yet able to receive communications');

// ---- contacts
assert(canOfferCorrection({ hasAccount: false, identities: [{ verified: false }] as never }) && !canOfferCorrection({ hasAccount: true, identities: [] }) && !canOfferCorrection({ hasAccount: false, identities: [{ verified: true }] as never }), 'the correction is offered only to external, unverified contacts (the server decides again)');
let n = 0;
const k1 = newSubmissionKey(() => `abcdefab-cdef-abcd-efab-${String(++n).padStart(12, '0')}`);
assert(/^[A-Za-z0-9]{16,48}$/.test(k1) && k1 !== newSubmissionKey(() => `abcdefab-cdef-abcd-efab-${String(++n).padStart(12, '0')}`), 'a submission key matches the server format and changes per submission');
assert(captationErrorMessage({ body: { message: 'Ese contacto ya no se puede corregir.' } }) === 'Ese contacto ya no se puede corregir.' && captationErrorMessage(new Error('x'), 'fallback') === 'fallback', 'the server\'s fixed messages are shown; nothing else leaks');

// ---- source scan of the UI
const root = join(__dirname, '..', '..');
const dir = join(root, 'components', 'marketing', 'captation');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sources = Object.fromEntries(readdirSync(dir).map((f) => [f, strip(readFileSync(join(dir, f), 'utf8'))]));
const all = Object.values(sources).join('\n');
assert(Object.keys(sources).length >= 6, 'the captation components exist');
assert(!/\bfetch\(|localStorage|sessionStorage|indexedDB|document\.cookie|console\./.test(all), 'no direct network, storage or console in the captation UI (repositories only)');
assert(!/FileReader|readAsText|readAsArrayBuffer|\.text\(\)|arrayBuffer\(\)/.test(all), 'the file is never read in the browser: it is only forwarded to the server');
assert(!/export(ar|ación)? (de )?contactos|exportContacts|\.csv\b.*(contacts|contactos)\b.*Blob/i.test(all.replace(/plantilla-contactos\.csv/g, '')), 'no export of the contact base');
assert(/Blob\(\[`\$\{IMPORT_TEMPLATE_HEADERS\.join/.test(sources['ImportWizard.tsx']) && !/contacts\.list|useMarketingContacts/.test(all), 'the only download is the static empty template (headers only)');
assert(!/grantConsent|GRANTED|otorgar consentimiento|marcar como suscripto|requestConsent|emailOptIn/i.test(all), 'the UI can neither grant nor claim consent');
assert(/confirmImport\.mutateAsync\(\{ file: file as File/.test(sources['ImportWizard.tsx']) && /validateImport\.mutateAsync\(\{ file: file as File/.test(sources['ImportWizard.tsx']), 'the file is sent again at the confirmation (the server re-validates)');
assert(/identity\.role !== 'MARKETING'/.test(sources['ImportWizard.tsx']), 'ADMIN does not get the import wizard (it supervises and reviews evidence)');
assert(/identity\.role === 'ADMIN' && d\.evidenceReviewStatus === 'PENDING'/.test(sources['ImportDetailClient.tsx']) && /identity\.role === 'MARKETING' && d\.captureBasis === 'PRIOR_REQUEST_EVIDENCED' && d\.evidenceReviewStatus === 'APPROVED'/.test(sources['ImportDetailClient.tsx']), 'evidence review is offered to ADMIN only; confirmation requests to MARKETING only and only after approval');
assert(/no es un consentimiento|No es un consentimiento/.test(sources['ImportDetailClient.tsx']) && /no le da consentimiento/.test(sources['NewContactClient.tsx']) && /no les da consentimiento/.test(sources['ImportWizard.tsx']), 'every entry point states that loading, importing or approving is not consent');
assert(/useRef\(newSubmissionKey\(\)\)/.test(sources['NewContactClient.tsx']) && /useRef\(newSubmissionKey\(\)\)/.test(sources['ContactCorrectionPanel.tsx']), 'forms use one idempotency key per submission');
assert(!/type="date"/.test(sources['NewContactClient.tsx']) && /declara el titular/.test(sources['NewContactClient.tsx']), 'the birth date is not collected: the holder declares it at confirmation');
const hooks = strip(readFileSync(join(root, 'lib', 'query', 'marketing-captation.ts'), 'utf8'));
assert((hooks.match(/retry: false/g) ?? []).length >= 8 && !/refetchInterval/.test(hooks), 'queries and mutations never retry (an upload is never replayed automatically)');
assert(/userId/.test(hooks) && !/marketingKeys\.contacts\(\s*'/.test(hooks), 'every cache key carries the user id');
const repo = strip(readFileSync(join(root, 'repositories', 'ApiRepository.ts'), 'utf8'));
assert(/postFormData\('\/marketing\/contact-imports\/validate'/.test(repo) && /postFormData\('\/marketing\/contact-imports\/confirm'/.test(repo), 'imports go through the repository as multipart');

// ---------------------------------------------------------------- M5.3-S3: captation indicators (D-MKT-76)
import { contactFiltersSchema } from '@yo-te-invito/shared';
import { CAMPAIGN_ATTRIBUTION_NOTE, PERIOD_OPTIONS, captationLinks, importTotalsLines, parsePeriod } from './captationStatsView';
{
  const links = captationLinks({ period: { days: 30, from: '2026-11-02' } });
  const parse = (href: string) => contactFiltersSchema.safeParse(Object.fromEntries(new URL(href, 'http://x').searchParams.entries()));
  assert(Object.values(links).every((h) => h.startsWith('/marketing/contactos?') && parse(h).success), 'every indicator links to the contacts list with filters the shared contract accepts');
  assert(links.pending.includes('confirmation=PENDING') && links.expired.includes('confirmation=EXPIRED') && links.converted.includes('population=CONVERTED') && links.incorporated.includes('createdFrom=2026-11-02'), 'each tile uses the same filters as the server computation');
  assert(parsePeriod('7') === 7 && parsePeriod('90') === 90 && parsePeriod('30') === 30 && parsePeriod('1') === 30 && parsePeriod(null) === 30 && PERIOD_OPTIONS.length === 3, 'the period is limited to the offered options (default 30 days)');
  assert(importTotalsLines({ imports: 1, totalRows: 10, created: 6, matched: 2, duplicatesInFile: 1, invalid: 1, conflicts: 0, suppressed: 0, skipped: 0 }).length === 9, 'import counters are listed one by one (counts only)');
  assert(/no es una conversi/i.test(CAMPAIGN_ATTRIBUTION_NOTE), 'the dashboard states that a conversion is not attributed to a campaign');
  const src = readFileSync(join(__dirname, '..', '..', 'components', 'marketing', 'CaptationIndicators.tsx'), 'utf8');
  assert(!/(^|[^a-zA-Z])fetch\(|localStorage|dangerouslySetInnerHTML/.test(src) && !/aperturas|clics|exportar|descargar/i.test(src), 'the indicators component has no direct fetch, storage, export, opens or clicks');
}

console.log('\nALL MARKETING CAPTATION UI ASSERTIONS PASSED (pure logic and source scan; rendering and browser NOT executed)');
