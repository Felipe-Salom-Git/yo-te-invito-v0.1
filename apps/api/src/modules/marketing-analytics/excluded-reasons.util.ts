import type { CountItem } from '@yo-te-invito/shared';

/**
 * Sums the `excludedReasons` JSON stored in each campaign (`{ CODE: count }`). Anything that is not a non-negative integer is ignored:
 * the stored value is data, never trusted blindly. Suma de los motivos de exclusión guardados por campaña.
 */
export function sumExcludedReasons(values: ReadonlyArray<unknown>): CountItem[] {
  const totals = new Map<string, number>();
  for (const value of values) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue;
    for (const [code, n] of Object.entries(value as Record<string, unknown>)) {
      if (typeof n === 'number' && Number.isInteger(n) && n > 0) totals.set(code, (totals.get(code) ?? 0) + n);
    }
  }
  return [...totals.entries()].map(([key, count]) => ({ key, label: key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}
