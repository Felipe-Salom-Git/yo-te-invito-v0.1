/**
 * M2-S3 — Calendar dates (`YYYY-MM-DD`) and age. No local-time `Date` arithmetic: a calendar date is a plain
 * (year, month, day) triple, so time zones can never shift a birthday.
 * Fechas de calendario y edad: sin aritmética de `Date` local; la zona horaria no puede desplazar un cumpleaños.
 *
 * 29 February convention (D-MKT-16): in a non-leap year the birthday is reached on **1 March**.
 * It is the conservative choice for any future age gate: nobody counts as older before the full anniversary.
 * Convención del 29 de febrero: en años no bisiestos el cumpleaños se cumple el **1 de marzo**.
 */

/** `YYYY-MM-DD`. */
export type CalendarDate = string;

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

/** Earliest accepted birth date (also a CHECK in the contacts migration). */
export const MIN_BIRTH_DATE: CalendarDate = '1900-01-01';
/** Business time zone used to decide "today" when no reference date is given (same one as the cron jobs). */
export const DEFAULT_REFERENCE_TIME_ZONE = 'America/Argentina/Buenos_Aires';

const CALENDAR_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** Strict parser: only a real calendar date in `YYYY-MM-DD` form (no times, no offsets, no overflow such as 02-30). */
export function parseCalendarDate(input: unknown): CalendarDateParts | null {
  if (typeof input !== 'string') return null;
  const m = CALENDAR_DATE_RE.exec(input);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

export function formatCalendarDate(p: CalendarDateParts): CalendarDate {
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Today's calendar date in `timeZone` (not the machine's zone). */
export function todayCalendarDate(
  now: Date = new Date(),
  timeZone: string = DEFAULT_REFERENCE_TIME_ZONE,
): CalendarDate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Calendar date of the birthday in `year` (29 February → 1 March in non-leap years). */
export function birthdayInYear(birth: CalendarDateParts, year: number): CalendarDateParts {
  if (birth.month === 2 && birth.day === 29 && !isLeapYear(year)) return { year, month: 3, day: 1 };
  return { year, month: birth.month, day: birth.day };
}

function compareParts(a: CalendarDateParts, b: CalendarDateParts): number {
  return a.year - b.year || a.month - b.month || a.day - b.day;
}

function resolveReference(referenceDate: CalendarDate | Date | undefined, timeZone?: string): CalendarDateParts | null {
  if (referenceDate === undefined) return parseCalendarDate(todayCalendarDate(new Date(), timeZone));
  if (referenceDate instanceof Date) {
    return Number.isNaN(referenceDate.getTime()) ? null : parseCalendarDate(todayCalendarDate(referenceDate, timeZone));
  }
  return parseCalendarDate(referenceDate);
}

export type BirthDateError = 'INVALID_FORMAT' | 'NONEXISTENT_DATE' | 'FUTURE_DATE' | 'BEFORE_MIN_DATE';

export type BirthDateValidation =
  | { ok: true; value: CalendarDate; parts: CalendarDateParts }
  | { ok: false; error: BirthDateError };

/** Validates a birth date: real calendar date, not in the future, not before {@link MIN_BIRTH_DATE}. */
export function validateBirthDate(
  input: unknown,
  referenceDate?: CalendarDate | Date,
  timeZone?: string,
): BirthDateValidation {
  if (typeof input !== 'string' || !CALENDAR_DATE_RE.test(input)) return { ok: false, error: 'INVALID_FORMAT' };
  const parts = parseCalendarDate(input);
  if (!parts) return { ok: false, error: 'NONEXISTENT_DATE' };
  const reference = resolveReference(referenceDate, timeZone);
  if (!reference) return { ok: false, error: 'INVALID_FORMAT' };
  if (compareParts(parts, reference) > 0) return { ok: false, error: 'FUTURE_DATE' };
  if (compareParts(parts, parseCalendarDate(MIN_BIRTH_DATE) as CalendarDateParts) < 0) {
    return { ok: false, error: 'BEFORE_MIN_DATE' };
  }
  return { ok: true, value: input, parts };
}

/**
 * Completed years at `referenceDate` (default: today in {@link DEFAULT_REFERENCE_TIME_ZONE}).
 * Returns `null` when there is no valid birth date (absent, malformed, nonexistent, future or before 1900).
 * The age is derived data: it must never be persisted.
 * La edad es un dato derivado: nunca se persiste.
 */
export function calculateAge(
  birthDate: CalendarDate | null | undefined,
  referenceDate?: CalendarDate | Date,
  timeZone?: string,
): number | null {
  if (birthDate === null || birthDate === undefined) return null;
  const validation = validateBirthDate(birthDate, referenceDate, timeZone);
  if (!validation.ok) return null;
  const reference = resolveReference(referenceDate, timeZone) as CalendarDateParts;
  const anniversary = birthdayInYear(validation.parts, reference.year);
  const years = reference.year - validation.parts.year;
  return compareParts(reference, anniversary) < 0 ? years - 1 : years;
}

/** `YYYY-MM-DD` → `Date` at 00:00 UTC, the representation Prisma uses for `@db.Date` (never shifts the day). */
export function calendarDateToDbDate(value: CalendarDate): Date {
  const p = parseCalendarDate(value);
  if (!p) throw new Error('Invalid calendar date');
  return new Date(Date.UTC(p.year, p.month - 1, p.day));
}

/** `@db.Date` value (00:00 UTC) → `YYYY-MM-DD`, read with UTC getters. */
export function dbDateToCalendarDate(value: Date): CalendarDate {
  return formatCalendarDate({
    year: value.getUTCFullYear(),
    month: value.getUTCMonth() + 1,
    day: value.getUTCDate(),
  });
}
