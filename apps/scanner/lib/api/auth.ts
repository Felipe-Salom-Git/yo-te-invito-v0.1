import type { AuthLoginRequest, AuthLoginResponse } from '@yo-te-invito/shared';
import { getAuthHeaders } from '@/lib/auth/session';

/**
 * V3.4-E3.2 — Scanner authentication client via same-origin Next.js route handlers so the
 * opaque `refreshToken` stays exclusively in HttpOnly `yti_scanner_rt` (never exposed to JS).
 */
export async function loginScanner(
  body: AuthLoginRequest,
): Promise<Omit<AuthLoginResponse, 'refreshToken'>> {
  const res = await fetch('/api/scanner-auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-YTI-Scanner-Auth': '1',
    },
    credentials: 'same-origin',
    body: JSON.stringify({
      ...body,
      clientType: 'SCANNER',
    }),
  });
  if (!res.ok) {
    let message = 'Email o contraseña incorrectos';
    try {
      const data = (await res.json()) as { message?: string };
      if (data.message) message = data.message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return res.json();
}

export async function logoutScannerServer(): Promise<void> {
  try {
    await fetch('/api/scanner-auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-YTI-Scanner-Auth': '1',
        ...getAuthHeaders(),
      },
      credentials: 'same-origin',
      body: '{}',
    });
  } catch {
    /* best-effort server revocation */
  }
}
