'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  PWA_INSTALLED_STORAGE_KEY,
  PWA_INSTALL_PROMPT_EVENT,
  detectPwaPlatform,
  resolvePwaInstallMode,
  type PwaInstallMode,
} from './pwaInstall';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

declare global {
  interface Window {
    __ytiInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

const STANDALONE_QUERY = '(display-mode: standalone)';

function readInstalledFlag(): boolean {
  try {
    return window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function isStandalone(): boolean {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.(STANDALONE_QUERY).matches === true || nav.standalone === true;
}

function getSnapshot(): PwaInstallMode {
  const platform = detectPwaPlatform(window.navigator.userAgent, window.navigator.maxTouchPoints);
  return resolvePwaInstallMode({
    ...platform,
    isStandalone: isStandalone(),
    hasDeferredPrompt: Boolean(window.__ytiInstallPrompt),
    installedFlag: readInstalledFlag(),
  });
}

function getServerSnapshot(): PwaInstallMode {
  return 'unavailable';
}

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia?.(STANDALONE_QUERY);
  window.addEventListener(PWA_INSTALL_PROMPT_EVENT, onChange);
  media?.addEventListener?.('change', onChange);
  return () => {
    window.removeEventListener(PWA_INSTALL_PROMPT_EVENT, onChange);
    media?.removeEventListener?.('change', onChange);
  };
}

export type PwaPromptOutcome = 'accepted' | 'dismissed' | 'unavailable';

/** Install state shared by every "Instalar" entry point. / Estado de instalación compartido. */
export function usePwaInstall() {
  const mode = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const promptInstall = useCallback(async (): Promise<PwaPromptOutcome> => {
    const deferred = window.__ytiInstallPrompt;
    if (!deferred) return 'unavailable';
    try {
      await deferred.prompt();
      const { outcome } = await deferred.userChoice;
      return outcome;
    } catch {
      return 'unavailable';
    } finally {
      window.__ytiInstallPrompt = null;
      window.dispatchEvent(new Event(PWA_INSTALL_PROMPT_EVENT));
    }
  }, []);

  return { mode, promptInstall };
}
