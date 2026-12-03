import { calculateAge, dbDateToCalendarDate, type CalendarDate } from '../contacts/calendar-date';

/**
 * M7-S2 (D-MKT-83) — Aggregation helpers of the demographics: age ranges, normalized city and protection of small groups.
 * Only aggregates leave the server; nothing here receives a name, an email or an identifier.
 * Demografía: solo agregados, con protección de grupos pequeños (k = 5).
 */
export const ANALYTICS_MIN_GROUP_SIZE = 5;
export const ANALYTICS_TOP_CITIES = 10;

export const AGE_RANGES = [
  { key: '18-24', label: '18 a 24', min: 18, max: 24 },
  { key: '25-34', label: '25 a 34', min: 25, max: 34 },
  { key: '35-44', label: '35 a 44', min: 35, max: 44 },
  { key: '45-54', label: '45 a 54', min: 45, max: 54 },
  { key: '55-64', label: '55 a 64', min: 55, max: 64 },
  { key: '65+', label: '65 o más', min: 65, max: Infinity },
] as const;
export const AGE_UNDER_RANGE_KEY = '<18';
export const UNKNOWN_KEY = 'UNKNOWN';

/** Age range of a stored birth date; `null` = unknown or invalid. Under-18 contacts are kept apart (never shown by age). */
export function ageRangeKey(birthDate: Date | CalendarDate | null | undefined, reference: Date): string | null {
  if (birthDate === null || birthDate === undefined) return null;
  const calendar = birthDate instanceof Date ? dbDateToCalendarDate(birthDate) : birthDate;
  const age = calculateAge(calendar, reference);
  if (age === null) return null;
  if (age < 18) return AGE_UNDER_RANGE_KEY;
  return AGE_RANGES.find((r) => age >= r.min && age <= r.max)?.key ?? null;
}

/** Normalized city key (no accents, lower case, single spaces) and a readable label. Free text is never inferred or completed. */
export function normalizeCity(raw: string | null | undefined): { key: string; label: string } | null {
  if (raw === null || raw === undefined) return null;
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean === '') return null;
  const key = clean.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // The label keeps the accents of what was typed («Córdoba»); only the grouping key drops them.
  const label = clean.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  return { key, label };
}

export interface DistributionBucket {
  key: string;
  label: string;
  count: number;
}

export interface Distribution {
  /** Contacts counted in this distribution (every bucket, hidden or not). */
  total: number;
  buckets: DistributionBucket[];
  /** Contacts in groups smaller than the minimum size (merged and hidden). 0 = none. */
  smallGroups: number;
  /** Contacts with no value for the dimension (or not broken down: minors). `null` when that bucket was hidden by the protection. */
  unknown: number | null;
  minGroupSize: number;
}

/**
 * Small-group protection. Every bucket below `k` (the «unknown» one included) is merged into `smallGroups`; if that merged count is
 * still below `k` the smallest visible bucket is merged too (complementary suppression), so a hidden number cannot be recovered by
 * subtraction from the total. The ordering of the visible buckets is the caller's.
 * Protección de grupos pequeños con supresión complementaria.
 */
export function protectSmallGroups(buckets: DistributionBucket[], unknownCount: number, k: number = ANALYTICS_MIN_GROUP_SIZE): Distribution {
  const total = buckets.reduce((s, b) => s + b.count, 0) + unknownCount;
  // A bucket with 0 people identifies nobody: it stays visible (an empty range is a real zero, not a hidden one).
  const visible = buckets.filter((b) => b.count >= k || b.count === 0);
  let hidden = buckets.filter((b) => b.count < k && b.count > 0);
  let unknown: number | null = unknownCount;
  if (unknownCount > 0 && unknownCount < k) unknown = null;
  let smallGroups = hidden.reduce((s, b) => s + b.count, 0) + (unknown === null ? unknownCount : 0);
  while (smallGroups > 0 && smallGroups < k && visible.some((b) => b.count > 0)) {
    let smallest = -1;
    visible.forEach((b, i) => {
      if (b.count > 0 && (smallest === -1 || b.count < visible[smallest].count)) smallest = i;
    });
    const [moved] = visible.splice(smallest, 1);
    hidden = [...hidden, moved];
    smallGroups += moved.count;
  }
  if (smallGroups > 0 && smallGroups < k && unknown !== null && unknown > 0) {
    // Nothing visible left to merge: hide the unknown bucket as well so the remainder is not an isolated small group.
    smallGroups += unknown;
    unknown = null;
  }
  return { total, buckets: visible, smallGroups, unknown, minGroupSize: k };
}
