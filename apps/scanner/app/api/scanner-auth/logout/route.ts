import { NextResponse, type NextRequest } from 'next/server';
import {
  SCANNER_LOGOUT_TIMEOUT_MS,
  SCANNER_REFRESH_COOKIE_NAME,
  assertScannerCsrfProtection,
  clearScannerRefreshCookie,
  getScannerApiBaseUrl,
} from '@/lib/auth/scanner-cookie.server';

export async function POST(req: NextRequest) {
  const csrfError = assertScannerCsrfProtection(req);
  if (csrfError) return csrfError;

  const refreshToken = req.cookies.get(SCANNER_REFRESH_COOKIE_NAME)?.value?.trim();
  const authHeader = req.headers.get('authorization');

  if (refreshToken || authHeader) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SCANNER_LOGOUT_TIMEOUT_MS);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (authHeader) headers.Authorization = authHeader;
      await fetch(`${getScannerApiBaseUrl()}/auth/logout`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          ...(refreshToken ? { refreshToken } : {}),
        }),
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch {
      /* best-effort revocation; cookie is cleared regardless */
    } finally {
      clearTimeout(timeout);
    }
  }

  const res = NextResponse.json({ revoked: true });
  clearScannerRefreshCookie(res);
  return res;
}
