/**
 * V3.5-UX S5 — Display modes of the gastro map (pure, no React / Google / DOM).
 * Modos del mapa: normal, expandido y pantalla completa. Una sola instancia del mapa: los modos
 * solo cambian clases del contenedor (ver `GastroMapView`), nunca remontan el canvas.
 */

export type GastroMapViewMode = 'normal' | 'expanded' | 'fullscreen';

export type GastroMapModeState = {
  mode: GastroMapViewMode;
  /** Mode to go back to when leaving fullscreen (never `fullscreen`). */
  previous: Exclude<GastroMapViewMode, 'fullscreen'>;
};

export const INITIAL_GASTRO_MAP_MODE: GastroMapModeState = { mode: 'normal', previous: 'normal' };

/** Normal ↔ Expanded. Ignored while in fullscreen (its own button exits it). */
export function toggleGastroMapExpanded(state: GastroMapModeState): GastroMapModeState {
  if (state.mode === 'fullscreen') return state;
  const next = state.mode === 'normal' ? 'expanded' : 'normal';
  return { mode: next, previous: next };
}

export function enterGastroMapFullscreen(state: GastroMapModeState): GastroMapModeState {
  if (state.mode === 'fullscreen') return state;
  return { mode: 'fullscreen', previous: state.mode };
}

export function exitGastroMapFullscreen(state: GastroMapModeState): GastroMapModeState {
  if (state.mode !== 'fullscreen') return state;
  return { mode: state.previous, previous: state.previous };
}

/** Leaves any enlarged mode (Escape, last priority). */
export function exitGastroMapMode(state: GastroMapModeState): GastroMapModeState {
  if (state.mode === 'fullscreen') return exitGastroMapFullscreen(state);
  return { mode: 'normal', previous: 'normal' };
}

export type GastroMapEscapeAction = 'close-selection' | 'close-filters' | 'exit-mode' | 'none';

/**
 * Escape priority when the PAGE receives the key (expanded, or fullscreen without the native API):
 * 1) open card / group chooser, 2) open filters panel, 3) leave the enlarged mode.
 * In native fullscreen the browser consumes the first Escape itself (it exits fullscreen).
 */
export function resolveGastroMapEscapeAction(input: {
  hasSelection: boolean;
  filtersOpen: boolean;
  mode: GastroMapViewMode;
}): GastroMapEscapeAction {
  if (input.hasSelection) return 'close-selection';
  if (input.filtersOpen) return 'close-filters';
  if (input.mode !== 'normal') return 'exit-mode';
  return 'none';
}

/** Native Fullscreen API usable on this element? (false on iPhone Safari, some embedded webviews). */
export function isGastroMapNativeFullscreenAvailable(
  doc: { fullscreenEnabled?: boolean } | null | undefined,
  el: { requestFullscreen?: unknown } | null | undefined,
): boolean {
  return Boolean(doc?.fullscreenEnabled) && typeof el?.requestFullscreen === 'function';
}

export function gastroMapModeLabel(mode: GastroMapViewMode): string {
  if (mode === 'expanded') return 'Mapa expandido';
  if (mode === 'fullscreen') return 'Mapa a pantalla completa';
  return 'Mapa en tamaño normal';
}

type LayoutClasses = { grid: string; filters: string; map: string; notice: string; list: string };

const NORMAL: LayoutClasses = {
  grid: 'lg:grid lg:h-[calc(100dvh-var(--public-navbar-height)-6rem)] lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:grid-rows-[auto_auto_minmax(0,1fr)] lg:gap-x-6',
  // A tall filter set scrolls inside its own box instead of squeezing the list or spilling out of the grid.
  filters:
    'lg:col-start-1 lg:row-start-1 lg:max-h-[calc((100dvh-var(--public-navbar-height)-6rem)*0.45)] lg:overflow-y-auto',
  map: 'relative mt-2 h-[calc(100dvh-var(--public-navbar-height)-14rem)] min-h-[300px] lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mt-0 lg:h-full',
  notice: 'mt-3 lg:col-start-1 lg:row-start-2 lg:my-2',
  list: 'mt-3 lg:col-start-1 lg:row-start-3 lg:mt-0 lg:overflow-y-auto',
};

/** Content width, ~80 % of the viewport high; filters stay on top and the list moves below the map. */
const EXPANDED: LayoutClasses = {
  grid: 'lg:grid lg:grid-cols-1 lg:gap-y-3',
  filters: 'lg:col-start-1 lg:row-start-1',
  map: 'relative mt-2 h-[80dvh] min-h-[360px] lg:col-start-1 lg:row-start-2 lg:mt-0',
  notice: 'mt-3 lg:col-start-1 lg:row-start-3',
  list: 'mt-3 lg:col-start-1 lg:row-start-4 lg:mt-0',
};

/** The map section leaves the flow and covers the screen (native fullscreen or CSS fallback). */
export const GASTRO_MAP_FULLSCREEN_SECTION_CLASS =
  'fixed inset-0 z-[1000] h-[100dvh] w-screen rounded-none';

/** Layout classes per mode. In fullscreen the rest of the page keeps the layout it had before. */
export function gastroMapLayoutClasses(state: GastroMapModeState): LayoutClasses {
  const base = (state.mode === 'fullscreen' ? state.previous : state.mode) === 'expanded' ? EXPANDED : NORMAL;
  return state.mode === 'fullscreen' ? { ...base, map: GASTRO_MAP_FULLSCREEN_SECTION_CLASS } : base;
}
