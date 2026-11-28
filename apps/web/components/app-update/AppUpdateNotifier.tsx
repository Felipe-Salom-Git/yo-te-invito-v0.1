'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CURRENT_APP_BUILD_ID } from '@/lib/app-update/buildId';
import { useAppUpdate } from '@/lib/app-update/useAppUpdate';
import { clearUnsavedChanges, hasUnsavedChanges, trackUnsavedChanges } from '@/lib/app-update/unsavedChanges';

/** Paths where the banner waits (payment in progress). */
const DEFERRED_PATH_PREFIXES = ['/checkout'] as const;

const UNSAVED_CONFIRM =
  'Tenés cambios sin guardar en esta página. Si actualizás ahora se van a perder. ¿Actualizar igual?';

const BUILD_ID = process.env.NODE_ENV === 'production' ? CURRENT_APP_BUILD_ID : '';

function isDeferredPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return DEFERRED_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * V3.4-E3 — "Hay una nueva versión de Yo Te Invito disponible." Opt-in reload, never automatic.
 * Banner de nueva versión: el usuario decide cuándo recargar; la sesión se conserva (cookie NextAuth).
 */
export function AppUpdateNotifier() {
  const pathname = usePathname();
  const { prompt, dismiss, applyUpdate } = useAppUpdate({ currentBuildId: BUILD_ID, storagePrefix: 'yti' });
  const [online, setOnline] = useState(true);

  useEffect(() => trackUnsavedChanges(document), []);

  useEffect(() => {
    clearUnsavedChanges();
  }, [pathname]);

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

  if (prompt.kind === 'hidden' || isDeferredPath(pathname)) return null;

  const onUpdate = () => {
    if (hasUnsavedChanges() && !window.confirm(UNSAVED_CONFIRM)) return;
    applyUpdate();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[70] mx-auto max-w-md rounded-xl border border-border bg-bg-muted/95 p-3 shadow-2xl backdrop-blur-sm sm:inset-x-auto sm:right-4"
    >
      {prompt.kind === 'available' ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-0 flex-1 text-sm text-text">Hay una nueva versión de Yo Te Invito disponible.</p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={dismiss}
              className="rounded-lg px-3 py-2 text-sm text-text-muted hover:text-text focus:outline-none focus:ring-2 focus:ring-accent/60"
            >
              Más tarde
            </button>
            <button
              type="button"
              onClick={onUpdate}
              disabled={!online}
              title={online ? undefined : 'Sin conexión: actualizá cuando vuelva internet.'}
              className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover focus:outline-none focus:ring-2 focus:ring-accent/60 disabled:opacity-50"
            >
              Actualizar
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-0 flex-1 text-sm text-text">
            No se pudo aplicar la actualización. Cerrá y volvé a abrir Yo Te Invito para usar la nueva versión.
          </p>
          <button
            type="button"
            onClick={dismiss}
            className="shrink-0 rounded-lg px-3 py-2 text-sm text-text-muted hover:text-text focus:outline-none focus:ring-2 focus:ring-accent/60"
          >
            Cerrar
          </button>
        </div>
      )}
    </div>
  );
}
