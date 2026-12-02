/**
 * M5.2-S3 — Assertions of the PUBLIC double opt-in pages: pure logic (token from the fragment, e-mail and birth-date feedback, uniform
 * answers) and a scan of the page sources (no direct fetch/storage, the token never reaches a query string, a log or storage, a GET
 * confirms nothing). No React rendering, no browser (NO EJECUTADO).
 * Run: pnpm --filter api run test:web-subscriptions
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BIRTH_DATE_MESSAGES, birthDateProblem, describeConfirmation, isPlausibleEmail, readTokenFromHash, SUBSCRIBE_RECEIVED_MESSAGE } from './subscriptionFlow';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const TOKEN = 'A'.repeat(43);
assert(readTokenFromHash(`#t=${TOKEN}`) === TOKEN, 'the token is read from the URL fragment');
assert(readTokenFromHash(`?t=${TOKEN}`) === null && readTokenFromHash(`#t=${TOKEN}x`) === null && readTokenFromHash('#t=short') === null && readTokenFromHash('') === null, 'a query string, a wrong length or an empty hash is not a token');
assert(readTokenFromHash(`#other=1&t=${TOKEN}`) === null, 'only the exact fragment shape is accepted');

assert(isPlausibleEmail('ana@example.com') && !isPlausibleEmail('ana') && !isPlausibleEmail('a b@c.com') && !isPlausibleEmail(''), 'e-mail plausibility (early feedback only)');

const today = new Date('2026-12-02T12:00:00Z');
assert(birthDateProblem('', today) === 'REQUIRED', 'a birth date is required');
assert(birthDateProblem('2026-02-30', today) === 'INVALID' && birthDateProblem('abc', today) === 'INVALID' && birthDateProblem('2999-01-01', today) === 'INVALID', 'impossible, malformed or future dates are invalid');
assert(birthDateProblem('2015-01-01', today) === 'UNDER_AGE', 'under 18 gets early feedback');
assert(birthDateProblem('2008-12-02', today) === null && birthDateProblem('2008-12-03', today) === 'UNDER_AGE', 'the 18th birthday is computed dynamically');
assert(birthDateProblem('1990-05-10', today) === null, 'an adult passes');
assert(Object.values(BIRTH_DATE_MESSAGES).every((m) => m.length > 10), 'every problem has a message');

assert(describeConfirmation({ status: 'CONFIRMED' }).kind === 'DONE', 'a confirmation is shown as done');
const changed = describeConfirmation({ status: 'TEXT_CHANGED', text: { textVersionId: 'v2', version: 2, text: 'Nuevo' } });
assert(changed.kind === 'TEXT_CHANGED' && changed.textVersionId === 'v2', 'a changed text asks the person to read it again');
const generic = describeConfirmation({ status: 'NOT_COMPLETED' });
assert(generic.kind === 'NOT_COMPLETED' && !/menor|edad|suprim|baja|existe|registrad/i.test(generic.message), 'the generic answer reveals no reason (age, suppression, existence)');
assert(!/existe|registrad|ya (est[aá]s )?suscript|suprim/i.test(SUBSCRIBE_RECEIVED_MESSAGE), 'the subscription answer is uniform');

// ---- source scan
const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const confirm = read('components/subscriptions/ConfirmSubscription.tsx');
const form = read('components/subscriptions/SubscribeForm.tsx');
for (const [name, src] of [['confirmation page', confirm], ['subscription form', form]] as const) {
  assert(!/\bfetch\(|localStorage|sessionStorage|document\.cookie|console\./.test(src), `${name}: no direct fetch, storage, cookies or console (repositories only)`);
  assert(/useRepositories/.test(src), `${name}: goes through the repositories`);
}
assert(/window\.history\.replaceState\(null, '', window\.location\.pathname\)/.test(confirm), 'the token is removed from the address bar and the history at once');
assert(!/searchParams|useSearchParams|location\.search/.test(confirm), 'the confirmation page never reads a query string');
assert(!/setItem|persist|localStorage/.test(confirm), 'the token is never stored');
assert(/onSubmit=\{confirm\}/.test(confirm) && !/\.confirm\(/.test(confirm.slice(confirm.indexOf('useEffect('), confirm.indexOf('}, [repos]);'))), 'confirming happens only on the holder\'s submit, never on load (a GET confirms nothing)');
assert(/type="date"/.test(confirm) && /birthDateProblem/.test(confirm) && /Marcá la casilla/.test(confirm), 'the birth date and the acceptance are explicit');
assert(!/defaultChecked|checked=\{true\}|useState\(true\)/.test(form + confirm), 'no checkbox is pre-checked');
assert(/legal\/privacidad/.test(form) && /legal\/privacidad/.test(confirm), 'both pages link the Privacy Policy');
const page = read('app/(public)/confirmar-suscripcion/page.tsx');
assert(/referrer: 'no-referrer'/.test(page) && /index: false/.test(page), 'the confirmation page sends no referrer and is not indexed');
assert(/index: false/.test(read('app/(public)/suscribirme/page.tsx')), 'the subscription page is not indexed');
const repo = read('repositories/ApiRepository.ts');
assert(/\/public\/subscriptions\/confirmation\/confirm/.test(repo) && /\.post\('\/public\/subscriptions'/.test(repo), 'the repository posts the subscription calls (token in a body)');
assert(!/\/public\/subscriptions[^']*\?/.test(repo), 'no subscription call puts anything in a query string');

console.log('\nALL WEB SUBSCRIPTION ASSERTIONS PASSED (pure logic and source scan; rendering and browser NOT executed)');
