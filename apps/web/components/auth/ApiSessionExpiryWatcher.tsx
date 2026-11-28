'use client';

import { useCallback, useEffect, useRef } from 'react';
import { signOut, useSession } from 'next-auth/react';
import { useToast } from '@/components/ui/Toast';
import {
  API_SESSION_EXPIRED_TOAST,
  API_SESSION_REJECTED_EVENT,
  MAX_TIMER_DELAY_MS,
  msUntilApiTokenExpiry,
} from '@/lib/auth/apiSessionExpiry';

/**
 * Ends the web session when the API token it carries expires (one timer at `exp`, re-checked when
 * the tab becomes visible) or when the API rejects it. Signing out changes the query identity, so
 * `QueryIdentityReset` refetches everything as a guest. No polling.
 *
 * Cierra la sesión web cuando vence (o la API rechaza) el token de la API. Sin polling: un timer
 * al vencimiento y un chequeo al volver a la pestaña.
 */
export function ApiSessionExpiryWatcher() {
  const { data, status } = useSession();
  const { addToast } = useToast();
  const token = (data?.user as { accessToken?: string } | undefined)?.accessToken ?? null;
  const endedFor = useRef<string | null>(null);

  const endSession = useCallback(
    (expiredToken: string) => {
      if (endedFor.current === expiredToken) return;
      endedFor.current = expiredToken;
      signOut({ redirect: false })
        .then(() => addToast(API_SESSION_EXPIRED_TOAST, 'info', 6000))
        .catch(() => {
          endedFor.current = null;
        });
    },
    [addToast],
  );

  useEffect(() => {
    if (status !== 'authenticated' || !token) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      clearTimeout(timer);
      const ms = msUntilApiTokenExpiry(token);
      if (ms === null) return;
      if (ms <= 0) {
        endSession(token);
        return;
      }
      timer = setTimeout(check, Math.min(ms, MAX_TIMER_DELAY_MS));
    };
    const onRejected = () => endSession(token);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };

    check();
    window.addEventListener(API_SESSION_REJECTED_EVENT, onRejected);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(API_SESSION_REJECTED_EVENT, onRejected);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [status, token, endSession]);

  return null;
}
