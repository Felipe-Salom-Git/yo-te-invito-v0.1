'use client';

import { useEffect } from 'react';
import {
  SCANNER_PROACTIVE_REFRESH_MARGIN_MS,
  type AuthRefreshResponse,
} from '@yo-te-invito/shared';
import { isScannerBusy, subscribeScannerBusy } from '@/lib/scanner-busy';
import {
  clearScannerSession,
  getScannerSession,
  setScannerSession,
  subscribeScannerSession,
  type ScannerSessionUser,
} from './session';

/**
 * V3.4-E3.2 — Offline-safe & busy-safe independent token refresh coordinator for Scanner V3.
 * Coordinador de renovación para Scanner V3: respeta modo offline, cola IndexedDB y scanner ocupado.
 */

export const SCANNER_SESSION_EXPIRED_NOTICE =
  'Tu sesión venció o fue revocada. Ingresá nuevamente para seguir operando (las validaciones offline pendientes permanecen guardadas en este dispositivo).';

const MAX_TIMER_DELAY_MS = 2_147_483_647;
const SCANNER_BROADCAST_CHANNEL = 'yti:scanner-auth-sync';

export type ScannerRefreshOutcome = {
  status:
    | 'valid'
    | 'refreshed'
    | 'offline'
    | 'deferred_busy'
    | 'unrecoverable'
    | 'transient_failure';
  token: string | null;
};

type ScannerAuthBroadcast =
  | { type: 'SCANNER_TOKEN_REFRESHED'; token: string; user: ScannerSessionUser }
  | { type: 'SCANNER_SESSION_ENDED'; notice?: string };

let inFlightScannerClientRefresh: Promise<ScannerRefreshOutcome> | null = null;
let pendingTerminationAfterBusy = false;
let broadcastReady = false;
let channel: BroadcastChannel | null = null;

function ensureScannerBroadcast(): void {
  if (broadcastReady || typeof window === 'undefined') return;
  broadcastReady = true;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(SCANNER_BROADCAST_CHANNEL);
      (channel as unknown as { unref?: () => void }).unref?.();
      channel.onmessage = (event) => {
        const msg = event.data as ScannerAuthBroadcast | undefined;
        if (!msg) return;
        if (msg.type === 'SCANNER_TOKEN_REFRESHED' && msg.token && msg.user) {
          setScannerSession({ token: msg.token, user: msg.user });
        } else if (msg.type === 'SCANNER_SESSION_ENDED') {
          terminateScannerSessionWhenIdle(msg.notice ?? SCANNER_SESSION_EXPIRED_NOTICE, false);
        }
      };
    } catch {
      channel = null;
    }
  }
}

function decodeJwtExpMs(token: string | null | undefined): number | null {
  const part = token?.split('.')[1];
  if (!part) return null;
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const json =
      typeof atob === 'function' ? atob(padded) : Buffer.from(padded, 'base64').toString('utf8');
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === 'number' && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

export function msUntilScannerTokenExpiry(
  token: string | null | undefined,
  now = Date.now(),
): number | null {
  const expMs = decodeJwtExpMs(token);
  return expMs === null ? null : expMs - now;
}

export function shouldProactivelyRefreshScannerToken(
  token: string | null | undefined,
  now = Date.now(),
  marginMs = SCANNER_PROACTIVE_REFRESH_MARGIN_MS,
): boolean {
  const remaining = msUntilScannerTokenExpiry(token, now);
  return remaining !== null && remaining <= marginMs;
}

function terminateScannerSessionWhenIdle(notice: string, broadcast = true): void {
  if (broadcast) {
    try {
      channel?.postMessage({ type: 'SCANNER_SESSION_ENDED', notice } satisfies ScannerAuthBroadcast);
    } catch {
      /* ignore */
    }
  }

  if (!isScannerBusy()) {
    pendingTerminationAfterBusy = false;
    clearScannerSession(notice);
    return;
  }

  if (pendingTerminationAfterBusy) return;
  pendingTerminationAfterBusy = true;
  const unsubscribe = subscribeScannerBusy(() => {
    if (!isScannerBusy()) {
      pendingTerminationAfterBusy = false;
      unsubscribe();
      clearScannerSession(notice);
    }
  });
}

export async function ensureFreshScannerToken(params: {
  reason: 'preflight' | 'reactive_401' | 'reconnect_sync' | 'background';
  force?: boolean;
}): Promise<ScannerRefreshOutcome> {
  ensureScannerBroadcast();
  const current = getScannerSession();
  if (!current?.token) {
    return { status: 'unrecoverable', token: null };
  }

  // Condition #3: while offline, NEVER attempt network refresh and NEVER clear local session/queue.
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { status: 'offline', token: current.token };
  }

  const needsRefresh =
    Boolean(params.force) ||
    params.reason === 'reactive_401' ||
    shouldProactivelyRefreshScannerToken(current.token);

  if (!needsRefresh) {
    return { status: 'valid', token: current.token };
  }

  // Condition #3: never interrupt an active scan / validation / modal on background timer ticks.
  if (params.reason === 'background' && isScannerBusy()) {
    return { status: 'deferred_busy', token: current.token };
  }

  if (inFlightScannerClientRefresh) {
    return inFlightScannerClientRefresh;
  }

  const staleToken = current.token;
  inFlightScannerClientRefresh = (async (): Promise<ScannerRefreshOutcome> => {
    try {
      const latest = getScannerSession();
      if (
        latest?.token &&
        latest.token !== staleToken &&
        !shouldProactivelyRefreshScannerToken(latest.token)
      ) {
        return { status: 'refreshed', token: latest.token };
      }

      const res = await fetch('/api/scanner-auth/refresh', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-YTI-Scanner-Auth': '1',
        },
        credentials: 'same-origin',
      });

      if (res.ok) {
        const data = (await res.json()) as Omit<AuthRefreshResponse, 'refreshToken'>;
        if (data?.token && data?.user) {
          setScannerSession({ token: data.token, user: data.user });
          try {
            channel?.postMessage({
              type: 'SCANNER_TOKEN_REFRESHED',
              token: data.token,
              user: data.user,
            } satisfies ScannerAuthBroadcast);
          } catch {
            /* ignore */
          }
          return { status: 'refreshed', token: data.token };
        }
      }

      if (res.status === 401 || res.status === 400) {
        terminateScannerSessionWhenIdle(SCANNER_SESSION_EXPIRED_NOTICE);
        return { status: 'unrecoverable', token: null };
      }

      return { status: 'transient_failure', token: current.token };
    } catch {
      return { status: 'transient_failure', token: current.token };
    }
  })().finally(() => {
    inFlightScannerClientRefresh = null;
  });

  return inFlightScannerClientRefresh;
}

/**
 * Watches the active Scanner JWT without polling: schedules one timer before `exp`, defers while
 * `isScannerBusy()` is true, and re-checks when returning online or when busy state clears.
 */
export function useScannerTokenLifecycleWatcher(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    ensureScannerBroadcast();

    let timer: ReturnType<typeof setTimeout> | undefined;
    let deferredWhileBusy = false;

    const scheduleCheck = async () => {
      clearTimeout(timer);
      const session = getScannerSession();
      if (!session?.token) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;

      const remaining = msUntilScannerTokenExpiry(session.token);
      if (remaining === null) return;

      if (remaining <= SCANNER_PROACTIVE_REFRESH_MARGIN_MS) {
        if (isScannerBusy()) {
          deferredWhileBusy = true;
          return;
        }
        deferredWhileBusy = false;
        const outcome = await ensureFreshScannerToken({ reason: 'background' });
        if (outcome.status === 'transient_failure') {
          timer = setTimeout(() => void scheduleCheck(), 30_000);
        }
        return;
      }

      const delay = Math.max(5_000, remaining - SCANNER_PROACTIVE_REFRESH_MARGIN_MS);
      timer = setTimeout(() => void scheduleCheck(), Math.min(delay, MAX_TIMER_DELAY_MS));
    };

    const unsubSession = subscribeScannerSession(() => {
      void scheduleCheck();
    });
    const unsubBusy = subscribeScannerBusy(() => {
      if (!isScannerBusy() && deferredWhileBusy) {
        deferredWhileBusy = false;
        void scheduleCheck();
      }
    });
    const onOnline = () => void scheduleCheck();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void scheduleCheck();
      }
    };

    void scheduleCheck();
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearTimeout(timer);
      unsubSession();
      unsubBusy();
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
}
