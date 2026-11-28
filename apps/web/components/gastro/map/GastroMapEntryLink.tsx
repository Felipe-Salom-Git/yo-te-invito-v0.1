'use client';

import Image from 'next/image';
import Link from 'next/link';
import { GASTRO_MAP_PIN_INTRINSIC, GASTRO_MAP_PIN_SRC } from '@/lib/gastro/map/gastroMapPin';

export const GASTRO_MAP_HREF = '/gastronomicos/mapa';

/**
 * V3.4-E2 — Visible access to the gastro map from the Gastronomía landing.
 * Sits next to (never instead of) the carousels. Uses the official pin asset.
 * Acceso visible al mapa desde Gastronomía; convive con los carruseles.
 */
export function GastroMapEntryLink() {
  return (
    <div className="mt-4 px-4 sm:px-6">
      <Link
        href={GASTRO_MAP_HREF}
        className="group flex min-h-[56px] items-center gap-3 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 transition hover:border-accent hover:bg-accent/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
      >
        <Image
          src={GASTRO_MAP_PIN_SRC}
          alt=""
          width={GASTRO_MAP_PIN_INTRINSIC.width}
          height={GASTRO_MAP_PIN_INTRINSIC.height}
          className="h-9 w-auto shrink-0"
        />
        <span className="min-w-0">
          <span className="block text-sm font-bold uppercase tracking-wide text-white">
            Ver mapa de locales
          </span>
          <span className="block text-xs text-white/70">
            Encontrá restaurantes, bares y cafés cerca tuyo y entrá a su ficha.
          </span>
        </span>
        <span aria-hidden className="ml-auto text-lg text-accent transition group-hover:translate-x-0.5">
          →
        </span>
      </Link>
    </div>
  );
}
