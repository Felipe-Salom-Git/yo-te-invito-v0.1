/**
 * V3.4-E3 — Public content freshness: which queries count as public, what a mutation / tab return refreshes,
 * cache reset on identity change, and static guards on server caches (Data Cache, sitemap, API header).
 * Frescura del contenido público: predicado, invalidación, reset por identidad y guardas estáticas.
 * Run: pnpm --filter api run test:web-public-freshness
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import {
  activityCouponsKeys,
  adminEventsKeys,
  categoryBannersKeys,
  categoryLandingKeys,
  eventsKeys,
  exploreKeys,
  gastroKeys,
  homeKeys,
  mePortalKeys,
  producerDashboardKeys,
  producersKeys,
  publicGastroKeys,
  publicLegalDocumentsKeys,
  publicConsentKeys,
  reviewsKeys,
  subcategoriesKeys,
  ticketTypesKeys,
  ticketsKeys,
} from './keys';
import {
  PUBLIC_CONTENT_STALE_TIME_MS,
  isPublicContentQueryKey,
  markPublicQueriesStale,
  refreshStalePublicQueries,
  shouldRefreshPublicContentOnReturn,
} from './publicFreshness';
import {
  ANONYMOUS_QUERY_IDENTITY,
  resolveQueryIdentity,
  shouldResetQueriesOnIdentityChange,
} from './queryIdentity';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

const webRoot = resolve(__dirname, '../..');
const repoRoot = resolve(webRoot, '../..');
const read = (rel: string) => readFileSync(join(webRoot, rel), 'utf8');

async function main() {
  // ---------- Public vs private keys (real factories) ----------
  const T = 'tenant-a';
  const publicKeys: Array<[string, readonly unknown[]]> = [
    ['home trending rail', homeKeys.trending(T)],
    ['home category rail', homeKeys.category(T, 'gastro')],
    ['explore search', exploreKeys.all],
    ['events list', eventsKeys.list(T, 1, 8)],
    ['event detail (ficha)', eventsKeys.detail('evt-1', T)],
    ['gastro map points', publicGastroKeys.map(T)],
    ['gastro ficha', publicGastroKeys.detail('loc-1', T)],
    ['gastro discounts (public)', publicGastroKeys.discounts('loc-1', T)],
    ['category landing rails', categoryLandingKeys.rails(T, 'rental')],
    ['category banners (public)', categoryBannersKeys.public(T, 'event')],
    ['subcategories (public)', subcategoriesKeys.public(T, 'gastro')],
    ['explore suggestions', exploreKeys.suggestions(T, 'pi', 5)],
    ['activity coupons (public)', activityCouponsKeys.publicByEvent(T, 'evt-1')],
    ['public reviews', reviewsKeys.publicV2('gastro', 'loc-1', T, 1)],
    ['producer public profile', producersKeys.detail('prod-1')],
    ['public legal document', publicLegalDocumentsKeys.all],
    ['public consent text', publicConsentKeys.text()],
    ['related rail on fichas', ['events', 'related', T, 'gastro']],
    ['public ticket types', ticketTypesKeys.byEvent('evt-1')],
  ];
  for (const [label, key] of publicKeys) assert(isPublicContentQueryKey(key), `public: ${label}`);

  const privateKeys: Array<[string, readonly unknown[]]> = [
    ['admin events', adminEventsKeys.all],
    ['gastro portal local', gastroKeys.local('p1')],
    ['producer dashboard', producerDashboardKeys.metrics()],
    ['producer my-profile', producersKeys.myProfile()],
    ['me portal', mePortalKeys.all],
    ['my tickets', ticketsKeys.all],
    ['activity coupons admin', activityCouponsKeys.adminList('op-1')],
    ['activity coupons me', activityCouponsKeys.me()],
    ['category banners admin', categoryBannersKeys.admin('event')],
    ['subcategories admin', subcategoriesKeys.admin('gastro')],
    ['producer portal event', ['event', 'producer', 'evt-1']],
    ['producer portal events list', ['events', 'producer', 'prod-1', T]],
    ['admin event detail', ['events', 'detail', 'evt-1']],
    ['producer ticket types', ticketTypesKeys.producerByEvent('evt-1')],
  ];
  for (const [label, key] of privateKeys) assert(!isPublicContentQueryKey(key), `private: ${label}`);

  assert(
    JSON.stringify(publicGastroKeys.map('tenant-a')) !== JSON.stringify(publicGastroKeys.map('tenant-b')),
    'map cache entries are per tenant (no cross-tenant reuse)',
  );

  // ---------- Return-to-view refresh paths ----------
  assert(shouldRefreshPublicContentOnReturn('/gastronomicos/mapa'), 'map refreshes on tab return');
  assert(shouldRefreshPublicContentOnReturn('/home'), 'home refreshes on tab return');
  assert(!shouldRefreshPublicContentOnReturn('/checkout'), 'checkout never refreshes on return');
  assert(!shouldRefreshPublicContentOnReturn('/checkout/success'), 'checkout subpaths never refresh');
  assert(!shouldRefreshPublicContentOnReturn(null), 'unknown path does nothing');

  // ---------- QueryClient behaviour ----------
  {
    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: PUBLIC_CONTENT_STALE_TIME_MS, retry: false } },
    });
    const counts = { map: 0, admin: 0 };
    const mapFetches = () => counts.map;
    const adminFetches = () => counts.admin;
    const mapObserver = new QueryObserver(client, {
      queryKey: publicGastroKeys.map(T),
      queryFn: async () => ++counts.map,
    });
    const adminObserver = new QueryObserver(client, {
      queryKey: adminEventsKeys.all,
      queryFn: async () => ++counts.admin,
    });
    const unsubMap = mapObserver.subscribe(() => {});
    const unsubAdmin = adminObserver.subscribe(() => {});
    await new Promise((r) => setTimeout(r, 20));
    assert(mapFetches() === 1 && adminFetches() === 1, 'initial fetch for both');

    await refreshStalePublicQueries(client);
    assert(mapFetches() === 1, 'tab return within 30 s does not refetch fresh public data');

    await markPublicQueriesStale(client);
    assert(mapFetches() === 1, 'mutation success marks stale without an immediate request');
    assert(client.getQueryState(publicGastroKeys.map(T))?.isInvalidated === true, 'map query invalidated');
    assert(client.getQueryState(adminEventsKeys.all)?.isInvalidated !== true, 'admin query untouched');

    await refreshStalePublicQueries(client);
    assert(mapFetches() === 2, 'next tab return refetches the stale map (published / archived locals appear)');
    assert(adminFetches() === 1, 'portal/admin queries never refetched by the public policy');

    unsubMap();
    unsubAdmin();
    client.clear();
  }

  // ---------- Identity reset ----------
  assert(resolveQueryIdentity('loading', null) === null, 'loading session = unknown identity');
  assert(resolveQueryIdentity('unauthenticated', null) === ANONYMOUS_QUERY_IDENTITY, 'logged out = anonymous');
  assert(resolveQueryIdentity('authenticated', { user: { userId: 'u1' } }) === 'u1', 'user id identity');
  assert(!shouldResetQueriesOnIdentityChange(null, 'anonymous'), 'first resolution never resets');
  assert(!shouldResetQueriesOnIdentityChange('u1', 'u1'), 'same user keeps cache');
  assert(shouldResetQueriesOnIdentityChange('anonymous', 'u1'), 'login resets cache');
  assert(shouldResetQueriesOnIdentityChange('u1', 'anonymous'), 'logout resets cache');
  assert(shouldResetQueriesOnIdentityChange('u1', 'u2'), 'account switch resets cache');
  assert(!shouldResetQueriesOnIdentityChange('u1', null), 'session refetch (loading) does not reset');

  // ---------- Static guards ----------
  {
    const providers = read('app/providers.tsx');
    assert(/new MutationCache\(/.test(providers) && providers.includes('markPublicQueriesStale'), 'mutations mark public stale');
    assert(providers.includes('<QueryIdentityReset />'), 'identity reset mounted');
    assert(/refetchOnWindowFocus:\s*false/.test(providers), 'no blanket refetch-on-focus (portals untouched)');
    assert(read('app/(public)/layout.tsx').includes('<PublicContentFreshness />'), 'public layout mounts freshness');

    const mapHook = read('lib/query/useGastroMapPoints.ts');
    assert(/GASTRO_MAP_STALE_TIME_MS = 60_000/.test(mapHook), 'map stays fresh 60 s (was 5 min)');

    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap((f) => {
        const p = join(dir, f);
        return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
      });
    const offenders = [...walk(join(webRoot, 'app')), ...walk(join(webRoot, 'lib'))].filter(
      (f) => !f.endsWith('.assert.ts') && /revalidate:\s*60\b/.test(readFileSync(f, 'utf8')),
    );
    assert(offenders.length === 0, `no 60 s Data Cache on public server fetches (${offenders.join(', ')})`);

    const sitemap = read('app/sitemap.ts');
    assert(/export const dynamic = 'force-dynamic'/.test(sitemap), 'sitemap renders per request (no build-time API call)');
    assert(sitemap.includes('PUBLIC_SERVER_FETCH_INIT'), 'sitemap fetches skip the Data Cache');

    const nextConfig = read('next.config.js');
    assert(nextConfig.includes("source: '/home'") && nextConfig.includes('no-store'), 'discovery HTML keeps no-store');

    const middleware = readFileSync(join(repoRoot, 'apps/api/src/common/http/default-cache-control.middleware.ts'), 'utf8');
    assert(middleware.includes("'private, no-cache'"), 'API default Cache-Control private, no-cache (no shared cache)');
    const apiMain = readFileSync(join(repoRoot, 'apps/api/src/main.ts'), 'utf8');
    assert(apiMain.includes('app.use(defaultCacheControl)'), 'API middleware registered');
  }

  console.log('\nAll public freshness assertions passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
