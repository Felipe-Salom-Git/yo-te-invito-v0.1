'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { gastroMapModeLabel, type GastroMapViewMode } from '@/lib/gastro/map/gastroMapMode';

const BTN =
  'pointer-events-auto flex min-h-[44px] min-w-[44px] items-center justify-center gap-2 rounded-lg border border-white/20 bg-neutral-950/90 px-3 text-sm font-semibold text-white shadow-lg backdrop-blur transition-colors hover:bg-neutral-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70';

const ICON = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export type GastroMapModeControlsProps = {
  mode: GastroMapViewMode;
  onToggleExpanded: () => void;
  onToggleFullscreen: () => void;
  expandButtonRef: RefObject<HTMLButtonElement>;
  fullscreenButtonRef: RefObject<HTMLButtonElement>;
};

/**
 * V3.5-UX S5 — Enter / leave the expanded and fullscreen modes. Real buttons (keyboard, 44 px),
 * `aria-pressed` state, text from `sm` and an announcement of every change for screen readers.
 * Controles de entrada y salida de los modos ampliados.
 */
export function GastroMapModeControls({
  mode,
  onToggleExpanded,
  onToggleFullscreen,
  expandButtonRef,
  fullscreenButtonRef,
}: GastroMapModeControlsProps) {
  const [announcement, setAnnouncement] = useState('');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setAnnouncement(gastroMapModeLabel(mode));
  }, [mode]);

  const expanded = mode === 'expanded';
  const fullscreen = mode === 'fullscreen';
  return (
    <div className="pointer-events-none absolute right-2 top-2 z-10 flex gap-2 sm:right-3 sm:top-3">
      {!fullscreen ? (
        <button
          ref={expandButtonRef}
          type="button"
          onClick={onToggleExpanded}
          aria-pressed={expanded}
          aria-label={expanded ? 'Reducir el mapa' : 'Expandir el mapa'}
          title={expanded ? 'Reducir el mapa' : 'Expandir el mapa'}
          data-testid="gastro-map-expand"
          className={BTN}
        >
          <svg {...ICON}>
            {expanded ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
          </svg>
          <span className="hidden sm:inline">{expanded ? 'Reducir' : 'Expandir'}</span>
        </button>
      ) : null}
      <button
        ref={fullscreenButtonRef}
        type="button"
        onClick={onToggleFullscreen}
        aria-pressed={fullscreen}
        aria-label={fullscreen ? 'Salir de pantalla completa' : 'Ver el mapa a pantalla completa'}
        title={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
        data-testid="gastro-map-fullscreen"
        className={BTN}
      >
        <svg {...ICON}>
          {fullscreen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M3 3h7v2H5v5H3V3zm18 0v7h-2V5h-5V3h7zM3 21v-7h2v5h5v2H3zm18 0h-7v-2h5v-5h2v7z" fill="currentColor" stroke="none" />}
        </svg>
        <span className={fullscreen ? 'inline' : 'hidden sm:inline'}>{fullscreen ? 'Salir' : 'Pantalla completa'}</span>
      </button>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </div>
  );
}
