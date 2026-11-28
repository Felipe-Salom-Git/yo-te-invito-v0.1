'use client';

import { useCallback, useEffect, useRef } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { WEB_PROACTIVE_REFRESH_MARGIN_MS } from '@yo-te-invito/shared';
import { useToast } from '@/components/ui/Toast';
import {
  API_SESSION_EXPIRED_TOAST,
  API_SESSION_REJECTED_EVENT,
  MAX_TIMER_DELAY_MS,
  msUntilApiTokenExpiry,
} from '@/lib/auth/apiSessionExpiry';
import {
  requestWebTokenRefresh,
  subscribeWebAuthBroadcast,
  syncCoordinatorFromSession,
} from '@/lib/auth/clientRefreshCoordinator';

/**
 * V3.4-E3.1 / E3.2 — Renews the short-lived API token transparently before `exp` (one timer +
 * visibility check, never polling) and ends the web session cleanly with E3.1's toast only when
 * refresh is definitively unrecoverable or rejected.
 *
 * Renueva de forma transparente el accessToken antes de vencer (un único timer + chequeo de
 * visibilidad, sin polling) y cierra sesión sin redirección si la renovación falla definitivamente.
 */
export function ApiSessionExpiryWatcher() {
  const { data, status, update } = useSession();
  const { addToast } = useToast();
  const token = data?.user?.accessToken ?? null;
  const sessionError = data?.error;
  const endedSessionRef = useRef(false);
  const updateRef = useRef(update);
  updateRef.current = update;

  const endSession = useCallback(
    (showToast = true) => {
      if (endedSessionRef.current) return;
      endedSessionRef.current = true;
      signOut({ redirect: false })
        .then(() => {
          if (showToast) {
            addToast(API_SESSION_EXPIRED_TOAST, 'info', 6000);
          }
        })
        .catch(() => {
          endedSessionRef.current = false;
        });
    },
    [addToast],
  );

  useEffect(() => {
    syncCoordinatorFromSession(data ?? null);
    if (status === 'authenticated' && token && sessionError !== 'SESSION_EXPIRED') {
      endedSessionRef.current = false;
    }
    if (status === 'authenticated' && sessionError === 'SESSION_EXPIRED') {
      endSession(true);
    }
  }, [data, status, token, sessionError, endSession]);

  useEffect(() => {
    return subscribeWebAuthBroadcast((msg) => {
      if (msg.type === 'SESSION_TERMINATED' && status === 'authenticated') {
        endSession(false);
      } else if (msg.type === 'TOKEN_REFRESHED' && status === 'authenticated') {
        void updateRef.current?.();
      }
    });
  }, [status, endSession]);

  useEffect(() => {
    if (status !== 'authenticated' || !token) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const checkAndRenew = async () => {
      clearTimeout(timer);
      const ms = msUntilApiTokenExpiry(token);
      if (ms === null || cancelled) return;

      if (ms <= WEB_PROACTIVE_REFRESH_MARGIN_MS) {
        const result = await requestWebTokenRefresh({
          reason: 'watcher',
          staleToken: token,
          updateSession: updateRef.current,
        });
        if (cancelled) return;
        if (result.status === 'unrecoverable') {
          endSession(true);
          return;
        }
        if (result.status === 'transient_failure') {
          const remainingAfter = msUntilApiTokenExpiry(token) ?? 0;
          if (remainingAfter <= 0) {
            timer = setTimeout(() => void checkAndRenew(), 15_000);
          } else {
            timer = setTimeout(
              () => void checkAndRenew(),
              Math.min(Math.max(remainingAfter, 5_000), 30_000),
            );
          }
        }
        return;
      }

      const delay = Math.max(1_000, ms - WEB_PROACTIVE_REFRESH_MARGIN_MS);
      timer = setTimeout(() => void checkAndRenew(), Math.min(delay, MAX_TIMER_DELAY_MS));
    };

    const onRejected = () => endSession(true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkAndRenew();
      }
    };

    void checkAndRenew();
    window.addEventListener(API_SESSION_REJECTED_EVENT, onRejected);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener(API_SESSION_REJECTED_EVENT, onRejected);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [status, token, endSession]);

  return null;
}
