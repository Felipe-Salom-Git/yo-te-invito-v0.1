'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  APP_UPDATE_CHECK_INTERVAL_MS,
  APP_UPDATE_INITIAL_DELAY_MS,
  appUpdateStorageKeys,
  buildAppVersionUrl,
  createAppUpdateWatcher,
  parseAppVersionResponse,
  parsePendingAppUpdate,
  resolveAppUpdatePrompt,
  resolveAppUpdateReloadOutcome,
  serializePendingAppUpdate,
  type AppUpdatePrompt,
} from '@yo-te-invito/shared';

function readStorage(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // Private mode / quota: the banner still works for this page view.
  }
}

const local = () => window.localStorage;
const session = () => window.sessionStorage;

async function fetchServerBuildId(): Promise<string | null> {
  const res = await fetch(buildAppVersionUrl(Date.now()), {
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  });
  if (!res.ok) return null;
  return parseAppVersionResponse(await res.json());
}

/**
 * Watches `/api/app-version` and exposes the banner state. Never reloads on its own.
 * Observa la versión desplegada; solo recarga cuando el usuario toca "Actualizar".
 * Same behaviour as apps/web/lib/app-update/useAppUpdate.ts (shared logic lives in @yo-te-invito/shared).
 */
export function useAppUpdate({ currentBuildId, storagePrefix }: { currentBuildId: string; storagePrefix: string }) {
  const keys = appUpdateStorageKeys(storagePrefix);
  const [serverBuildId, setServerBuildId] = useState<string | null>(null);
  const [dismissedBuildId, setDismissedBuildId] = useState<string | null>(null);
  const [failedBuildId, setFailedBuildId] = useState<string | null>(null);
  const enabled = currentBuildId.length > 0;

  useEffect(() => {
    if (!enabled) return;
    const pending = parsePendingAppUpdate(readStorage(session, keys.pendingTarget));
    writeStorage(session, keys.pendingTarget, null);
    const outcome = resolveAppUpdateReloadOutcome(currentBuildId, pending);
    if (outcome === 'failed' && pending) {
      writeStorage(session, keys.failed, pending.target);
      setFailedBuildId(pending.target);
      setServerBuildId(pending.target);
    } else if (outcome === 'applied') {
      writeStorage(session, keys.failed, null);
    } else {
      setFailedBuildId(readStorage(session, keys.failed));
    }
    setDismissedBuildId(readStorage(local, keys.dismissed));
  }, [enabled, currentBuildId, keys.pendingTarget, keys.failed, keys.dismissed]);

  useEffect(() => {
    if (!enabled) return;
    const watcher = createAppUpdateWatcher({
      currentBuildId,
      fetchServerBuildId,
      onNewBuild: setServerBuildId,
      isVisible: () => document.visibilityState === 'visible',
      isOnline: () => navigator.onLine !== false,
    });
    const check = () => void watcher.check();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') check();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) check();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === keys.dismissed) setDismissedBuildId(e.newValue);
    };
    const initial = window.setTimeout(check, APP_UPDATE_INITIAL_DELAY_MS);
    const interval = window.setInterval(check, APP_UPDATE_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', check);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('storage', onStorage);
    return () => {
      watcher.stop();
      window.clearTimeout(initial);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('storage', onStorage);
    };
  }, [enabled, currentBuildId, keys.dismissed]);

  const prompt: AppUpdatePrompt = enabled
    ? resolveAppUpdatePrompt({ currentBuildId, serverBuildId, dismissedBuildId, failedBuildId })
    : { kind: 'hidden' };

  /** "Más tarde" / "Cerrar": hidden in every tab until a newer build is deployed. */
  const dismiss = useCallback(() => {
    if (prompt.kind === 'hidden') return;
    writeStorage(local, keys.dismissed, prompt.buildId);
    writeStorage(session, keys.failed, null);
    setDismissedBuildId(prompt.buildId);
    setFailedBuildId(null);
  }, [prompt, keys.dismissed, keys.failed]);

  const applyUpdate = useCallback(() => {
    if (prompt.kind !== 'available') return;
    writeStorage(
      session,
      keys.pendingTarget,
      serializePendingAppUpdate({ from: currentBuildId, target: prompt.buildId }),
    );
    window.location.reload();
  }, [prompt, currentBuildId, keys.pendingTarget]);

  return { prompt, dismiss, applyUpdate };
}
