'use client';

import { useCallback, useRef, useState } from 'react';
import type { GastroMapViewMode } from '@/lib/gastro/map/gastroMapMode';
import {
  nextGastroMapFocusRequest,
  resolveGastroMapScrollBehavior,
  shouldScrollToGastroMap,
  type GastroMapFocusRequest,
} from '@/lib/gastro/map/gastroMapFocus';

/**
 * V3.5-UX S3 — «Elegir desde el listado»: pide al mapa centrar el local (`focusRequest`) y, solo
 * si el mapa no se ve (tablet / móvil, o modo expandido en cualquier ancho; nunca en pantalla completa), desplaza la página hasta él respetando la navbar sticky
 * (`scroll-padding-top` global de `html` + `scroll-margin-top` de la sección) y `prefers-reduced-motion`.
 * Nunca se llama al filtrar ni al tocar un pin: solo desde el listado.
 */
export function useGastroMapFocus() {
  const mapSectionRef = useRef<HTMLDivElement>(null);
  const [focusRequest, setFocusRequest] = useState<GastroMapFocusRequest | null>(null);

  const requestFocus = useCallback((id: string, mode: GastroMapViewMode) => {
    setFocusRequest((prev) => nextGastroMapFocusRequest(prev, id));
    const el = mapSectionRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    // The navbar height already lives in `html { scroll-padding-top }` (globals.css); the section only adds a small gap.
    const topOffset =
      (Number.parseFloat(window.getComputedStyle(document.documentElement).scrollPaddingTop) || 0) +
      (Number.parseFloat(window.getComputedStyle(el).scrollMarginTop) || 0);
    const mustScroll = shouldScrollToGastroMap({
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      mapTop: rect.top,
      mapBottom: rect.bottom,
      topOffset,
      mode,
    });
    if (!mustScroll) return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    el.scrollIntoView({ behavior: resolveGastroMapScrollBehavior(reduced), block: 'start' });
  }, []);

  return { mapSectionRef, focusRequest, requestFocus };
}
