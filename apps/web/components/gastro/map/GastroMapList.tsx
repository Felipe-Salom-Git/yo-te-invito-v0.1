'use client';

import type { GastroMapCardModel } from '@/lib/gastro/map/gastroMapCard';
import { formatGastroMapDiscountLabel } from '@/lib/gastro/map/gastroMapCard';
import { GastroMapCardImage } from './GastroMapCard';

export type GastroMapListProps = {
  models: GastroMapCardModel[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

/**
 * V3.4-E2 — Accessible list of the locals currently on the map. It is the keyboard / screen-reader
 * path to every pin and the full fallback when Google Maps is unavailable.
 * Lista accesible de los locales del mapa: camino por teclado y alternativa sin Google Maps.
 */
export function GastroMapList({ models, selectedId, onSelect }: GastroMapListProps) {
  return (
    <ul className="divide-y divide-white/10" aria-label="Locales del mapa">
      {models.map((m) => {
        const selected = m.id === selectedId;
        return (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => onSelect(m.id)}
              aria-pressed={selected}
              className={`flex min-h-[64px] w-full items-center gap-3 px-3 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/70 ${
                selected ? 'bg-accent/15' : 'hover:bg-white/[0.06]'
              }`}
            >
              <GastroMapCardImage model={m} className="h-12 w-12 shrink-0 rounded-lg" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 text-sm font-semibold text-white">{m.name}</span>
                {m.locationLine ? (
                  <span className="line-clamp-1 text-xs text-white/60">{m.locationLine}</span>
                ) : null}
                {m.discount ? (
                  <span className="text-[11px] font-semibold text-accent">
                    {formatGastroMapDiscountLabel(m.discount)}
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
