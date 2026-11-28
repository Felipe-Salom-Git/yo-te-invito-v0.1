'use client';

export type GastroMapStatePanelProps =
  | { variant: 'loading' }
  | { variant: 'empty' }
  | { variant: 'error'; onRetry: () => void; retrying: boolean };

/** Full-size placeholder for the map area: loading, error (with retry) or nothing published yet. */
export function GastroMapStatePanel(props: GastroMapStatePanelProps) {
  if (props.variant === 'loading') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-full w-full animate-pulse items-center justify-center bg-neutral-900"
      >
        <p className="text-sm text-white/60">Cargando locales…</p>
      </div>
    );
  }
  if (props.variant === 'error') {
    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center gap-3 bg-neutral-900 px-6 text-center"
      >
        <p className="text-sm font-semibold text-white">No pudimos cargar los locales</p>
        <button
          type="button"
          onClick={props.onRetry}
          disabled={props.retrying}
          className="min-h-[44px] rounded-xl border border-white/20 px-5 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-60"
        >
          Reintentar
        </button>
      </div>
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-neutral-900 px-6 text-center">
      <p className="text-sm text-white/70">Todavía no hay locales para mostrar en el mapa.</p>
    </div>
  );
}
