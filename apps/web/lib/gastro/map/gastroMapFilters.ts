/**
 * V3.4-E2 — Discovery filters of the gastro map (pure, client-side).
 * Filtros de descubrimiento del mapa (puros, en el navegador).
 *
 * They run over the single map payload, so changing a filter never hits the API.
 * Semantics: inside one group (subcategories / tags) a local matches ANY selected value;
 * across groups (city, subcategories, tags, text) ALL active groups must match.
 * The same filtered list feeds pins, clusters, cards and the list → they never disagree.
 */
import type { GastroMapPoint } from '@yo-te-invito/shared';

export type GastroMapFilters = {
  /** Normalized city key (see `normalizeGastroMapText`), or null for "all cities". */
  city: string | null;
  subcategoryIds: string[];
  tagIds: string[];
  /** Free text matched against the local name. */
  query: string;
};

export const EMPTY_GASTRO_MAP_FILTERS: GastroMapFilters = {
  city: null,
  subcategoryIds: [],
  tagIds: [],
  query: '',
};

/** Lowercase, no diacritics, collapsed spaces: "Bariloché " ≡ "bariloche". */
export function normalizeGastroMapText(value: string | null | undefined): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasActiveGastroMapFilters(filters: GastroMapFilters): boolean {
  return (
    filters.city != null ||
    filters.subcategoryIds.length > 0 ||
    filters.tagIds.length > 0 ||
    normalizeGastroMapText(filters.query).length > 0
  );
}

export function countActiveGastroMapFilters(filters: GastroMapFilters): number {
  return (
    (filters.city != null ? 1 : 0) +
    filters.subcategoryIds.length +
    filters.tagIds.length +
    (normalizeGastroMapText(filters.query).length > 0 ? 1 : 0)
  );
}

export function filterGastroMapPoints(
  points: readonly GastroMapPoint[],
  filters: GastroMapFilters,
): GastroMapPoint[] {
  if (!hasActiveGastroMapFilters(filters)) return [...points];
  const query = normalizeGastroMapText(filters.query);
  const subs = new Set(filters.subcategoryIds);
  const tags = new Set(filters.tagIds);
  return points.filter((p) => {
    if (filters.city != null && normalizeGastroMapText(p.city) !== filters.city) return false;
    if (subs.size > 0 && !p.subcategories.some((s) => subs.has(s.id))) return false;
    if (tags.size > 0 && !p.tags.some((t) => tags.has(t.id))) return false;
    if (query && !normalizeGastroMapText(p.name).includes(query)) return false;
    return true;
  });
}

export type GastroMapFilterOptions = {
  cities: Array<{ key: string; label: string; count: number }>;
  subcategories: Array<{ id: string; name: string; count: number }>;
  tags: Array<{ id: string; name: string; count: number }>;
};

/** Options come from the whole payload (not the filtered one) so they never vanish while filtering. */
export function buildGastroMapFilterOptions(points: readonly GastroMapPoint[]): GastroMapFilterOptions {
  const cities = new Map<string, { key: string; label: string; count: number }>();
  const subcategories = new Map<string, { id: string; name: string; count: number }>();
  const tags = new Map<string, { id: string; name: string; count: number }>();

  for (const p of points) {
    const cityLabel = p.city?.trim();
    if (cityLabel) {
      const key = normalizeGastroMapText(cityLabel);
      const entry = cities.get(key);
      if (entry) entry.count += 1;
      else cities.set(key, { key, label: cityLabel, count: 1 });
    }
    for (const s of p.subcategories) {
      const entry = subcategories.get(s.id);
      if (entry) entry.count += 1;
      else subcategories.set(s.id, { id: s.id, name: s.name, count: 1 });
    }
    for (const t of p.tags) {
      const entry = tags.get(t.id);
      if (entry) entry.count += 1;
      else tags.set(t.id, { id: t.id, name: t.name, count: 1 });
    }
  }

  const byLabel = <T extends { count: number }>(label: (x: T) => string) =>
    (a: T, b: T) => b.count - a.count || label(a).localeCompare(label(b), 'es');
  return {
    cities: [...cities.values()].sort(byLabel((c) => c.label)),
    subcategories: [...subcategories.values()].sort(byLabel((s) => s.name)),
    tags: [...tags.values()].sort(byLabel((t) => t.name)),
  };
}

export function toggleGastroMapFilterValue(values: readonly string[], value: string): string[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}
