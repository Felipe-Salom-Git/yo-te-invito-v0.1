/**
 * V3.4-E3.2 — Scanner V3 independent auth assertions:
 * - CSRF protection (`X-YTI-Scanner-Auth: 1` + same-origin `Origin`)
 * - HttpOnly + SameSite=Strict `yti_scanner_rt` cookie custody (zero JS `refreshToken` leak)
 * - Offline mode (`!navigator.onLine`): zero network calls, preserves `scanner:token` & queue
 * - Busy mode (`isScannerBusy()`): background refresh defers while busy; unrecoverable termination waits until idle
 * - Reconnect sync (`reason: 'reconnect_sync'`): refreshes expired token BEFORE syncing offline scans
 *
 * Run: tsx --tsconfig ../scanner/tsconfig.json ../scanner/lib/auth/scannerAuthRefresh.assert.ts
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NextRequest } from 'next/server';
import { POST as scannerLoginRoute } from '../../app/api/scanner-auth/login/route';
import { POST as scannerRefreshRoute } from '../../app/api/scanner-auth/refresh/route';
import { POST as scannerLogoutRoute } from '../../app/api/scanner-auth/logout/route';
import {
  SCANNER_REFRESH_COOKIE_NAME,
  assertScannerCsrfProtection,
} from './scanner-cookie.server';
import { ensureFreshScannerToken, shouldProactivelyRefreshScannerToken } from './scanner-refresh';
import { getScannerSession, setScannerSession } from './session';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const makeJwt = (payload: object) =>
  `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.sig`;

// Minimal browser storage shim for Node test runner
const memLocal = new Map<string, string>();
const memSession = new Map<string, string>();
const makeStorage = (store: Map<string, string>): Storage => ({
  get length() {
    return store.size;
  },
  clear: () => store.clear(),
  getItem: (k: string) => store.get(k) ?? null,
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  removeItem: (k: string) => {
    store.delete(k);
  },
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
});

Object.defineProperty(globalThis, 'window', { value: globalThis, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: makeStorage(memLocal), configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: makeStorage(memSession), configurable: true });

let simulatedOnline = true;
Object.defineProperty(globalThis, 'navigator', {
  value: {
    get onLine() {
      return simulatedOnline;
    },
  },
  configurable: true,
});

const scannerRoot = resolve(__dirname, '../..');

async function main() {
  const nowSec = Math.floor(Date.now() / 1000);
  const EXPIRED_SCAN_JWT = makeJwt({ sub: 's1', role: 'SCANNER', sid: 'sid-s1', exp: nowSec - 120 });
  const FRESH_SCAN_JWT = makeJwt({ sub: 's1', role: 'SCANNER', sid: 'sid-s1', exp: nowSec + 43200 });
  const SECRET_RT_1 = 'sid-s1.scanner_secret_one_01234567890123456789012';
  const SECRET_RT_2 = 'sid-s1.scanner_secret_two_01234567890123456789012';

  assert(shouldProactivelyRefreshScannerToken(EXPIRED_SCAN_JWT), 'expired scanner JWT needs refresh');
  assert(!shouldProactivelyRefreshScannerToken(FRESH_SCAN_JWT), 'fresh 12h scanner JWT does not refresh early');

  let apiRefreshCalls = 0;
  let scannerRouteRefreshCalls = 0;

  globalThis.fetch = (async (input: string | URL | Request) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(rawUrl, 'http://scanner.local');

    if (url.pathname === '/auth/login') {
      return new Response(
        JSON.stringify({
          token: FRESH_SCAN_JWT,
          refreshToken: SECRET_RT_1,
          accessTokenExpiresAt: new Date((nowSec + 43200) * 1000).toISOString(),
          sessionExpiresAt: new Date((nowSec + 604800) * 1000).toISOString(),
          user: {
            id: 's1',
            tenantId: 'tenant-demo',
            email: 'scan@demo.local',
            username: 'scan_door',
            role: 'SCANNER',
            status: 'ACTIVE',
            firstName: 'Door',
            lastName: 'Scanner',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname === '/auth/refresh') {
      apiRefreshCalls += 1;
      return new Response(
        JSON.stringify({
          token: FRESH_SCAN_JWT,
          refreshToken: SECRET_RT_2,
          accessTokenExpiresAt: new Date((nowSec + 43200) * 1000).toISOString(),
          sessionExpiresAt: new Date((nowSec + 604800) * 1000).toISOString(),
          user: {
            id: 's1',
            tenantId: 'tenant-demo',
            email: 'scan@demo.local',
            username: 'scan_door',
            role: 'SCANNER',
            status: 'ACTIVE',
            firstName: 'Door',
            lastName: 'Scanner',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url.pathname === '/auth/logout') {
      return new Response(JSON.stringify({ revoked: true }), { status: 200 });
    }

    if (url.pathname === '/api/scanner-auth/refresh') {
      scannerRouteRefreshCalls += 1;
      return new Response(
        JSON.stringify({
          token: FRESH_SCAN_JWT,
          accessTokenExpiresAt: new Date((nowSec + 43200) * 1000).toISOString(),
          sessionExpiresAt: new Date((nowSec + 604800) * 1000).toISOString(),
          user: {
            id: 's1',
            tenantId: 'tenant-demo',
            email: 'scan@demo.local',
            username: 'scan_door',
            role: 'SCANNER',
            status: 'ACTIVE',
            firstName: 'Door',
            lastName: 'Scanner',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    return new Response('{}', { status: 404 });
  }) as typeof fetch;

  // 1. CSRF & HttpOnly cookie checks on Scanner Route Handlers
  const csrfMissing = await scannerLoginRoute(
    new NextRequest('http://scanner.local/api/scanner-auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'scan_door', password: 'pw' }),
    }),
  );
  assert(csrfMissing.status === 403, 'scanner login blocks missing X-YTI-Scanner-Auth header');

  const csrfCrossOrigin = await scannerRefreshRoute(
    new NextRequest('http://scanner.local/api/scanner-auth/refresh', {
      method: 'POST',
      headers: {
        'X-YTI-Scanner-Auth': '1',
        Origin: 'https://attacker.example',
        Host: 'scanner.local',
      },
    }),
  );
  assert(csrfCrossOrigin.status === 403, 'scanner refresh blocks cross-origin Origin header');

  const loginOk = await scannerLoginRoute(
    new NextRequest('http://scanner.local/api/scanner-auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-YTI-Scanner-Auth': '1',
        Origin: 'http://scanner.local',
        Host: 'scanner.local',
      },
      body: JSON.stringify({ identifier: 'scan_door', password: 'pw' }),
    }),
  );
  const loginBody = await loginOk.text();
  assert(loginOk.status === 200 && !loginBody.includes('refreshToken') && !loginBody.includes(SECRET_RT_1), 'scanner login strips refreshToken from JSON');
  const cookieHeader = loginOk.headers.get('set-cookie') ?? '';
  assert(
    cookieHeader.includes(`${SCANNER_REFRESH_COOKIE_NAME}=`) &&
      /httponly/i.test(cookieHeader) &&
      /samesite=strict/i.test(cookieHeader),
    'scanner refresh cookie sets HttpOnly + SameSite=Strict',
  );

  // Server single-flight dedup on scanner refresh route
  const [sr1, sr2, sr3] = await Promise.all([
    scannerRefreshRoute(
      new NextRequest('http://scanner.local/api/scanner-auth/refresh', {
        method: 'POST',
        headers: {
          'X-YTI-Scanner-Auth': '1',
          Origin: 'http://scanner.local',
          Host: 'scanner.local',
          Cookie: `${SCANNER_REFRESH_COOKIE_NAME}=${SECRET_RT_1}`,
        },
      }),
    ),
    scannerRefreshRoute(
      new NextRequest('http://scanner.local/api/scanner-auth/refresh', {
        method: 'POST',
        headers: {
          'X-YTI-Scanner-Auth': '1',
          Origin: 'http://scanner.local',
          Host: 'scanner.local',
          Cookie: `${SCANNER_REFRESH_COOKIE_NAME}=${SECRET_RT_1}`,
        },
      }),
    ),
    scannerRefreshRoute(
      new NextRequest('http://scanner.local/api/scanner-auth/refresh', {
        method: 'POST',
        headers: {
          'X-YTI-Scanner-Auth': '1',
          Origin: 'http://scanner.local',
          Host: 'scanner.local',
          Cookie: `${SCANNER_REFRESH_COOKIE_NAME}=${SECRET_RT_1}`,
        },
      }),
    ),
  ]);
  assert(sr1.status === 200 && sr2.status === 200 && sr3.status === 200 && apiRefreshCalls === 1, 'scanner server route deduplicated 3 concurrent refreshes into 1 API call');

  const logoutRes = await scannerLogoutRoute(
    new NextRequest('http://scanner.local/api/scanner-auth/logout', {
      method: 'POST',
      headers: {
        'X-YTI-Scanner-Auth': '1',
        Origin: 'http://scanner.local',
        Host: 'scanner.local',
        Cookie: `${SCANNER_REFRESH_COOKIE_NAME}=${SECRET_RT_2}`,
      },
    }),
  );
  assert(logoutRes.status === 200 && (logoutRes.headers.get('set-cookie') ?? '').includes('Max-Age=0'), 'scanner logout clears HttpOnly cookie');

  // 2. Client offline & reconnect behavior (Condition #3)
  setScannerSession({
    token: EXPIRED_SCAN_JWT,
    user: {
      id: 's1',
      tenantId: 'tenant-demo',
      email: 'scan@demo.local',
      username: 'scan_door',
      role: 'SCANNER',
      status: 'ACTIVE',
      firstName: 'Door',
      lastName: 'Scanner',
    },
  });

  simulatedOnline = false;
  const offlineOutcome = await ensureFreshScannerToken({ reason: 'reconnect_sync' });
  assert(
    offlineOutcome.status === 'offline' &&
      scannerRouteRefreshCalls === 0 &&
      getScannerSession()?.token === EXPIRED_SCAN_JWT,
    'while offline: scanner NEVER attempts network refresh and preserves local session',
  );

  simulatedOnline = true;
  const [rec1, rec2] = await Promise.all([
    ensureFreshScannerToken({ reason: 'reconnect_sync' }),
    ensureFreshScannerToken({ reason: 'preflight' }),
  ]);
  assert(
    rec1.status === 'refreshed' &&
      rec2.status === 'refreshed' &&
      Number(scannerRouteRefreshCalls) === 1 &&
      getScannerSession()?.token === FRESH_SCAN_JWT,
    'on reconnect: scanner refreshes expired token single-flight before offline sync',
  );
  assert(!JSON.stringify(Object.fromEntries(memLocal)).includes('refreshToken'), 'localStorage NEVER contains refreshToken');

  // Static guards on offline queue preservation & busy deferral
  const sessionSrc = readFileSync(join(scannerRoot, 'lib/auth/session.ts'), 'utf8');
  const syncSrc = readFileSync(join(scannerRoot, 'lib/hooks/use-offline-sync.ts'), 'utf8');
  const refreshSrc = readFileSync(join(scannerRoot, 'lib/auth/scanner-refresh.ts'), 'utf8');
  assert(
    !sessionSrc.includes('scanner:refreshToken') && !sessionSrc.includes('deleteDatabase'),
    'clearScannerSession never deletes IndexedDB offline queue',
  );
  assert(refreshSrc.includes("params.reason === 'background' && isScannerBusy()"), 'background refresh defers while scanner is busy');
  assert(syncSrc.indexOf('ensureFreshScannerToken') < syncSrc.indexOf('syncOfflineValidations('), 'useOfflineSync refreshes token BEFORE syncing offline queue');
  assert(syncSrc.includes('byEvent = new Map'), 'useOfflineSync groups pending offline validations per eventId');

  // SEC-E32-08: Referer fallback & multi-value X-Forwarded-Host CSRF checks
  const csrfEvilReferer = assertScannerCsrfProtection(
    new NextRequest('https://scanner.yoteinvito.club/api/scanner-auth/refresh', {
      method: 'POST',
      headers: {
        host: 'scanner.yoteinvito.club',
        referer: 'https://evil.example/phish',
        'x-yti-scanner-auth': '1',
      },
    }),
  );
  assert(csrfEvilReferer?.status === 403, 'scanner CSRF rejects cross-origin Referer when Origin is absent');

  const csrfForwardedOk = assertScannerCsrfProtection(
    new NextRequest('http://127.0.0.1:3002/api/scanner-auth/refresh', {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3002',
        'x-forwarded-host': 'scanner.yoteinvito.club, 10.0.0.1',
        origin: 'https://scanner.yoteinvito.club',
        'x-yti-scanner-auth': '1',
      },
    }),
  );
  assert(csrfForwardedOk === null, 'scanner CSRF accepts matching leftmost X-Forwarded-Host behind proxy');

  console.log('\nALL V3.4 E3.2 SCANNER AUTH & OFFLINE ASSERTIONS PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
