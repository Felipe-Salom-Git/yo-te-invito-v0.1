import { NextResponse, type NextRequest } from 'next/server';
import {
  SCANNER_REFRESH_COOKIE_NAME,
  assertScannerCsrfProtection,
  attachScannerRefreshCookie,
  clearScannerRefreshCookie,
  refreshScannerBackendSingleFlight,
} from '@/lib/auth/scanner-cookie.server';

export async function POST(req: NextRequest) {
  const csrfError = assertScannerCsrfProtection(req);
  if (csrfError) return csrfError;

  const refreshToken = req.cookies.get(SCANNER_REFRESH_COOKIE_NAME)?.value?.trim();
  if (!refreshToken) {
    const res = NextResponse.json(
      { code: 'MISSING_REFRESH_COOKIE', message: 'No active scanner refresh session' },
      { status: 401 },
    );
    clearScannerRefreshCookie(res);
    return res;
  }

  const metaHeaders: Record<string, string> = {};
  const ua = req.headers.get('user-agent');
  const xff = req.headers.get('x-forwarded-for');
  if (ua) metaHeaders['user-agent'] = ua;
  if (xff) metaHeaders['x-forwarded-for'] = xff;

  const outcome = await refreshScannerBackendSingleFlight(refreshToken, metaHeaders);
  if (outcome.kind === 'refreshed') {
    const res = NextResponse.json({
      token: outcome.data.token,
      accessTokenExpiresAt: outcome.data.accessTokenExpiresAt,
      sessionExpiresAt: outcome.data.sessionExpiresAt,
      user: outcome.data.user,
    });
    attachScannerRefreshCookie(res, outcome.data.refreshToken);
    return res;
  }

  if (outcome.kind === 'terminal_unauthorized') {
    const res = NextResponse.json(
      {
        code: outcome.body.code ?? 'SESSION_REVOKED',
        message: outcome.body.message ?? 'Scanner session expired or revoked',
      },
      { status: 401 },
    );
    clearScannerRefreshCookie(res);
    return res;
  }

  // Transient error: keep `yti_scanner_rt` cookie intact so scanner retries once connectivity recovers.
  return NextResponse.json(outcome.body, { status: outcome.status });
}
