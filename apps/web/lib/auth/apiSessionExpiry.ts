import { WEB_PROACTIVE_REFRESH_MARGIN_MS } from '@yo-te-invito/shared';

/**
 * V3.4-E3.1 / E3.2 — Helpers for API JWT expiration inspection, proactive refresh windows,
 * and Bearer rejection classification.
 * Utilidades para lectura de expiración del JWT, margen de renovación proactiva y rechazo 401.
 */

/** Window event dispatched when the session cannot be renewed and must end cleanly. */
export const API_SESSION_REJECTED_EVENT = 'yti:api-session-rejected';

/** Default message returned by API JWT guards when the Bearer fails verification. */
export const API_TOKEN_REJECTED_MESSAGE = 'Invalid or expired token';

/** Exact set of guard-emitted 401 Bearer rejection messages (never includes login/password 401s). */
export const API_BEARER_REJECTED_MESSAGES: ReadonlySet<string> = new Set([
  API_TOKEN_REJECTED_MESSAGE,
  'Invalid token claims',
  'Session invalid — user no longer exists. Sign in again.',
  'Account is suspended or inactive',
  'Tenant is inactive',
  'Cross-tenant token mismatch',
  'Scanner account is deactivated',
  'Session not found',
  'Session has been revoked',
  'Session has expired',
  'Session invalidated by security event',
  'Legacy session expired or revoked',
]);

/** `setTimeout` overflows above 2^31 − 1 ms (~24.8 days). */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

export const API_SESSION_EXPIRED_TOAST = 'Tu sesión venció. Iniciá sesión de nuevo para continuar.';

function decodeBase64UrlJson(segment: string): unknown {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const raw =
    typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('utf8');
  return JSON.parse(raw);
}

/** `exp` of a JWT in ms, or `null` when the token is missing, opaque or has no `exp`. */
export function readApiTokenExpiryMs(token: string | null | undefined): number | null {
  const payload = token?.split('.')[1];
  if (!payload) return null;
  try {
    const exp = (decodeBase64UrlJson(payload) as { exp?: unknown }).exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** Milliseconds until the token expires (≤ 0 once expired); `null` when unknown. */
export function msUntilApiTokenExpiry(token: string | null | undefined, now = Date.now()): number | null {
  const exp = readApiTokenExpiryMs(token);
  return exp === null ? null : exp - now;
}

export function isApiTokenExpired(token: string | null | undefined, now = Date.now()): boolean {
  const ms = msUntilApiTokenExpiry(token, now);
  return ms !== null && ms <= 0;
}

/** True when the JWT has `exp` and is expired or within the proactive refresh margin. */
export function shouldProactivelyRefreshApiToken(
  token: string | null | undefined,
  now = Date.now(),
  marginMs = WEB_PROACTIVE_REFRESH_MARGIN_MS,
): boolean {
  const ms = msUntilApiTokenExpiry(token, now);
  return ms !== null && ms <= marginMs;
}

/** True only for a 401 caused by the Bearer we sent (never for guests, wrong passwords, 403…). */
export function isApiBearerRejection(status: number, body: unknown, sentBearer: boolean): boolean {
  if (!sentBearer || status !== 401 || !body || typeof body !== 'object') return false;
  const msg = (body as { message?: unknown }).message;
  return typeof msg === 'string' && API_BEARER_REJECTED_MESSAGES.has(msg);
}
