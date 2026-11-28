import * as crypto from 'crypto';
import type { JWT } from 'next-auth/jwt';
import type { AuthRefreshResponse, Role } from '@yo-te-invito/shared';
import { isApiTokenExpired, shouldProactivelyRefreshApiToken } from './apiSessionExpiry';

/**
 * V3.4-E3.2 — Server-only refresh & logout bridge between NextAuth's encrypted HttpOnly JWE
 * and the NestJS API (`/auth/refresh`, `/auth/logout`).
 * Puente server-side de renovación single-flight y revocación sin exponer el refreshToken al cliente.
 */

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001').replace(
  /\/$/,
  '',
);
const REFRESH_FETCH_TIMEOUT_MS = 8_000;
const LOGOUT_FETCH_TIMEOUT_MS = 4_000;

type ServerRefreshOutcome =
  | {
      kind: 'refreshed';
      data: AuthRefreshResponse;
    }
  | {
      kind: 'terminal_unauthorized';
    }
  | {
      kind: 'transient_error';
    };

const inFlightServerRefreshes = new Map<string, Promise<ServerRefreshOutcome>>();

function hashKeyForDedup(refreshToken: string): string {
  return crypto.createHash('sha256').update(refreshToken, 'utf8').digest('hex');
}

async function performBackendRefresh(refreshToken: string): Promise<ServerRefreshOutcome> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REFRESH_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
      signal: controller.signal,
    });

    if (res.ok) {
      const data = (await res.json()) as AuthRefreshResponse;
      if (data?.token && data?.refreshToken && data?.user?.id) {
        return { kind: 'refreshed', data };
      }
      return { kind: 'transient_error' };
    }

    if (res.status === 401 || res.status === 400) {
      return { kind: 'terminal_unauthorized' };
    }

    return { kind: 'transient_error' };
  } catch {
    return { kind: 'transient_error' };
  } finally {
    clearTimeout(timeout);
  }
}

function requestServerRefreshSingleFlight(refreshToken: string): Promise<ServerRefreshOutcome> {
  const key = hashKeyForDedup(refreshToken);
  const existing = inFlightServerRefreshes.get(key);
  if (existing) return existing;

  const pending = performBackendRefresh(refreshToken).finally(() => {
    inFlightServerRefreshes.delete(key);
  });
  inFlightServerRefreshes.set(key, pending);
  return pending;
}

/**
 * Refreshes the backend session when `forceRefresh` is requested (reactive 401 / explicit update)
 * or when `token.accessToken` is expired / within proactive refresh margin.
 * Legacy cookies without `refreshToken` are never sent to `/auth/refresh`; once expired, they mark
 * `sessionError = 'SESSION_EXPIRED'` cleanly.
 */
export async function maybeRefreshNextAuthJwt(
  token: JWT,
  options: { forceRefresh?: boolean } = {},
): Promise<JWT> {
  if (token.sessionError === 'SESSION_EXPIRED') {
    return token;
  }

  const needsRefresh =
    Boolean(options.forceRefresh) || shouldProactivelyRefreshApiToken(token.accessToken);

  if (!needsRefresh) {
    return token;
  }

  if (!token.refreshToken) {
    if (isApiTokenExpired(token.accessToken) || options.forceRefresh) {
      return {
        ...token,
        accessToken: undefined,
        accessTokenExpiresAt: undefined,
        sessionError: 'SESSION_EXPIRED',
      };
    }
    return token;
  }

  const outcome = await requestServerRefreshSingleFlight(token.refreshToken);
  if (outcome.kind === 'refreshed') {
    const { data } = outcome;
    return {
      ...token,
      userId: data.user.id,
      role: data.user.role as Role,
      tenantId: data.user.tenantId,
      name:
        `${data.user.firstName ?? ''} ${data.user.lastName ?? ''}`.trim() ||
        data.user.email ||
        token.name,
      email: data.user.email ?? token.email,
      accessToken: data.token,
      refreshToken: data.refreshToken,
      accessTokenExpiresAt: data.accessTokenExpiresAt,
      sessionExpiresAt: data.sessionExpiresAt,
      sessionError: undefined,
    };
  }

  if (outcome.kind === 'terminal_unauthorized') {
    return {
      ...token,
      accessToken: undefined,
      refreshToken: undefined,
      accessTokenExpiresAt: undefined,
      sessionExpiresAt: undefined,
      sessionError: 'SESSION_EXPIRED',
    };
  }

  // Transient network / 5xx: preserve `refreshToken` in encrypted cookie so retry succeeds once API recovers.
  return token;
}

export async function revokeBackendSessionOnSignOut(token: JWT | null | undefined): Promise<void> {
  if (!token?.refreshToken && !token?.accessToken) return;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOGOUT_FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (token.accessToken) {
      headers.Authorization = `Bearer ${token.accessToken}`;
    }
    await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        ...(token.refreshToken ? { refreshToken: token.refreshToken } : {}),
      }),
      cache: 'no-store',
      signal: controller.signal,
    });
  } catch {
    // Best-effort revocation on signOut; cookie is cleared regardless.
  } finally {
    clearTimeout(timeout);
  }
}
