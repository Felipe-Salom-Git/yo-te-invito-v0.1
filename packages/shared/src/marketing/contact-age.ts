import {
  birthdayInYear,
  formatCalendarDate,
  isLeapYear,
  parseCalendarDate,
  type CalendarDate,
  type CalendarDateParts,
} from '../contacts/calendar-date';

/**
 * M4-S2 — Age and birthday filters expressed as calendar-date bounds, so SQL can use `Contact.birthDate`.
 * The age is never persisted (D-MKT-16). Convention: born 29-Feb → birthday on 1-Mar in non-leap years.
 */

/** Same month/day `years` before `reference`; the 29-Feb of a non-leap target year is clamped to 28-Feb. */
function sameDayYearsBefore(reference: CalendarDateParts, years: number): CalendarDateParts {
  const year = reference.year - years;
  if (reference.month === 2 && reference.day === 29 && !isLeapYear(year)) return { year, month: 2, day: 28 };
  return { year, month: reference.month, day: reference.day };
}

/**
 * Bounds on `birthDate` for «age between `ageMin` and `ageMax` (inclusive) on `today`».
 * - age ≥ A  ⇔  birthDate ≤ cutoff(A);  age ≤ B  ⇔  birthDate > cutoff(B + 1).
 * Dates are returned as `YYYY-MM-DD`; unknown/absent birth dates never match (callers filter `birthDate not null`).
 */
export function birthDateBoundsForAgeRange(
  ageMin: number | undefined,
  ageMax: number | undefined,
  today: CalendarDate,
): { lte?: CalendarDate; gt?: CalendarDate } {
  const ref = parseCalendarDate(today);
  if (!ref) throw new Error('Invalid reference date');
  const out: { lte?: CalendarDate; gt?: CalendarDate } = {};
  if (ageMin !== undefined) out.lte = formatCalendarDate(sameDayYearsBefore(ref, ageMin));
  if (ageMax !== undefined) out.gt = formatCalendarDate(sameDayYearsBefore(ref, ageMax + 1));
  return out;
}

function dayNumber(p: CalendarDateParts): number {
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86_400_000);
}

/** Days from `today` until the next birthday (0 = today). `null` when the birth date is not a valid calendar date. */
export function daysUntilBirthday(birthDate: CalendarDate | null | undefined, today: CalendarDate): number | null {
  const birth = parseCalendarDate(birthDate);
  const ref = parseCalendarDate(today);
  if (!birth || !ref) return null;
  let next = birthdayInYear(birth, ref.year);
  if (dayNumber(next) < dayNumber(ref)) next = birthdayInYear(birth, ref.year + 1);
  return dayNumber(next) - dayNumber(ref);
}

/** Month (1–12) of the stored birth date. A 29-Feb birth date stays in month 2 (documented convention for the month filter). */
export function birthMonthOf(birthDate: CalendarDate | null | undefined): number | null {
  return parseCalendarDate(birthDate)?.month ?? null;
}
