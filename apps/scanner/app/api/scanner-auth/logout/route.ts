import { NextResponse, type NextRequest } from 'next/server';
import {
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
      });
    } catch {
      /* best-effort revocation; cookie is cleared regardless */
    }
  }

  const res = NextResponse.json({ revoked: true });
  clearScannerRefreshCookie(res);
  return res;
}
