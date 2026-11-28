import { NextResponse, type NextRequest } from 'next/server';
import type { AuthLoginResponse } from '@yo-te-invito/shared';
import {
  SCANNER_UPSTREAM_TIMEOUT_MS,
  assertScannerCsrfProtection,
  attachScannerRefreshCookie,
  getScannerApiBaseUrl,
} from '@/lib/auth/scanner-cookie.server';

export async function POST(req: NextRequest) {
  const csrfError = assertScannerCsrfProtection(req);
  if (csrfError) return csrfError;

  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ message: 'Solicitud inválida' }, { status: 400 });
  }

  const forwardedHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  const ua = req.headers.get('user-agent');
  const xff = req.headers.get('x-forwarded-for');
  if (ua) forwardedHeaders['user-agent'] = ua;
  if (xff) forwardedHeaders['x-forwarded-for'] = xff;

  let upstream: Response;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SCANNER_UPSTREAM_TIMEOUT_MS);
  try {
    upstream = await fetch(`${getScannerApiBaseUrl()}/auth/login`, {
      method: 'POST',
      headers: forwardedHeaders,
      body: JSON.stringify({
        ...payload,
        clientType: 'SCANNER',
      }),
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch {
    return NextResponse.json(
      { message: 'No se pudo conectar con el servidor de autenticación' },
      { status: 503 },
    );
  } finally {
    clearTimeout(timeout);
  }

  const data = (await upstream.json().catch(() => ({}))) as Partial<AuthLoginResponse> & {
    code?: string;
    message?: string;
  };

  if (!upstream.ok || !data.token || !data.user) {
    return NextResponse.json(
      {
        code: data.code ?? 'UNAUTHORIZED',
        message: data.message ?? 'Email o contraseña incorrectos',
      },
      { status: upstream.status || 401 },
    );
  }

  // Strip `refreshToken` so it NEVER enters browser JavaScript or localStorage.
  const response = NextResponse.json({
    token: data.token,
    accessTokenExpiresAt: data.accessTokenExpiresAt,
    sessionExpiresAt: data.sessionExpiresAt,
    user: data.user,
  });

  if (data.refreshToken) {
    attachScannerRefreshCookie(response, data.refreshToken);
  }

  return response;
}
