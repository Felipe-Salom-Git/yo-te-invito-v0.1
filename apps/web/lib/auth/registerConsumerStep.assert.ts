/**
 * HOTFIX-01 — regression for the traditional consumer registration (step "Tus datos").
 * `validateConsumerStep` used to omit firstName/lastName while the shared contract requires them (`requireAll`), so every
 * submit failed and the errors were dropped: the user stayed on the step without a single message.
 *
 * Run: pnpm --filter api run test:web-register-consumer-step
 */
import { CONSUMER_STEP_GENERAL_ERROR, validateConsumerStep } from './register-consumer';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

const GOOD = { firstName: 'Prueba', lastName: 'Hotfix', phone: '+54 9 11 2345 6789', dateOfBirth: '1990-05-10', city: 'Bariloche' };

function isoYearsAgo(years: number, extraDays = 0): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() + extraDays);
  return d.toISOString().slice(0, 10);
}

/** An invalid result must always carry at least one explanation the UI can show. */
function explanations(r: ReturnType<typeof validateConsumerStep>): number {
  if (r.ok) return 0;
  return Object.values(r.errors).filter(Boolean).length + Object.values(r.accountErrors).filter(Boolean).length + (r.general ? 1 : 0);
}

function main(): void {
  // 1. All valid data: ok, normalized to E.164.
  const ok = validateConsumerStep(GOOD);
  assert(ok.ok, 'valid registration data must pass');
  assert(ok.ok && ok.phone === '+5491123456789', 'phone must be normalized to E.164');
  assert(ok.ok && ok.dateOfBirth === '1990-05-10' && ok.city === 'Bariloche', 'date and city must be returned');

  // 2/3. Empty first or last name (step 1): reported as an account error, never dropped.
  const noFirst = validateConsumerStep({ ...GOOD, firstName: '   ' });
  assert(!noFirst.ok && Boolean(noFirst.accountErrors.firstName) && !noFirst.accountErrors.lastName, 'empty firstName -> accountErrors.firstName');
  const noLast = validateConsumerStep({ ...GOOD, lastName: '' });
  assert(!noLast.ok && Boolean(noLast.accountErrors.lastName) && !noLast.accountErrors.firstName, 'empty lastName -> accountErrors.lastName');

  // 4. Argentine phones, with and without country code.
  assert(validateConsumerStep({ ...GOOD, phone: '11 2345 6789' }).ok, 'phone without country code assumes Argentina');
  assert(validateConsumerStep({ ...GOOD, phone: '+54 9 2944 12 3456' }).ok, 'valid Argentine mobile with +54');

  // 5. Invalid / empty phone: error on the visible phone field.
  const badPhone = validateConsumerStep({ ...GOOD, phone: '12345' });
  assert(!badPhone.ok && Boolean(badPhone.errors.phone) && !badPhone.errors.dateOfBirth, 'invalid phone -> errors.phone');
  const noPhone = validateConsumerStep({ ...GOOD, phone: '' });
  assert(!noPhone.ok && Boolean(noPhone.errors.phone), 'empty phone -> errors.phone');

  // 6. Valid birth date, 18th birthday today still allowed.
  assert(validateConsumerStep({ ...GOOD, dateOfBirth: isoYearsAgo(18) }).ok, 'exactly 18 years old must pass');
  assert(validateConsumerStep({ ...GOOD, dateOfBirth: '1985-12-31' }).ok, 'adult birth date must pass');

  // 7. Under 18 (one day short of the 18th birthday, and a child).
  const minor = validateConsumerStep({ ...GOOD, dateOfBirth: isoYearsAgo(18, 1) });
  assert(!minor.ok && Boolean(minor.errors.dateOfBirth), 'one day short of 18 -> errors.dateOfBirth');
  const child = validateConsumerStep({ ...GOOD, dateOfBirth: isoYearsAgo(10) });
  assert(!child.ok && Boolean(child.errors.dateOfBirth), 'minor -> errors.dateOfBirth');

  // 8. Invalid birth dates: impossible, future, empty, too old.
  for (const dateOfBirth of ['2001-02-31', 'no-es-fecha', isoYearsAgo(-1), '', '1800-01-01']) {
    const r = validateConsumerStep({ ...GOOD, dateOfBirth });
    assert(!r.ok && Boolean(r.errors.dateOfBirth), `invalid birth date "${dateOfBirth}" -> errors.dateOfBirth`);
  }

  // 9. City is mandatory.
  for (const city of ['', '   ', 'A']) {
    const r = validateConsumerStep({ ...GOOD, city });
    assert(!r.ok && Boolean(r.errors.city), `city "${city}" -> errors.city`);
  }

  // 10. Errors of previous steps together with errors of the current one: all of them are reported.
  const mixed = validateConsumerStep({ ...GOOD, firstName: '', phone: '12345' });
  assert(!mixed.ok && Boolean(mixed.accountErrors.firstName) && Boolean(mixed.errors.phone), 'step-1 and step-3 errors are both kept');

  // 11. No invalid result may leave the consumer without an explanation (the original bug).
  const everything = [
    { ...GOOD, firstName: '' },
    { ...GOOD, lastName: '' },
    { ...GOOD, phone: '' },
    { ...GOOD, phone: 'abc' },
    { ...GOOD, dateOfBirth: '' },
    { ...GOOD, dateOfBirth: isoYearsAgo(5) },
    { ...GOOD, city: '' },
    { firstName: '', lastName: '', phone: '', dateOfBirth: '', city: '' },
  ];
  for (const input of everything) {
    const r = validateConsumerStep(input);
    assert(!r.ok, 'the case must be invalid');
    assert(explanations(r) > 0, `invalid result without explanation: ${JSON.stringify(Object.keys(input))}`);
  }
  assert(typeof CONSUMER_STEP_GENERAL_ERROR === 'string' && CONSUMER_STEP_GENERAL_ERROR.length > 0, 'general fallback message exists');

  console.log('PASS registerConsumerStep.assert (HOTFIX-01)');
}

main();
