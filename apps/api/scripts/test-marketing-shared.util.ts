/**
 * M4-S2 — Pure contracts of the Marketing contacts API (masking, age/birthday bounds, filters, display status, segments).
 * Run: pnpm --filter api run test:marketing-shared
 */
import {
  MARKETING_CONTACTS_MAX_PAGE_SIZE,
  MARKETING_MAX_RESULT_DEPTH,
  activeFilterKeys,
  birthDateBoundsForAgeRange,
  birthMonthOf,
  calculateAge,
  contactFiltersSchema,
  contactPagingSchema,
  createSegmentBodySchema,
  daysUntilBirthday,
  deriveConsentDisplayStatus,
  maskEmail,
  maskPhone,
  requiresCandidateEvaluation,
  segmentNameKey,
  splitContactQuery,
  updateSegmentBodySchema,
} from '@yo-te-invito/shared';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

// ---- masking
assert(maskEmail('juan.perez@dominio.com') === 'j***@dominio.com', 'email masked keeps first letter and domain');
assert(!maskEmail('juan.perez@dominio.com')?.includes('perez'), 'masked email hides the local part');
assert(maskEmail('x') === null && maskEmail('@a.com') === null && maskEmail(null) === null, 'non-emails are not masked into something plausible');
assert(maskPhone('+5491155554567') === '+•••••••••4567', 'phone keeps only the last 4 digits');
assert(!/5491155/.test(maskPhone('+5491155554567') ?? ''), 'masked phone hides the prefix');
assert(maskPhone('123') === null, 'a too short phone is not shown at all');

// ---- age bounds vs calculateAge (brute force over leap and non-leap references)
{
  const refs = ['2026-12-02', '2026-02-28', '2026-03-01', '2024-02-29', '2024-03-01', '2025-02-28', '2028-02-29'];
  let checked = 0;
  for (const ref of refs) {
    for (let y = 1990; y <= 2026; y++) {
      for (const md of ['01-01', '02-28', '02-29', '03-01', '06-15', '12-31']) {
        const birth = `${y}-${md}`;
        if (birth.endsWith('02-29') && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) continue;
        if (birth > ref) continue;
        const age = calculateAge(birth, ref);
        if (age === null) continue;
        for (const [min, max] of [[18, undefined], [undefined, 17], [18, 30], [0, 0], [25, 25]] as const) {
          const b = birthDateBoundsForAgeRange(min, max, ref);
          const inSql = (b.lte === undefined || birth <= b.lte) && (b.gt === undefined || birth > b.gt);
          const expected = (min === undefined || age >= min) && (max === undefined || age <= max);
          if (inSql !== expected) {
            assert(false, `age bounds mismatch ref=${ref} birth=${birth} age=${age} range=${min}-${max} lte=${b.lte} gt=${b.gt}`);
          }
          checked++;
        }
      }
    }
  }
  assert(checked > 5000, `age range bounds agree with calculateAge on ${checked} cases (leap-day included)`);
}

// ---- birthdays
assert(daysUntilBirthday('1990-12-02', '2026-12-02') === 0, 'birthday today = 0 days');
assert(daysUntilBirthday('1990-12-03', '2026-12-02') === 1, 'birthday tomorrow = 1 day');
assert(daysUntilBirthday('1990-12-01', '2026-12-02') === 364, 'birthday yesterday = 364 days');
assert(daysUntilBirthday('2000-02-29', '2026-02-28') === 1, '29-feb is celebrated on 1-mar in non-leap years (1 day from 28-feb)');
assert(daysUntilBirthday(null, '2026-12-02') === null && daysUntilBirthday('nope', '2026-12-02') === null, 'no valid birth date = no birthday');
assert(birthMonthOf('1990-05-10') === 5 && birthMonthOf(null) === null, 'birth month');

// ---- filters
{
  const ok = contactFiltersSchema.parse({ name: ' Ana ', email: ' ANA@Example.com ', phone: '54 9 11-5555', ageMin: '18', eligibleEmail: 'true', consentChannel: 'EMAIL', consentStatus: 'GRANTED' });
  assert(ok.name === 'Ana' && ok.email === 'ana@example.com' && ok.phone === '+549115555' && ok.ageMin === 18 && ok.eligibleEmail === true, 'filters are trimmed, normalized and coerced from the query string');
  const bad = (v: unknown) => !contactFiltersSchema.safeParse(v).success;
  assert(bad({ tenantId: 't2' }), 'a tenantId in the filters is rejected (strict)');
  assert(bad({ email: 'ab' }) && bad({ phone: '12' }) && bad({ name: 'a' }), 'minimum lengths of the search terms');
  assert(bad({ ageMin: 40, ageMax: 20 }) && bad({ createdFrom: '2026-02-30' }) && bad({ createdFrom: '2026-12-02', createdTo: '2026-01-01' }), 'impossible ranges and dates are rejected');
  assert(bad({ consentStatus: 'GRANTED' }), 'a consent status needs its channel explicitly');
  assert(bad({ source: 'a b' }) && bad({ birthMonth: 13 }) && bad({ upcomingBirthdayDays: 400 }), 'free-form source and out-of-range numbers are rejected');
  assert(bad({ name: ['a', 'b'] }), 'repeated query keys (arrays) are rejected');
  assert(!requiresCandidateEvaluation({ name: 'x', ageMin: 18, account: 'REGISTERED', email: 'abc' }), 'name/age/account filters stay in SQL');
  assert(requiresCandidateEvaluation({ eligibleEmail: true }) && requiresCandidateEvaluation({ birthMonth: 5 }) && requiresCandidateEvaluation({ source: 'X' }), 'consent/eligibility/birthday/source filters need candidate evaluation');
  assert(JSON.stringify(activeFilterKeys({ name: 'Ana', email: 'a@b.com' })) === '["email","name"]', 'only the NAMES of the active filters are exposed for the audit log (never their values)');
}

// ---- paging
{
  assert(contactPagingSchema.parse({}).limit === 25, 'default page size');
  assert(!contactPagingSchema.safeParse({ limit: String(MARKETING_CONTACTS_MAX_PAGE_SIZE + 1) }).success, 'page size is capped at 50');
  assert(contactPagingSchema.safeParse({ page: '100', limit: '50' }).success && !contactPagingSchema.safeParse({ page: '101', limit: '10' }).success && MARKETING_MAX_RESULT_DEPTH === 5000, 'depth is capped at page 100 × 50 = 5000 rows (anti-extraction)');
  assert(contactPagingSchema.safeParse({ page: '100', limit: '50', sort: 'email' }).success === false, 'unknown sort fields are rejected');
  const split = splitContactQuery({ page: '2', name: 'Ana', segmentId: 's1' });
  assert('page' in split.paging && 'segmentId' in split.paging && 'name' in split.filters && !('page' in split.filters), 'the flat query is split into paging and filters');
}

// ---- display status
{
  const s = (consent: 'NOT_GRANTED' | 'GRANTED' | 'REVOKED', suppressed = false, pending = false, reasons: string[] = []) =>
    deriveConsentDisplayStatus({ consent, suppressed, pending, reasons: reasons as never });
  assert(s('GRANTED', true) === 'SUPPRESSED', 'suppression wins over a grant');
  assert(s('REVOKED') === 'REVOKED' && s('GRANTED') === 'GRANTED', 'revoked / granted');
  assert(s('NOT_GRANTED', false, true) === 'PENDING', 'a pending request is shown as pending, never as granted');
  assert(s('NOT_GRANTED', false, false, ['LEGACY_UNVERIFIED']) === 'LEGACY_UNVERIFIED', 'legacy preference without reconfirmation');
  assert(s('NOT_GRANTED') === 'NONE', 'no consent');
}

// ---- segments
{
  const ok = createSegmentBodySchema.safeParse({ name: '  Cumpleaños Dic  ', filters: { birthMonth: 12, eligibleEmail: true } });
  assert(ok.success && ok.data.name === 'Cumpleaños Dic', 'a segment is created from a name and filters');
  assert(!createSegmentBodySchema.safeParse({ name: 'x', filters: {} }).success, 'an empty segment (= everybody by accident) is rejected');
  assert(!createSegmentBodySchema.safeParse({ name: 'x', filters: { name: 'Ana' }, tenantId: 't2' }).success, 'tenant/owner never come from the body');
  assert(!createSegmentBodySchema.safeParse({ name: 'x', filters: { email: 'ana@example.com' } }).success && !createSegmentBodySchema.safeParse({ name: 'x', filters: { phone: '+5491155550000' } }).success, 'a segment cannot store an email or phone (direct identifiers would be shared with the whole team)');
  assert(!createSegmentBodySchema.safeParse({ name: 'x', filters: { name: 'Ana' }, createdByUserId: 'u' }).success, 'owner cannot be chosen by the client');
  assert(!updateSegmentBodySchema.safeParse({}).success && updateSegmentBodySchema.safeParse({ description: null }).success, 'an update needs something to change');
  assert(segmentNameKey('  Hola   Mundo ') === 'hola mundo', 'name key is case/space-insensitive');
}

console.log('\nALL MARKETING SHARED CONTRACT TESTS PASSED (pure functions; no database)');
