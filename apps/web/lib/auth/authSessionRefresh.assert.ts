/**
 * V3.4-E3.2 — Web (NextAuth + ApiClient + Coordinator + QueryIdentity) & Scanner V3
 * (CSRF + HttpOnly cookie + busy deferral + offline reconnect sync) integration assertions.
 *
 * Run: pnpm --filter api run test:web-e32-auth-refresh
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NextRequest } from 'next/server';
import { ApiClient, ApiClientError } from '../api/client';
import { API_TOKEN_REJECTED_MESSAGE, shouldProactivelyRefreshApiToken } from './apiSessionExpiry';
import { authOptions } from './config';
import { maybeRefreshNextAuthJwt, revokeBackendSessionOnSignOut } from './serverRefresh';
import {
  notifyWebExplicitLogout,
  publishWebAuthBroadcast,
  readLatestCoordinatedAccessToken,
  requestWebTokenRefresh,
  subscribeWebAuthBroadcast,
  syncCoordinatorFromSession,
} from './clientRefreshCoordinator';
import { resolveQueryIdentity, shouldResetQueriesOnIdentityChange } from '../query/queryIdentity';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const makeJwt = (payload: object) =>
  `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.sig`;

const webRoot = resolve(__dirname, '../..');
const scannerRoot = resolve(__dirname, '../../../scanner');

async function main() {
  const nowSec = Math.floor(Date.now() / 1000);
  const EXPIRED_ACCESS = makeJwt({ sub: 'u1', role: 'GASTRO_OWNER', sid: 'sid-1', exp: nowSec - 60 });
  const NEAR_EXPIRY_ACCESS = makeJwt({ sub: 'u1', role: 'GASTRO_OWNER', sid: 'sid-1', exp: nowSec + 45 });
  const FRESH_ACCESS_1 = makeJwt({ sub: 'u1', role: 'GASTRO_OWNER', sid: 'sid-1', exp: nowSec + 900 });
  const FRESH_ACCESS_2 = makeJwt({ sub: 'u1', role: 'GASTRO_OWNER', sid: 'sid-1', exp: nowSec + 950 });
  const SECRET_RT_1 = 'sid-1.secret_one_012345678901234567890123456789';
  const SECRET_RT_2 = 'sid-1.secret_two_012345678901234567890123456789';

  assert(shouldProactivelyRefreshApiToken(EXPIRED_ACCESS), 'expired JWT triggers proactive refresh');
  assert(shouldProactivelyRefreshApiToken(NEAR_EXPIRY_ACCESS), 'near-expiry JWT (<2m) triggers proactive refresh');
  assert(!shouldProactivelyRefreshApiToken(FRESH_ACCESS_1), 'fresh 15m JWT does not trigger premature refresh');

  // 1. NextAuth server-side custody & zero refreshToken exposure in session.user (Condition #5)
  let backendRefreshCalls = 0;
  let backendLogoutCalls = 0;
  let refreshMode: 'ok' | '503' | '401' = 'ok';

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, 'http://localhost:3000');

    if (url.pathname === '/auth/refresh') {
      backendRefreshCalls += 1;
      if (refreshMode === '503') {
        return new Response(JSON.stringify({ message: 'Unavailable' }), { status: 503 });
      }
      if (refreshMode === '401') {
        return new Response(
          JSON.stringify({ code: 'SESSION_REVOKED', message: 'Revoked' }),
          { status: 401 },
        );
      }
      return new Response(
        JSON.stringify({
          token: FRESH_ACCESS_1,
          refreshToken: SECRET_RT_2,
          accessTokenExpiresAt: new Date((nowSec + 900) * 1000).toISOString(),
          sessionExpiresAt: new Date((nowSec + 604800) * 1000).toISOString(),
          user: {
            id: 'u1',
            tenantId: 'tenant-demo',
            email: 'owner@demo.local',
            role: 'GASTRO_OWNER',
            status: 'ACTIVE',
            firstName: 'Ana',
            lastName: 'Gomez',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname === '/auth/login') {
      return new Response(
        JSON.stringify({
          token: FRESH_ACCESS_1,
          refreshToken: SECRET_RT_1,
          accessTokenExpiresAt: new Date((nowSec + 900) * 1000).toISOString(),
          sessionExpiresAt: new Date((nowSec + 604800) * 1000).toISOString(),
          user: {
            id: 'u1',
            tenantId: 'tenant-demo',
            email: 'scanner1@demo.local',
            username: 'scanner1',
            role: 'SCANNER',
            status: 'ACTIVE',
            firstName: 'Door',
            lastName: 'One',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname === '/auth/logout') {
      backendLogoutCalls += 1;
      return new Response(JSON.stringify({ revoked: true }), { status: 200 });
    }

    return new Response(JSON.stringify({ message: 'unhandled', method: init?.method }), { status: 404 });
  }) as typeof fetch;

  // Server single-flight dedup: 4 concurrent server calls with same refreshToken -> 1 /auth/refresh
  const [jwtA, jwtB, jwtC, jwtD] = await Promise.all([
    maybeRefreshNextAuthJwt({ userId: 'u1', accessToken: EXPIRED_ACCESS, refreshToken: SECRET_RT_1 }),
    maybeRefreshNextAuthJwt({ userId: 'u1', accessToken: EXPIRED_ACCESS, refreshToken: SECRET_RT_1 }),
    maybeRefreshNextAuthJwt({ userId: 'u1', accessToken: EXPIRED_ACCESS, refreshToken: SECRET_RT_1 }),
    maybeRefreshNextAuthJwt({ userId: 'u1', accessToken: EXPIRED_ACCESS, refreshToken: SECRET_RT_1 }),
  ]);
  assert(backendRefreshCalls === 1, `server single-flight deduplicated 4 concurrent calls into 1 (got ${backendRefreshCalls})`);
  assert(jwtA.accessToken === FRESH_ACCESS_1 && jwtB.refreshToken === SECRET_RT_2, 'rotated tokens stored in server JWT');

  // Verify NextAuth `session()` callback strips refreshToken completely
  const exposedSession = await authOptions.callbacks!.session!({
    session: {
      expires: new Date(Date.now() + 86400_000).toISOString(),
      user: { name: 'Ana', email: 'owner@demo.local', refreshToken: 'SHOULD_BE_REMOVED' } as never,
    },
    token: jwtA,
    user: undefined as never,
    newSession: undefined,
    trigger: 'update',
  });
  const serializedSession = JSON.stringify(exposedSession);
  assert(!serializedSession.includes(SECRET_RT_2) && !serializedSession.includes('refreshToken'), 'refreshToken is NEVER serialized in session or session.user');
  const exposedUser = exposedSession.user as { accessToken?: string } | undefined;
  assert(exposedUser?.accessToken === FRESH_ACCESS_1, 'fresh accessToken is delivered to client session');

  // Transient 503 preserves refreshToken inside JWE
  refreshMode = '503';
  const afterTransient = await maybeRefreshNextAuthJwt(
    { userId: 'u1', accessToken: EXPIRED_ACCESS, refreshToken: SECRET_RT_2 },
    { forceRefresh: true },
  );
  assert(afterTransient.refreshToken === SECRET_RT_2 && !afterTransient.sessionError, 'transient 503 keeps refreshToken intact in JWE');

  // Terminal 401 wipes refreshToken & sets SESSION_EXPIRED
  refreshMode = '401';
  const afterRevoke = await maybeRefreshNextAuthJwt(
    { userId: 'u1', accessToken: EXPIRED_ACCESS, refreshToken: SECRET_RT_2 },
    { forceRefresh: true },
  );
  assert(afterRevoke.refreshToken === undefined && afterRevoke.sessionError === 'SESSION_EXPIRED', 'terminal 401 clears refreshToken and marks SESSION_EXPIRED');

  // Legacy cookie without refreshToken never hits /auth/refresh (Condition #2)
  const callsBeforeLegacy = backendRefreshCalls;
  const legacyExpired = await maybeRefreshNextAuthJwt({ userId: 'u1', accessToken: EXPIRED_ACCESS });
  assert(backendRefreshCalls === callsBeforeLegacy && legacyExpired.sessionError === 'SESSION_EXPIRED', 'legacy JWT without refreshToken never calls /auth/refresh and expires cleanly');

  // signOut revokes backend session
  await revokeBackendSessionOnSignOut({ refreshToken: SECRET_RT_1, accessToken: FRESH_ACCESS_1 });
  assert(backendLogoutCalls === 1, 'signOut revokes backend session via POST /auth/logout');

  // 2. Client single-flight + sensitive mutation safety (Condition #6) + no infinite loops
  let sessionUpdates = 0;
  let getCalls = 0;
  let claimPostCalls = 0;
  let paymentPostCalls = 0;
  let currentToken: string | null = NEAR_EXPIRY_ACCESS;

  syncCoordinatorFromSession({
    expires: new Date(Date.now() + 86400_000).toISOString(),
    user: { userId: 'u1', accessToken: NEAR_EXPIRY_ACCESS, role: 'GASTRO_OWNER', tenantId: 'tenant-demo' },
  });

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? null;

    if (url.pathname === '/public/events' && method === 'GET') {
      getCalls += 1;
      if (auth === `Bearer ${FRESH_ACCESS_2}` || auth === null) {
        return new Response(JSON.stringify({ data: [{ id: 'ev-1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ code: 'UNAUTHORIZED', message: API_TOKEN_REJECTED_MESSAGE }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname === '/public/gastro-discounts/disc-1/claim' && method === 'POST') {
      claimPostCalls += 1;
      if (auth === `Bearer ${FRESH_ACCESS_2}`) {
        return new Response(JSON.stringify({ claimId: 'claim-1', accessToken: 'qr-tok' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({ code: 'UNAUTHORIZED', message: API_TOKEN_REJECTED_MESSAGE }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname === '/orders/ord-1/pay' && method === 'POST') {
      paymentPostCalls += 1;
      // Simulate mid-flight revocation after preflight thought token was fresh!
      return new Response(
        JSON.stringify({ code: 'UNAUTHORIZED', message: 'Session has been revoked' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  let bearerRejections = 0;
  const apiClient = new ApiClient({
    baseUrl: 'http://api.local',
    getAuth: async () => ({
      token: readLatestCoordinatedAccessToken(currentToken),
      userId: 'u1',
    }),
    refreshAuth: async ({ reason, staleToken }) =>
      requestWebTokenRefresh({
        reason: reason === 'proactive' ? 'proactive' : 'reactive_401',
        staleToken,
        updateSession: async () => {
          sessionUpdates += 1;
          await new Promise((r) => setTimeout(r, 20));
          currentToken = FRESH_ACCESS_2;
          return {
            expires: new Date(Date.now() + 86400_000).toISOString(),
            user: {
              userId: 'u1',
              accessToken: FRESH_ACCESS_2,
              role: 'GASTRO_OWNER',
              tenantId: 'tenant-demo',
            },
          };
        },
      }),
    onBearerRejected: () => {
      bearerRejections += 1;
    },
  });

  // 4 concurrent GETs + 1 QR claim POST while token is near expiry -> 1 single-flight refresh, QR claim sent ONCE!
  const [r1, r2, r3, r4, claimRes] = await Promise.all([
    apiClient.get<{ data: Array<{ id: string }> }>('/public/events'),
    apiClient.get<{ data: Array<{ id: string }> }>('/public/events'),
    apiClient.get<{ data: Array<{ id: string }> }>('/public/events'),
    apiClient.get<{ data: Array<{ id: string }> }>('/public/events'),
    apiClient.post<{ claimId: string }>('/public/gastro-discounts/disc-1/claim', { email: 'a@b.c' }),
  ]);
  assert(sessionUpdates === 1, `client single-flight deduplicated 5 concurrent calls into 1 refresh (got ${sessionUpdates})`);
  assert(r1.data.length === 1 && r4.data.length === 1 && getCalls === 4, 'all 4 GETs succeeded with refreshed token');
  assert(claimRes.claimId === 'claim-1' && claimPostCalls === 1, 'QR claim POST refreshed pre-flight and executed ONCE');
  assert(bearerRejections === 0, 'successful refresh never triggers session-expired rejection');

  // Sensitive mutation rejected mid-flight (POST /orders/ord-1/pay -> 401) MUST NEVER be re-sent!
  let payErr: unknown = null;
  try {
    await apiClient.post('/orders/ord-1/pay', { amount: 5000 });
  } catch (e) {
    payErr = e;
  }
  assert(payErr instanceof ApiClientError && payErr.status === 401, 'rejected payment POST surfaces 401 to caller');
  assert(paymentPostCalls === 1, `sensitive payment POST was NEVER replayed automatically (calls=${paymentPostCalls})`);

  // Unrecoverable refresh fallback on /public/events: no infinite loop, falls back to anonymous 200, notifies once
  const failingClient = new ApiClient({
    baseUrl: 'http://api.local',
    getAuth: async () => ({ token: EXPIRED_ACCESS, userId: 'u1' }),
    refreshAuth: async () => ({ status: 'unrecoverable', token: null }),
    onBearerRejected: () => {
      bearerRejections += 1;
    },
  });
  const guestFallback = await failingClient.get<{ data: Array<{ id: string }> }>('/public/events');
  assert(guestFallback.data.length === 1 && Number(bearerRejections) === 1, 'unrecoverable refresh on /public/events falls back to guest 200 and notifies watcher once');

  // Multi-tab listener receives broadcast cleanly
  const receivedBroadcasts: string[] = [];
  const unsub = subscribeWebAuthBroadcast((msg) => receivedBroadcasts.push(msg.type));
  publishWebAuthBroadcast({
    type: 'TOKEN_REFRESHED',
    userId: 'u1',
    accessToken: FRESH_ACCESS_2,
    role: 'GASTRO_OWNER',
    tenantId: 'tenant-demo',
  });
  unsub();

  // SEC-E32-07: Transient 502/503 (`updateSession` returning `null`) MUST return `transient_failure`
  // and NEVER destroy the Web session, whereas an unauthenticated `{}` returns `unrecoverable`!
  syncCoordinatorFromSession({
    expires: new Date(Date.now() + 86400_000).toISOString(),
    user: { userId: 'u-transient', accessToken: NEAR_EXPIRY_ACCESS },
  } as never);
  const transientResult = await requestWebTokenRefresh({
    reason: 'proactive',
    staleToken: NEAR_EXPIRY_ACCESS,
    updateSession: async () => null,
  });
  assert(
    transientResult.status === 'transient_failure' && transientResult.token === null,
    'transient null from updateSession (502/503/network) returns transient_failure without wiping session',
  );

  // Explicit logout clears cachedAccessToken immediately across tabs (`null` blocks stale fallbackToken!)
  syncCoordinatorFromSession({
    expires: new Date(Date.now() + 86400_000).toISOString(),
    user: { userId: 'u1', accessToken: FRESH_ACCESS_2 },
  } as never);
  notifyWebExplicitLogout();
  assert(
    readLatestCoordinatedAccessToken(FRESH_ACCESS_2) === null,
    'notifyWebExplicitLogout immediately invalidates cachedAccessToken across tabs',
  );

  // Query identity: same user+role keeps cache; role change resets cache!
  const idGastro1 = resolveQueryIdentity('authenticated', {
    user: { userId: 'u1', tenantId: 'tenant-demo', role: 'GASTRO_OWNER' },
  });
  const idGastro2 = resolveQueryIdentity('authenticated', {
    user: { userId: 'u1', tenantId: 'tenant-demo', role: 'GASTRO_OWNER' },
  });
  const idDowngraded = resolveQueryIdentity('authenticated', {
    user: { userId: 'u1', tenantId: 'tenant-demo', role: 'USER' },
  });
  assert(!shouldResetQueriesOnIdentityChange(idGastro1, idGastro2), 'silent refresh with same role keeps React Query cache');
  assert(shouldResetQueriesOnIdentityChange(idGastro1, idDowngraded), 'role change on refresh resets role-dependent React Query cache');

  // 3. Static architecture guards across Web and Scanner source files
  const reposCtxSrc = readFileSync(join(webRoot, 'repositories/context.tsx'), 'utf8');
  assert(/useMemo\([\s\S]*?\},\s*\[reposProp\]\)/.test(reposCtxSrc), 'RepositoriesProvider memoizes ApiRepository independent of session object');
  const scannerSessionSrc = readFileSync(join(scannerRoot, 'lib/auth/session.ts'), 'utf8');
  assert(
    !scannerSessionSrc.includes('scanner:refreshToken') &&
      !scannerSessionSrc.includes('deleteDatabase'),
    'scanner session storage never stores refreshToken or deletes IndexedDB offline queue',
  );
  const scannerRefreshSrc = readFileSync(join(scannerRoot, 'lib/auth/scanner-refresh.ts'), 'utf8');
  assert(scannerRefreshSrc.includes('!navigator.onLine') && scannerRefreshSrc.includes('isScannerBusy()'), 'scanner refresh enforces offline guard and busy deferral');
  const scannerSyncSrc = readFileSync(join(scannerRoot, 'lib/hooks/use-offline-sync.ts'), 'utf8');
  assert(scannerSyncSrc.indexOf('ensureFreshScannerToken') < scannerSyncSrc.indexOf('syncOfflineValidations('), 'scanner offline reconnect refreshes token BEFORE syncing queued validations');

  console.log('\nALL V3.4 E3.2 WEB ASSERTIONS PASSED.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
