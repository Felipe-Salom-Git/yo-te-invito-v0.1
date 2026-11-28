import type { Query, QueryClient } from '@tanstack/react-query';

/**
 * V3.4-E3 — Freshness policy for public (anonymous-visible) content.
 * Política de frescura del contenido público (carruseles, fichas, listados, mapa).
 *
 * - Public queries stay fresh for 30 s (shared default).
 * - Returning to a public view (tab visible again / bfcache restore) refetches only the public
 *   queries that are mounted AND stale. No polling, no reloads, portals untouched.
 * - Any successful mutation marks public queries stale without refetching right away, so the next
 *   public view brings the new data.
 */
export const PUBLIC_CONTENT_STALE_TIME_MS = 30_000;

/** Roots that only hold public content (second segment is a category / id, never a portal marker). */
const ALWAYS_PUBLIC_ROOTS = new Set<string>([
  'public',
  'home',
  'explore',
  'categoryLanding',
  'navbar',
  'publicPlatformConfig',
]);

/** Roots whose public variant is `[root, 'public', ...]` (the rest is admin). */
const PUBLIC_SUBKEY_ROOTS = new Set<string>([
  'activity-coupons',
  'subcategories',
  'contentTags',
  'categoryBanners',
  'categoryEditorialBanners',
]);

/** Mixed roots: public unless the second segment is a portal/admin marker. */
const MIXED_ROOTS = new Set<string>(['events', 'event', 'reviews', 'producers', 'ticketTypes']);

/** Second segments that turn a mixed root into a portal/admin query. */
const PRIVATE_SECOND_SEGMENTS = new Set<string>([
  'producer',
  'admin',
  'admin-list',
  'detail',
  'batch',
  'my-profile',
  'dashboard',
  'referrers',
  'reviews',
  'event-tickets',
  'date-change-requests',
  'referral-proposals',
  'referral-payment-requests',
  'referral-metrics',
  'onboarding-count',
  'me',
  'gastro',
]);

export function isPublicContentQueryKey(key: readonly unknown[]): boolean {
  const [root, second] = key;
  if (typeof root !== 'string') return false;
  if (ALWAYS_PUBLIC_ROOTS.has(root)) return true;
  if (PUBLIC_SUBKEY_ROOTS.has(root)) return second === 'public';
  if (root === 'producer') return key.length === 2 && typeof second === 'string' && !PRIVATE_SECOND_SEGMENTS.has(second);
  if (!MIXED_ROOTS.has(root)) return false;
  return !(typeof second === 'string' && PRIVATE_SECOND_SEGMENTS.has(second));
}

const isPublicQuery = (query: Query) => isPublicContentQueryKey(query.queryKey);

/** Paths where the return-to-view refresh never runs (payment in progress). */
const EXCLUDED_PATH_PREFIXES = ['/checkout'] as const;

export function shouldRefreshPublicContentOnReturn(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return !EXCLUDED_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Refetch mounted public queries that are already stale. / Solo activas y vencidas. */
export function refreshStalePublicQueries(queryClient: QueryClient): Promise<void> {
  return queryClient.refetchQueries({ type: 'active', stale: true, predicate: isPublicQuery });
}

/** Mark public queries stale without network now. / Marca vencidas sin pedir nada todavía. */
export function markPublicQueriesStale(queryClient: QueryClient): Promise<void> {
  return queryClient.invalidateQueries({ predicate: isPublicQuery, refetchType: 'none' });
}
