/**
 * V3.4-E3.1 — Gastro category rails: stale API session, error vs empty, retries, refetch,
 * category change and static guards. Real ApiClient + ApiRepository + QueryClient over a stub fetch.
 * Carruseles gastro: sesión de API vencida, error vs vacío, reintentos, refetch y guardas.
 *
 * Run: pnpm --filter api run test:web-e31-gastro-public-rails
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { QueryClient } from '@tanstack/react-query';
import { ApiClient, ApiClientError } from '../api/client';
import { ApiRepository } from '../../repositories/ApiRepository';
import {
  API_TOKEN_REJECTED_MESSAGE,
  isApiBearerRejection,
  isApiTokenExpired,
  msUntilApiTokenExpiry,
  readApiTokenExpiryMs,
} from '../auth/apiSessionExpiry';
import { QUERY_MAX_RETRIES, shouldRetryQuery } from '../query/queryRetry';
import { categoryLandingKeys, publicGastroKeys } from '../query/keys';
import { isPublicContentQueryKey } from '../query/publicFreshness';
import { resolveCategoryLandingStatus } from './categoryLandingStatus';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

const webRoot = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(join(webRoot, rel), 'utf8');

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (payload: object) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.sig`;
const NOW = Date.now();
const EXPIRED = jwt({ sub: 'u1', role: 'GASTRO_OWNER', exp: Math.floor(NOW / 1000) - 3600 });
const VALID = jwt({ sub: 'u1', role: 'GASTRO_OWNER', exp: Math.floor(NOW / 1000) + 3600 });

type Call = { path: string; auth: string | null };
const calls: Call[] = [];
let railsFail500 = false;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const local = (id: string) => ({ id, title: id, startAt: '2026-01-01T03:00:00.000Z', category: 'gastro' });

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? null;
  calls.push({ path: url.pathname, auth });
  if (url.pathname === '/public/gastro-discounts') return json(200, { data: [{ id: 'd1' }] });
  if (url.pathname === '/public/events') {
    if (auth === `Bearer ${EXPIRED}`) {
      return json(401, { statusCode: 401, code: 'UNAUTHORIZED', message: API_TOKEN_REJECTED_MESSAGE });
    }
    if (railsFail500) return json(500, { statusCode: 500, message: 'boom' });
    const category = url.searchParams.get('category');
    const data = category === 'gastro' ? [local('local-a'), local('local-b-same-owner')] : [];
    return json(200, { data, meta: { page: 1, limit: 20, total: data.length, totalPages: 1 } });
  }
  return json(404, { message: 'not stubbed' });
}) as typeof fetch;

async function main() {
  // ---------- Token expiry helpers ----------
  assert(readApiTokenExpiryMs(VALID) === (Math.floor(NOW / 1000) + 3600) * 1000, 'exp is read from the JWT payload (ms)');
  assert(isApiTokenExpired(EXPIRED, NOW) && !isApiTokenExpired(VALID, NOW), 'expired vs valid token');
  assert((msUntilApiTokenExpiry(VALID, NOW) ?? 0) > 3_500_000, 'time left until expiry is positive for a valid token');
  for (const opaque of [null, undefined, '', 'dev-user-id', 'a.b.c', jwt({ sub: 'no-exp' })]) {
    assert(!isApiTokenExpired(opaque, NOW) && readApiTokenExpiryMs(opaque) === null, `opaque/no-exp token never ends the session (${String(opaque).slice(0, 12)})`);
  }
  const rejected = { code: 'UNAUTHORIZED', message: API_TOKEN_REJECTED_MESSAGE };
  assert(isApiBearerRejection(401, rejected, true), '401 + rejected message + Bearer sent → session rejection');
  assert(!isApiBearerRejection(401, rejected, false), 'guest 401 (no Bearer) is not a session rejection');
  assert(!isApiBearerRejection(401, { message: 'Invalid credentials' }, true), 'other 401 messages (login) are ignored');
  assert(!isApiBearerRejection(403, rejected, true), '403 (forbidden role) never ends the session');

  // ---------- Retry policy ----------
  assert(!shouldRetryQuery(0, new ApiClientError('x', 401)), '401 is never retried');
  assert(shouldRetryQuery(0, new ApiClientError('x', 500)) && !shouldRetryQuery(QUERY_MAX_RETRIES, new ApiClientError('x', 500)), '5xx keeps the 3 default retries');
  assert(shouldRetryQuery(1, new TypeError('fetch failed')), 'network errors keep retrying');

  // ---------- Production symptom with real client + repository + QueryClient ----------
  let token: string | null = EXPIRED;
  let rejections = 0;
  const client = new ApiClient({
    baseUrl: 'http://api.test',
    getAuth: async () => ({ token, userId: 'u1' }),
    onBearerRejected: () => {
      rejections += 1;
    },
  });
  const repos = new ApiRepository({ client, defaultTenantId: 'tenant-a' });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: shouldRetryQuery, retryDelay: 0 } } });
  const T = 'tenant-a';
  const railKey = categoryLandingKeys.carousel(T, 'gastro', 'recent', '');
  const railFn = () => repos.events.list({ tenantId: T, category: 'gastro', sort: 'recent', limit: 20, page: 1 });
  const discountsFn = () => repos.publicGastro.listPublishedDiscounts({ tenantId: T, limit: 50 });

  await qc.prefetchQuery({ queryKey: railKey, queryFn: railFn });
  await qc.prefetchQuery({ queryKey: ['gastro-discounts', 'list', T, ''], queryFn: discountsFn });
  const rail = qc.getQueryState(railKey)!;
  const discounts = qc.getQueryData<{ data: unknown[] }>(['gastro-discounts', 'list', T, ''])!;
  const railCalls = calls.filter((c) => c.path === '/public/events').length;
  assert(rail.status === 'error' && discounts.data.length === 1, 'REPRO: stale token → rails error while discounts load');
  assert(railCalls === 1, `REPRO: a rejected token is requested once, no retry storm (${railCalls})`);
  assert(rejections === 1, 'REPRO: the client reports the Bearer rejection (watcher ends the session)');
  assert(
    resolveCategoryLandingStatus({ visibleSectionCount: 0, isLoading: false, hasError: true, hasOtherContent: true }) === 'error',
    'FIX: failed rails + visible discounts → error with retry, never the empty message',
  );

  // Re-login (fresh token) → targeted refetch restores the rails.
  token = VALID;
  await qc.refetchQueries({ queryKey: railKey });
  const restored = qc.getQueryData<{ data: Array<{ id: string }> }>(railKey)!;
  assert(qc.getQueryState(railKey)!.status === 'success' && restored.data.length === 2, 'refetch with a valid token restores the rails');
  assert(restored.data.map((d) => d.id).join() === 'local-a,local-b-same-owner', 'two locals of the same owner stay two cards');
  assert(
    resolveCategoryLandingStatus({ visibleSectionCount: 2, isLoading: false, hasError: false, hasOtherContent: true }) === 'ready',
    'locals and discounts coexist → ready',
  );
  await qc.refetchQueries({ queryKey: railKey });
  assert(qc.getQueryData<{ data: unknown[] }>(railKey)!.data.length === 2, 'a second refetch keeps the data (no flicker to empty)');
  assert(rejections === 1, 'valid token never reports a rejection');

  // Transient 5xx: default retries, then error (not empty); data kept for an already loaded rail.
  railsFail500 = true;
  const before = calls.length;
  const freshKey = categoryLandingKeys.carousel(T, 'gastro', 'top-rated', '');
  await qc.prefetchQuery({ queryKey: freshKey, queryFn: railFn });
  assert(calls.length - before === 1 + QUERY_MAX_RETRIES && qc.getQueryState(freshKey)!.status === 'error', '5xx: 1 try + 3 retries, then error');
  await qc.refetchQueries({ queryKey: railKey }).catch(() => undefined);
  assert(qc.getQueryData<{ data: unknown[] }>(railKey)!.data.length === 2, '5xx on refetch keeps the previously loaded locals');
  railsFail500 = false;

  // ---------- Empty / loading / category change ----------
  assert(resolveCategoryLandingStatus({ visibleSectionCount: 0, isLoading: false, hasError: false, hasOtherContent: false }) === 'empty', 'truly empty category → empty message');
  assert(resolveCategoryLandingStatus({ visibleSectionCount: 0, isLoading: true, hasError: true, hasOtherContent: false }) === 'loading', 'still loading → never empty/error yet');
  assert(resolveCategoryLandingStatus({ visibleSectionCount: 0, isLoading: false, hasError: false, hasOtherContent: true }) === 'ready', 'no locals but discounts visible → no contradictory empty message');
  const rentalKey = categoryLandingKeys.carousel(T, 'rental', 'recent', '');
  assert(JSON.stringify(rentalKey) !== JSON.stringify(railKey), 'category change → different query key (no cross-category reuse)');
  await qc.prefetchQuery({ queryKey: rentalKey, queryFn: () => repos.events.list({ tenantId: T, category: 'rental', sort: 'recent', limit: 20, page: 1 }) });
  assert(qc.getQueryData<{ data: unknown[] }>(rentalKey)!.data.length === 0 && qc.getQueryData<{ data: unknown[] }>(railKey)!.data.length === 2, 'rental empty does not touch the gastro cache');
  assert(
    JSON.stringify(categoryLandingKeys.carousel('tenant-b', 'gastro', 'recent', '')) !== JSON.stringify(railKey),
    'cross-tenant: the tenant is part of the rail key',
  );
  for (const key of [railKey, rentalKey, publicGastroKeys.map(T)]) {
    assert(isPublicContentQueryKey(key), `E3 freshness still treats ${JSON.stringify(key.slice(0, 3))} as public`);
  }

  // ---------- Static guards ----------
  const providers = read('app/providers.tsx');
  assert(/retry:\s*shouldRetryQuery/.test(providers), 'providers: React Query uses the 401-aware retry');
  assert(/<ToastProvider>\s*<ApiSessionExpiryWatcher \/>/.test(providers), 'providers: the watcher lives inside ToastProvider');
  const watcher = read('components/auth/ApiSessionExpiryWatcher.tsx');
  assert(!/setInterval/.test(watcher) && /signOut\(\{ redirect: false \}\)/.test(watcher), 'watcher: one timer, no polling, sign-out without redirect');
  assert(/onBearerRejected/.test(read('repositories/context.tsx')), 'repositories: the client reports Bearer rejections');
  const hook = read('lib/query/useCategoryCarousels.ts');
  const filterBlock = hook.slice(hook.indexOf('if (filterMode && activeSubcategory) {'), hook.indexOf('const out: CategoryCarouselSection[]'));
  assert(filterBlock.length > 0 && !filterBlock.includes('shouldRenderSubcategoryRail'), 'picked subcategory: no ≥5 threshold (1–4 locals are shown)');
  assert((hook.match(/shouldRenderSubcategoryRail\(/g) ?? []).length === 1, 'the ≥5 threshold still gates the extra subcategory rails');
  assert(
    /failedRailQueries = railQueries\.filter\(\(q\) => q\.isError\)/.test(hook) && /discountsQuery\.isError \? \[discountsQuery\]/.test(hook),
    'retry refetches only the failed rails (+ discounts if they failed), never the whole cache',
  );
  for (const file of ['components/categories/CategoryLandingPage.tsx', 'components/events/discovery/EventDiscoveryContent.tsx']) {
    const src = read(file);
    assert(src.indexOf('CategoryLoadError') > -1 && src.indexOf('isError') < src.lastIndexOf('No hay contenido disponible'), `${file}: error branch before the empty message`);
  }
  const errorBlock = read('components/categories/CategoryLoadError.tsx');
  assert(/min-h-\[44px\]/.test(errorBlock) && /role="alert"/.test(errorBlock), 'mobile + desktop: retry target ≥ 44 px, announced as alert');
  assert(!/sm:hidden|md:hidden|lg:hidden/.test(errorBlock), 'error block is the same on mobile and desktop');

  console.log('\nOK: v3.4 E3.1 gastro public rails (web)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
