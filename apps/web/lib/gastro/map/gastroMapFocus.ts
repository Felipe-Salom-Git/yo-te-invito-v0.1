/**
 * V3.5-UX S3 — Focus request of the gastro map (pure, no React / Google).
 * Solicitud de foco del mapa: separa «elegir un local desde el listado» (centrar + scroll)
 * de «tocar un pin» (solo mantener visible), y decide cuándo hay que hacer scroll de página.
 */

/** Zoom below which a list selection zooms in so the chosen local is actually legible. */
export const GASTRO_MAP_FOCUS_MIN_ZOOM = 14;
/** Tailwind `lg`: from here the list sits BESIDE the map, so the page never needs to scroll. */
export const GASTRO_MAP_SIDE_LIST_MIN_WIDTH_PX = 1024;
/** Share of the map that must be visible; below it the page scrolls to the map. */
export const GASTRO_MAP_MIN_VISIBLE_RATIO = 0.6;

import type { GastroMapViewMode } from './gastroMapMode';

export type GastroMapFocusRequest = { id: string; nonce: number };

/** A new request every time (even for the same id), so selecting twice re-centers twice. */
export function nextGastroMapFocusRequest(
  previous: GastroMapFocusRequest | null,
  id: string,
): GastroMapFocusRequest {
  return { id, nonce: (previous?.nonce ?? 0) + 1 };
}

/** Keep the current zoom when it is already close enough; only zoom in when it is too far out. */
export function resolveGastroMapFocusZoom(
  currentZoom: number | null | undefined,
  minZoom: number = GASTRO_MAP_FOCUS_MIN_ZOOM,
): number {
  if (typeof currentZoom !== 'number' || !Number.isFinite(currentZoom)) return minZoom;
  return currentZoom >= minZoom ? currentZoom : minZoom;
}

export type GastroMapScrollInput = {
  viewportWidth: number;
  viewportHeight: number;
  /** `getBoundingClientRect()` of the map section. */
  mapTop: number;
  mapBottom: number;
  /** Space taken by the sticky navbar (`scroll-padding-top` of `html` + the section's `scroll-margin-top`). */
  topOffset: number;
  /** Active display mode: decides where the list sits, not just the breakpoint. */
  mode: GastroMapViewMode;
};

/**
 * The list sits BESIDE the map (so the page never needs to scroll) only on desktop AND in normal
 * mode. In expanded mode the list goes below the map at every width.
 * El listado está al lado del mapa solo en escritorio y modo normal; en expandido va debajo.
 */
export function isGastroMapListBesideMap(viewportWidth: number, mode: GastroMapViewMode): boolean {
  return mode === 'normal' && viewportWidth >= GASTRO_MAP_SIDE_LIST_MIN_WIDTH_PX;
}

/**
 * Scroll only when the list is not beside the map (mobile/tablet, or expanded mode on any width)
 * AND the map is mostly out of view (hidden under the navbar or below the fold). Never in
 * fullscreen (the underlying page must not move), never when the map is visible.
 */
export function shouldScrollToGastroMap(input: GastroMapScrollInput): boolean {
  if (input.mode === 'fullscreen') return false;
  if (isGastroMapListBesideMap(input.viewportWidth, input.mode)) return false;
  const height = input.mapBottom - input.mapTop;
  if (!(height > 0)) return false;
  const visibleTop = Math.max(input.mapTop, input.topOffset);
  const visibleBottom = Math.min(input.mapBottom, input.viewportHeight);
  const visible = Math.max(0, visibleBottom - visibleTop);
  return visible < height * GASTRO_MAP_MIN_VISIBLE_RATIO;
}

export function resolveGastroMapScrollBehavior(prefersReducedMotion: boolean): 'auto' | 'smooth' {
  return prefersReducedMotion ? 'auto' : 'smooth';
}
