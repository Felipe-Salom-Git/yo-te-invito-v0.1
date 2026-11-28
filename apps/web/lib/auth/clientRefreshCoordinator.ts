import { getCsrfToken, getSession } from 'next-auth/react';
import type { Session } from 'next-auth';
import {
  isApiTokenExpired,
  msUntilApiTokenExpiry,
  shouldProactivelyRefreshApiToken,
} from './apiSessionExpiry';

/**
 * V3.4-E3.2 — Client-side single-flight refresh coordinator and multi-tab synchronizer.
 * Coordinador client-side single-flight con sincronización entre pestañas (sin exponer refreshToken).
 */

export type WebAuthRefreshStatus = 'refreshed' | 'unchanged_valid' | 'unrecoverable' | 'transient_failure';

export type WebAuthRefreshResult = {
  status: WebAuthRefreshStatus;
  token: string | null;
};

export type WebAuthBroadcastPayload =
  | {
      type: 'TOKEN_REFRESHED';
      tabId: string;
      userId: string;
      accessToken: string;
      accessTokenExpiresAt?: string;
      role?: string;
      tenantId?: string;
      at: number;
    }
  | {
      type: 'SESSION_TERMINATED';
      tabId: string;
      at: number;
    };

const BROADCAST_CHANNEL_NAME = 'yti:web-auth-sync';
const STORAGE_SYNC_KEY = 'yti:web-auth-sync-signal';

const tabId =
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;

let cachedAccessToken: string | null = null;
let cachedUserId: string | null = null;
let sessionTerminated = false;
const unrecoverableTokens = new Set<string>();
let inFlightClientRefresh: Promise<WebAuthRefreshResult> | null = null;
const broadcastListeners = new Set<(msg: WebAuthBroadcastPayload) => void>();
let channelInitialized = false;
let broadcastChannel: BroadcastChannel | null = null;

function ensureBroadcastTransport(): void {
  if (channelInitialized || typeof window === 'undefined') return;
  channelInitialized = true;

  const handleIncoming = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as WebAuthBroadcastPayload;
    if (msg.tabId === tabId) return;
    if (msg.type === 'TOKEN_REFRESHED' && msg.accessToken) {
      if (!cachedUserId || cachedUserId === msg.userId) {
        cachedAccessToken = msg.accessToken;
        cachedUserId = msg.userId;
        sessionTerminated = false;
      }
      for (const listener of broadcastListeners) listener(msg);
    } else if (msg.type === 'SESSION_TERMINATED') {
      cachedAccessToken = null;
      sessionTerminated = true;
      for (const listener of broadcastListeners) listener(msg);
    }
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      (broadcastChannel as unknown as { unref?: () => void }).unref?.();
      broadcastChannel.onmessage = (event) => handleIncoming(event.data);
    } catch {
      broadcastChannel = null;
    }
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_SYNC_KEY || !event.newValue) return;
    try {
      handleIncoming(JSON.parse(event.newValue));
    } catch {
      /* ignore malformed cross-tab payload */
    }
  });
}

export function publishWebAuthBroadcast(
  payload:
    | Omit<Extract<WebAuthBroadcastPayload, { type: 'TOKEN_REFRESHED' }>, 'tabId' | 'at'>
    | Omit<Extract<WebAuthBroadcastPayload, { type: 'SESSION_TERMINATED' }>, 'tabId' | 'at'>,
): void {
  if (typeof window === 'undefined') return;
  ensureBroadcastTransport();
  const fullPayload = {
    ...payload,
    tabId,
    at: Date.now(),
  } as WebAuthBroadcastPayload;

  try {
    broadcastChannel?.postMessage(fullPayload);
  } catch {
    /* ignore */
  }
  try {
    // Ephemeral signal key (no refresh token, cleared immediately) for browsers without BroadcastChannel.
    window.localStorage.setItem(STORAGE_SYNC_KEY, JSON.stringify(fullPayload));
    window.localStorage.removeItem(STORAGE_SYNC_KEY);
  } catch {
    /* ignore storage quota / privacy mode */
  }
}

export function subscribeWebAuthBroadcast(
  listener: (msg: WebAuthBroadcastPayload) => void,
): () => void {
  ensureBroadcastTransport();
  broadcastListeners.add(listener);
  return () => {
    broadcastListeners.delete(listener);
  };
}

export function notifyWebExplicitLogout(): void {
  cachedAccessToken = null;
  cachedUserId = null;
  sessionTerminated = true;
  unrecoverableTokens.clear();
  publishWebAuthBroadcast({ type: 'SESSION_TERMINATED' });
}

export function syncCoordinatorFromSession(session: Session | null): void {
  if (!session?.user) {
    cachedAccessToken = null;
    cachedUserId = null;
    return;
  }
  if (session.error === 'SESSION_EXPIRED') {
    cachedAccessToken = null;
    sessionTerminated = true;
    return;
  }
  const nextUserId = session.user.userId ?? session.user.id ?? null;
  const nextToken = session.user.accessToken ?? null;
  if (nextUserId && cachedUserId && nextUserId !== cachedUserId) {
    // Account switch in this browser: clear previous user's cached state.
    cachedAccessToken = nextToken;
    cachedUserId = nextUserId;
    sessionTerminated = false;
    unrecoverableTokens.clear();
    return;
  }
  cachedUserId = nextUserId;
  if (nextToken) {
    unrecoverableTokens.delete(nextToken);
    const cachedRemaining = msUntilApiTokenExpiry(cachedAccessToken) ?? -Infinity;
    const incomingRemaining = msUntilApiTokenExpiry(nextToken) ?? -Infinity;
    if (!cachedAccessToken || incomingRemaining >= cachedRemaining) {
      cachedAccessToken = nextToken;
    }
    if (!isApiTokenExpired(nextToken)) {
      sessionTerminated = false;
    }
  }
}

export function readLatestCoordinatedAccessToken(fallbackToken: string | null): string | null {
  if (sessionTerminated) return null;
  if (cachedAccessToken && !shouldProactivelyRefreshApiToken(cachedAccessToken)) {
    const fallbackExp = msUntilApiTokenExpiry(fallbackToken) ?? -Infinity;
    const cachedExp = msUntilApiTokenExpiry(cachedAccessToken) ?? -Infinity;
    if (cachedExp >= fallbackExp) {
      return cachedAccessToken;
    }
  }
  return fallbackToken;
}

type SessionFetchAttempt =
  | { kind: 'ok'; session: Session }
  | { kind: 'unauthenticated' }
  | { kind: 'transient_error' };

async function triggerCsrfProtectedSessionRefresh(
  updateSession?: (data?: unknown) => Promise<Session | null>,
): Promise<SessionFetchAttempt> {
  if (updateSession) {
    try {
      const updated = await updateSession({ forceRefresh: true });
      // In next-auth/react, `null` indicates a failed HTTP/network fetch on `/api/auth/session`
      // (whereas an unauthenticated 200 response returns `{}` without `user`).
      if (updated === null) {
        return { kind: 'transient_error' };
      }
      if (!updated.user || updated.error === 'SESSION_EXPIRED') {
        return { kind: 'unauthenticated' };
      }
      return { kind: 'ok', session: updated };
    } catch {
      return { kind: 'transient_error' };
    }
  }

  let csrfToken: string | undefined;
  try {
    csrfToken = await getCsrfToken();
  } catch {
    return { kind: 'transient_error' };
  }
  if (!csrfToken) {
    return { kind: 'transient_error' };
  }

  let res: Response;
  try {
    res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        csrfToken,
        data: { forceRefresh: true },
      }),
      credentials: 'same-origin',
    });
  } catch {
    return { kind: 'transient_error' };
  }

  if (res.status === 401 || res.status === 403) {
    return { kind: 'unauthenticated' };
  }
  if (!res.ok) {
    return { kind: 'transient_error' };
  }

  const parsed = (await res.json().catch(() => null)) as Session | null;
  if (!parsed) {
    return { kind: 'transient_error' };
  }
  if (!parsed.user || parsed.error === 'SESSION_EXPIRED') {
    return { kind: 'unauthenticated' };
  }
  return { kind: 'ok', session: parsed };
}

export async function requestWebTokenRefresh(params: {
  staleToken?: string | null;
  reason: 'proactive' | 'reactive_401' | 'watcher' | 'download';
  updateSession?: (data?: unknown) => Promise<Session | null>;
}): Promise<WebAuthRefreshResult> {
  ensureBroadcastTransport();

  if (sessionTerminated) {
    return { status: 'unrecoverable', token: null };
  }

  if (params.staleToken && unrecoverableTokens.has(params.staleToken)) {
    return { status: 'unrecoverable', token: null };
  }

  // If another tab or concurrent call already refreshed to a newer valid token, reuse it directly!
  if (
    cachedAccessToken &&
    cachedAccessToken !== params.staleToken &&
    !shouldProactivelyRefreshApiToken(cachedAccessToken)
  ) {
    return { status: 'refreshed', token: cachedAccessToken };
  }

  if (inFlightClientRefresh) {
    return inFlightClientRefresh;
  }

  inFlightClientRefresh = (async (): Promise<WebAuthRefreshResult> => {
    try {
      const attempt = await triggerCsrfProtectedSessionRefresh(params.updateSession);
      if (attempt.kind === 'transient_error') {
        return { status: 'transient_failure', token: null };
      }

      if (attempt.kind === 'unauthenticated' || !attempt.session.user?.accessToken) {
        if (params.staleToken) unrecoverableTokens.add(params.staleToken);
        cachedAccessToken = null;
        sessionTerminated = true;
        publishWebAuthBroadcast({ type: 'SESSION_TERMINATED' });
        return { status: 'unrecoverable', token: null };
      }

      const updated = attempt.session;
      const nextToken = updated.user!.accessToken!;
      if (nextToken === params.staleToken) {
        if (params.reason === 'reactive_401' || isApiTokenExpired(nextToken)) {
          // NextAuth returned the exact same rejected/expired token -> break potential loop!
          unrecoverableTokens.add(nextToken);
          return { status: 'transient_failure', token: null };
        }
        return { status: 'unchanged_valid', token: nextToken };
      }

      cachedAccessToken = nextToken;
      cachedUserId = updated.user.userId ?? updated.user.id ?? cachedUserId;
      sessionTerminated = false;

      if (cachedUserId) {
        publishWebAuthBroadcast({
          type: 'TOKEN_REFRESHED',
          userId: cachedUserId,
          accessToken: nextToken,
          accessTokenExpiresAt: updated.user.accessTokenExpiresAt,
          role: updated.user.role,
          tenantId: updated.user.tenantId,
        });
      }

      return { status: 'refreshed', token: nextToken };
    } catch {
      return { status: 'transient_failure', token: null };
    }
  })().finally(() => {
    inFlightClientRefresh = null;
  });

  return inFlightClientRefresh;
}

/** Resolves a fresh accessToken for standalone browser downloads (PDF / CSV). */
export async function getFreshWebAccessToken(): Promise<{
  token: string | null;
  userId: string | null;
}> {
  const session = await getSession();
  syncCoordinatorFromSession(session);
  const rawToken = readLatestCoordinatedAccessToken(session?.user?.accessToken ?? null);
  const userId = session?.user?.userId ?? session?.user?.id ?? null;

  if (!rawToken) {
    return { token: null, userId };
  }

  if (shouldProactivelyRefreshApiToken(rawToken)) {
    const refreshed = await requestWebTokenRefresh({
      staleToken: rawToken,
      reason: 'download',
    });
    if (refreshed.status === 'refreshed' && refreshed.token) {
      return { token: refreshed.token, userId };
    }
    if (refreshed.status === 'unrecoverable') {
      return { token: null, userId: null };
    }
  }

  return { token: rawToken, userId };
}
