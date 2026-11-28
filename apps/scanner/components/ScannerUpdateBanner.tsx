'use client';

import { useEffect, useState } from 'react';
import { useAppUpdate } from '@/lib/hooks/use-app-update';
import { isScannerBusy, useScannerBusy } from '@/lib/scanner-busy';

const BUILD_ID = process.env.NODE_ENV === 'production' ? (process.env.NEXT_PUBLIC_APP_BUILD_ID ?? '') : '';

/**
 * V3.4-E3 — "Hay una actualización del scanner disponible." The button stays disabled while a scan,
 * validation, result or offline sync is in progress; session (localStorage) and offline queue (IndexedDB)
 * survive the reload.
 */
export function ScannerUpdateBanner() {
  const { prompt, dismiss, applyUpdate } = useAppUpdate({ currentBuildId: BUILD_ID, storagePrefix: 'yts' });
  const busy = useScannerBusy();
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine !== false);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);

  if (prompt.kind === 'hidden') return null;

  const onUpdate = () => {
    if (isScannerBusy()) return;
    applyUpdate();
  };

  const hint = busy
    ? 'Terminá la validación en curso para actualizar.'
    : !online
      ? 'Sin conexión: actualizá cuando vuelva internet.'
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[80] mx-auto max-w-md rounded-xl border border-scanner-border bg-scanner-muted p-3 shadow-2xl"
    >
      {prompt.kind === 'available' ? (
        <>
          <p className="text-sm text-white">Hay una actualización del scanner disponible.</p>
          {hint ? <p className="mt-1 text-xs text-white/60">{hint}</p> : null}
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={dismiss}
              className="rounded-lg px-3 py-2 text-sm text-white/70 hover:text-white"
            >
              Más tarde
            </button>
            <button
              type="button"
              onClick={onUpdate}
              disabled={busy || !online}
              className="rounded-lg bg-scanner-accent px-4 py-2 text-sm font-semibold text-scanner-bg hover:bg-scanner-accent-hover disabled:opacity-50"
            >
              Actualizar scanner
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-white">
            No se pudo aplicar la actualización. Cerrá y volvé a abrir el scanner.
          </p>
          <button
            type="button"
            onClick={dismiss}
            className="shrink-0 rounded-lg px-3 py-2 text-sm text-white/70 hover:text-white"
          >
            Cerrar
          </button>
        </div>
      )}
    </div>
  );
}
