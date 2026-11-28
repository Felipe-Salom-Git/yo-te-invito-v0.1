'use client';

import { useEffect, useRef } from 'react';
import type { GastroMapCardModel } from '@/lib/gastro/map/gastroMapCard';

export type GastroMapGroupChooserProps = {
  models: GastroMapCardModel[];
  onPick: (id: string) => void;
  onClose: () => void;
};

/**
 * V3.4-E2 — Several locals share (almost) the same spot and zooming cannot separate them.
 * Instead of stacking pins, the user picks one from a short list.
 * Varios locales en el mismo punto: se elige uno de una lista corta.
 */
export function GastroMapGroupChooser({ models, onPick, onClose }: GastroMapGroupChooserProps) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-label={`${models.length} locales en este punto`}
      className="relative max-h-full overflow-y-auto rounded-2xl border border-white/15 bg-neutral-950/95 p-3 shadow-2xl backdrop-blur focus:outline-none"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar lista de locales"
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-xl text-white/80 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      >
        <span aria-hidden>×</span>
      </button>
      <p className="pr-10 text-sm font-semibold text-white">{models.length} locales en este punto</p>
      <ul className="mt-2 space-y-1">
        {models.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => onPick(m.id)}
              className="flex min-h-[44px] w-full flex-col justify-center rounded-lg px-3 py-1.5 text-left hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            >
              <span className="line-clamp-1 text-sm font-medium text-white">{m.name}</span>
              {m.locationLine ? (
                <span className="line-clamp-1 text-xs text-white/60">{m.locationLine}</span>
              ) : null}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
