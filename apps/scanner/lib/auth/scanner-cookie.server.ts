import * as crypto from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import {
  SCANNER_SESSION_ABSOLUTE_TTL_SECONDS,
  type AuthRefreshResponse,
} from '@yo-te-invito/shared';

/**
 * V3.4-E3.2 — Server-only HttpOnly cookie & CSRF helper for independent Scanner PWA auth.
 * Custodia server-side de `yti_scanner_rt` (HttpOnly, SameSite=Strict) sin exponer refreshToken a JS.
 */

export const SCANNER_REFRESH_COOKIE_NAME = 'yti_scanner_rt';
export const SCANNER_CSRF_HEADER_NAME = 'x-yti-scanner-auth';
export const SCANNER_COOKIE_PATH = '/api/scanner-auth';

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  'http://localhost:3001'
).replace(/\/$/, '');

type ScannerServerRefreshOutcome =
  | { kind: 'refreshed'; status: 200; data: AuthRefreshResponse }
  | { kind: 'terminal_unauthorized'; status: 401; body: Record<string, unknown> }
  | { kind: 'transient_error'; status: number; body: Record<string, unknown> };

const inFlightScannerRefreshes = new Map<string, Promise<ScannerServerRefreshOutcome>>();

export function getScannerApiBaseUrl(): string {
  return API_BASE;
}

/**
 * Validates custom CSRF header + same-origin `Origin` header (defense-in-depth alongside SameSite=Strict).
 */
export function assertScannerCsrfProtection(req: NextRequest): NextResponse | null {
  if (req.headers.get(SCANNER_CSRF_HEADER_NAME) !== '1') {
    return NextResponse.json(
      { code: 'CSRF_REJECTED', message: 'Missing scanner auth header' },
      { status: 403 },
    );
  }

  const origin = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return NextResponse.json(
          { code: 'CSRF_REJECTED', message: 'Cross-origin scanner auth request rejected' },
          { status: 403 },
        );
      }
    } catch {
      return NextResponse.json(
        { code: 'CSRF_REJECTED', message: 'Invalid Origin header' },
        { status: 403 },
      );
    }
  }

  return null;
}

export function attachScannerRefreshCookie(res: NextResponse, refreshToken: string): void {
  res.cookies.set({
    name: SCANNER_REFRESH_COOKIE_NAME,
    value: refreshToken,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: SCANNER_COOKIE_PATH,
    maxAge: SCANNER_SESSION_ABSOLUTE_TTL_SECONDS,
  });
}

export function clearScannerRefreshCookie(res: NextResponse): void {
  res.cookies.set({
    name: SCANNER_REFRESH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: SCANNER_COOKIE_PATH,
    maxAge: 0,
  });
}

export function refreshScannerBackendSingleFlight(
  refreshToken: string,
  metaHeaders: Record<string, string>,
): Promise<ScannerServerRefreshOutcome> {
  const key = crypto.createHash('sha256').update(refreshToken, 'utf8').digest('hex');
  const existing = inFlightScannerRefreshes.get(key);
  if (existing) return existing;

  const pending = (async (): Promise<ScannerServerRefreshOutcome> => {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...metaHeaders,
        },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
      });
      const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.ok && typeof body.token === 'string' && typeof body.refreshToken === 'string') {
        return {
          kind: 'refreshed',
          status: 200,
          data: body as unknown as AuthRefreshResponse,
        };
      }
      if (res.status === 401 || res.status === 400) {
        return { kind: 'terminal_unauthorized', status: 401, body };
      }
      return { kind: 'transient_error', status: res.status || 502, body };
    } catch {
      return {
        kind: 'transient_error',
        status: 503,
        body: { code: 'UPSTREAM_UNAVAILABLE', message: 'API temporarily unavailable' },
      };
    }
  })().finally(() => {
    inFlightScannerRefreshes.delete(key);
  });

  inFlightScannerRefreshes.set(key, pending);
  return pending;
}
