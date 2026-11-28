/**
 * V3.4-E3.1 — The NextAuth session (30 days, rolling) outlives the API token it carries (7 days).
 * Once that token expires or is rejected the browser still believes it holds the role (preview of
 * coming-soon categories) while the API answers 401 → rails fail and look empty. These helpers
 * detect that moment so the web ends the session instead of showing a half-broken page.
 *
 * La sesión de NextAuth dura más que el token de la API que transporta. Estos helpers detectan
 * cuando ese token venció o fue rechazado para cerrar la sesión en lugar de mostrar datos rotos.
 */

/** Window event dispatched by the API client when the API rejects the Bearer we sent. */
export const API_SESSION_REJECTED_EVENT = 'yti:api-session-rejected';

/** Message both API JWT guards return when the Bearer fails verification. */
export const API_TOKEN_REJECTED_MESSAGE = 'Invalid or expired token';

/** `setTimeout` overflows above 2^31 − 1 ms (~24.8 days). */
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

export const API_SESSION_EXPIRED_TOAST = 'Tu sesión venció. Iniciá sesión de nuevo para continuar.';

function decodeBase64UrlJson(segment: string): unknown {
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  return JSON.parse(atob(padded));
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

/** True only for a 401 caused by the Bearer we sent (never for guests, wrong passwords, 403…). */
export function isApiBearerRejection(status: number, body: unknown, sentBearer: boolean): boolean {
  if (!sentBearer || status !== 401 || !body || typeof body !== 'object') return false;
  return (body as { message?: unknown }).message === API_TOKEN_REJECTED_MESSAGE;
}
