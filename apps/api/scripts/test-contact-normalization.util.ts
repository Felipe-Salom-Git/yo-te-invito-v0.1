/**
 * M2-S3 — Normalization and validation of contact data, and age (no DB).
 * Run: pnpm --filter api run test:contact-normalization
 */
import {
  calculateAge,
  calendarDateToDbDate,
  contactAccountSyncInputSchema,
  contactCaptureInputSchema,
  dbDateToCalendarDate,
  normalizeEmail,
  todayCalendarDate,
  validateBirthDate,
} from '@yo-te-invito/shared';
import { normalizePhone } from '@yo-te-invito/shared/phone';
import { ContactDomainError, normalizePerson } from '../src/modules/contacts/contacts.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

// ---- Age: completed years, calendar dates, explicit reference ----
const age = (b: string | null | undefined, ref?: string | Date) => calculateAge(b, ref);
assert(age('2000-06-15', '2026-06-14') === 25, 'age: the day before the birthday');
assert(age('2000-06-15', '2026-06-15') === 26, 'age: on the birthday');
assert(age('2000-06-15', '2026-06-16') === 26, 'age: after the birthday');
assert(age('2026-12-02', '2026-12-02') === 0, 'age: born on the reference day is 0');
assert(age('2000-12-31', '2026-01-01') === 25, 'age: year boundary');
// 29 February: the birthday is reached on 1 March in non-leap years (D-MKT-16)
assert(age('2000-02-29', '2023-02-28') === 22, '29-feb: 28-feb of a non-leap year is not yet the birthday');
assert(age('2000-02-29', '2023-03-01') === 23, '29-feb: 1-mar of a non-leap year is the birthday');
assert(age('2000-02-29', '2024-02-28') === 23, '29-feb: day before in a leap year');
assert(age('2000-02-29', '2024-02-29') === 24, '29-feb: birthday in a leap year');
assert(age('2004-02-29', '2100-03-01') === 96, '29-feb: 2100 is not a leap year (century rule)');
assert(age('1900-01-01', '2026-12-02') === 126, 'age: lower bound 1900-01-01 is accepted');
// no age without a valid date
assert(age(null) === null && age(undefined) === null, 'age: absent date → null');
assert(age('2030-01-01', '2026-12-02') === null, 'age: future date → null');
assert(age('2027-01-01', '2026-12-02') === null, 'age: next-year date → null');
assert(age('2023-02-29', '2026-12-02') === null, 'age: nonexistent 29-feb → null');
assert(age('2024-02-30', '2026-12-02') === null, 'age: nonexistent 30-feb → null');
assert(age('2024-13-01', '2026-12-02') === null, 'age: month 13 → null');
assert(age('2000-1-1', '2026-12-02') === null, 'age: non-padded date → null');
assert(age('2000-06-15T00:00:00Z', '2026-12-02') === null, 'age: timestamps are not calendar dates → null');
assert(age('1899-12-31', '2026-12-02') === null, 'age: before 1900 → null');
assert(age('abc', '2026-12-02') === null, 'age: garbage → null');
// time zones: the default "today" is the Buenos Aires calendar day, never the machine's or UTC's
const lateUtc = new Date('2026-12-03T01:00:00.000Z'); // 22:00 on 2026-12-02 in Buenos Aires (UTC-3)
assert(todayCalendarDate(lateUtc) === '2026-12-02', 'today: Buenos Aires day, not the UTC day');
assert(age('2000-12-03', lateUtc) === 25, 'age: a Date reference uses the Buenos Aires calendar day');
assert(todayCalendarDate(lateUtc, 'UTC') === '2026-12-03', 'today: explicit zone is honoured');
// DB date round trip is not shifted by any zone
assert(calendarDateToDbDate('2000-02-29').toISOString() === '2000-02-29T00:00:00.000Z', 'db date: 00:00 UTC');
assert(dbDateToCalendarDate(calendarDateToDbDate('1999-12-31')) === '1999-12-31', 'db date: round trip');
const vb = (v: unknown) => {
  const r = validateBirthDate(v, '2026-12-02');
  return r.ok ? 'OK' : r.error;
};
assert(vb('2000-01-01') === 'OK', 'validate: ok');
assert(vb('2027-01-01') === 'FUTURE_DATE', 'validate: future');
assert(vb('2023-02-29') === 'NONEXISTENT_DATE', 'validate: nonexistent');
assert(vb('1800-01-01') === 'BEFORE_MIN_DATE', 'validate: too old');
assert(vb('01/02/2000') === 'INVALID_FORMAT' && vb(20000101) === 'INVALID_FORMAT', 'validate: format');

// ---- Email ----
assert(normalizeEmail('  Ana.Perez@Example.COM ') === 'ana.perez@example.com', 'email: trim + lowercase');
assert(normalizeEmail('a.b+tag@gmail.com') === 'a.b+tag@gmail.com', 'email: no provider folding (dots and +tag kept)');
assert(normalizeEmail('a@b') === null, 'email: domain without dot rejected');
assert(normalizeEmail('a b@c.com') === null, 'email: whitespace inside rejected');
assert(normalizeEmail('a@@c.com') === null && normalizeEmail('@c.com') === null, 'email: malformed rejected');
assert(normalizeEmail(`${'x'.repeat(65)}@c.com`) === null, 'email: local part > 64 rejected');
assert(normalizeEmail(`a@${'d'.repeat(250)}.com`) === null, 'email: > 254 chars rejected');
assert(normalizeEmail(null) === null && normalizeEmail(12) === null, 'email: non-strings rejected');

// ---- Phone (E.164, explicit country, never guessed) ----
const ph = (v: unknown, c?: string | null) => {
  const r = normalizePhone(v, c);
  return r.ok ? r.e164 : r.error;
};
assert(ph('+54 9 11 5555-1234') === '+5491155551234', 'phone: AR international mobile');
assert(ph('011 5555-1234', 'AR') === '+541155551234', 'phone: AR national landline with default country');
assert(ph('11 15 5555 1234', 'AR') === '+5491155551234', 'phone: AR national mobile with "15"');
assert(ph('0351 423-4567', 'AR') === '+543514234567', 'phone: AR other area code');
assert(ph('+1 (202) 555-0123') === '+12025550123', 'phone: US');
assert(ph('+34 612 345 678') === '+34612345678', 'phone: ES');
assert(ph('0034 612 345 678') === '+34612345678', 'phone: 00 prefix is international');
assert(ph('011 5555-1234') === 'COUNTRY_REQUIRED', 'phone: national format without a country is NOT guessed');
assert(ph('011 5555-1234', null) === 'COUNTRY_REQUIRED' && ph('011 5555-1234', '') === 'COUNTRY_REQUIRED', 'phone: null/empty country is not a country');
assert(ph('011 5555-1234', 'ar') === 'INVALID_COUNTRY' && ph('011 5555-1234', 'ARG') === 'INVALID_COUNTRY', 'phone: country must be ISO alpha-2');
assert(ph('5555-1234', 'AR') === 'INVALID_NUMBER', 'phone: AR number without area code is invalid, not completed');
assert(ph('abc', 'AR') === 'UNPARSEABLE', 'phone: garbage');
assert(ph('+999 1') === 'UNPARSEABLE', 'phone: unknown country code');
assert(ph('') === 'EMPTY' && ph(null) === 'EMPTY' && ph('   ') === 'EMPTY', 'phone: empty');
assert(ph('+54' + '9'.repeat(60)) === 'UNPARSEABLE', 'phone: absurd length');
assert(ph('+54 9 11 5555-1234') === ph('+5491155551234') && ph('+54 9 11 5555-1234') === ph('011 15 5555 1234', 'AR'), 'phone: different spellings converge on one E.164');

// ---- normalizePerson ----
const throwsFields = (fn: () => unknown): string[] | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof ContactDomainError && e.code === 'INVALID_INPUT' ? [...e.fields] : ['OTHER'];
  }
};
const p = normalizePerson(
  { fullName: '  María   José  Pérez ', email: ' MJ@Example.com', phone: '011 5555-1234', city: ' Córdoba ', birthDate: '1990-05-17' },
  'AR',
  '2026-12-02',
);
assert(p.fullName === 'María José Pérez' && p.city === 'Córdoba', 'person: whitespace collapsed, accents kept');
assert(p.email === 'mj@example.com' && p.phone === '+541155551234' && p.birthDate === '1990-05-17', 'person: identities and date normalized');
const onlyPhone = normalizePerson({ phone: '+54 9 11 5555-1234' });
assert(onlyPhone.email === null && onlyPhone.phone === '+5491155551234', 'person: a contact without email is valid');
assert(JSON.stringify(throwsFields(() => normalizePerson({ email: 'nope' }))) === '["email"]', 'person: invalid email is rejected, not dropped');
assert(JSON.stringify(throwsFields(() => normalizePerson({ email: 'a@b.com', phone: '011 5555-1234' }))) === '["phone"]', 'person: national phone without country is rejected');
assert(JSON.stringify(throwsFields(() => normalizePerson({ email: 'a@b.com', birthDate: '2999-01-01' }, 'AR', '2026-12-02'))) === '["birthDate"]', 'person: future birth date rejected');
assert(JSON.stringify(throwsFields(() => normalizePerson({ fullName: 'Ana' }))) === '["person"]', 'person: name alone is not an identity');
assert(JSON.stringify(throwsFields(() => normalizePerson({ email: 'a@b.com', fullName: 'x'.repeat(201) }))) === '["fullName"]', 'person: name too long');
assert(normalizePerson({ email: 'a@b.com', fullName: '\u0000\u0007' }).fullName === null, 'person: control characters stripped, empty becomes null');

// ---- Zod contracts ----
const base = {
  tenantId: 't1',
  kind: 'PROFILE_CAPTURE',
  channel: 'PROFILE',
  requestKey: 'req-12345678',
  person: { email: 'a@b.com' },
};
assert(contactCaptureInputSchema.safeParse(base).success, 'contract: minimal capture is valid');
assert(!contactCaptureInputSchema.safeParse({ ...base, person: { fullName: 'Ana' } }).success, 'contract: email or phone required');
assert(!contactCaptureInputSchema.safeParse({ ...base, extra: 1 }).success, 'contract: unknown top-level keys rejected (strict)');
assert(!contactCaptureInputSchema.safeParse({ ...base, person: { email: 'a@b.com', consent: true } }).success, 'contract: a consent flag is not accepted');
assert(!contactCaptureInputSchema.safeParse({ ...base, person: { email: 'a@b.com', message: 'hola' } }).success, 'contract: free-text payloads are not accepted');
assert(!contactCaptureInputSchema.safeParse({ ...base, kind: 'ACCOUNT_LINK' }).success, 'contract: account kinds are reserved for the link service');
assert(!contactCaptureInputSchema.safeParse({ ...base, channel: 'ACCOUNT' }).success, 'contract: the ACCOUNT channel is reserved');
assert(!contactCaptureInputSchema.safeParse({ ...base, requestKey: 'short' }).success, 'contract: requestKey too short');
assert(!contactCaptureInputSchema.safeParse({ ...base, requestKey: 'has space in it' }).success, 'contract: requestKey charset');
assert(!contactCaptureInputSchema.safeParse({ ...base, defaultPhoneCountry: 'ar' }).success, 'contract: country must be upper-case alpha-2');
assert(contactAccountSyncInputSchema.safeParse({ tenantId: 't1', userId: 'u1', requestKey: 'sync-1234567' }).success, 'contract: account sync input valid');
assert(!contactAccountSyncInputSchema.safeParse({ tenantId: 't1', userId: 'u1', requestKey: 'sync-1234567', email: 'x@y.com' }).success, 'contract: account sync takes no client-supplied identity');

console.log('\nALL CONTACT NORMALIZATION TESTS PASSED');
