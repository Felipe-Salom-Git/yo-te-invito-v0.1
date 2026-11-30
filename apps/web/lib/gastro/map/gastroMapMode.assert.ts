/**
 * V3.5-UX S5 — Display modes of the gastro map: state machine, Escape priority, fullscreen
 * availability, per-mode layout classes and wiring guards (single map instance, no extra SDK load).
 * Modos del mapa: máquina de estados, prioridad de Escape y guardas de cableado.
 * Run: pnpm --filter api run test:web-gastro-map-mode
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  GASTRO_MAP_FULLSCREEN_SECTION_CLASS,
  INITIAL_GASTRO_MAP_MODE,
  enterGastroMapFullscreen,
  exitGastroMapFullscreen,
  exitGastroMapMode,
  gastroMapLayoutClasses,
  gastroMapModeLabel,
  isGastroMapNativeFullscreenAvailable,
  resolveGastroMapEscapeAction,
  toggleGastroMapExpanded,
} from './gastroMapMode';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

// ---------- State machine ----------
{
  const n = INITIAL_GASTRO_MAP_MODE;
  assert(n.mode === 'normal', 'starts in normal mode');
  const e = toggleGastroMapExpanded(n);
  assert(e.mode === 'expanded', 'normal → expanded');
  assert(toggleGastroMapExpanded(e).mode === 'normal', 'expanded → normal');
  const f1 = enterGastroMapFullscreen(n);
  assert(f1.mode === 'fullscreen' && f1.previous === 'normal', 'fullscreen from normal remembers normal');
  assert(exitGastroMapFullscreen(f1).mode === 'normal', 'leaving fullscreen returns to normal');
  const f2 = enterGastroMapFullscreen(e);
  assert(f2.mode === 'fullscreen' && f2.previous === 'expanded', 'fullscreen from expanded remembers expanded');
  assert(exitGastroMapFullscreen(f2).mode === 'expanded', 'leaving fullscreen returns to expanded (state restored)');
  assert(toggleGastroMapExpanded(f1) === f1, 'expand toggle is ignored while in fullscreen');
  assert(enterGastroMapFullscreen(f1) === f1, 'entering fullscreen twice is a no-op');
  assert(exitGastroMapFullscreen(n) === n && exitGastroMapFullscreen(e) === e, 'exit-fullscreen outside fullscreen is a no-op');
  assert(exitGastroMapMode(e).mode === 'normal', 'exit mode from expanded → normal');
  assert(exitGastroMapMode(f2).mode === 'expanded', 'exit mode from fullscreen → previous mode');
  assert(exitGastroMapMode(n) === n || exitGastroMapMode(n).mode === 'normal', 'exit mode in normal stays normal');
  assert(gastroMapModeLabel('expanded') === 'Mapa expandido' && gastroMapModeLabel('fullscreen') === 'Mapa a pantalla completa', 'announcements per mode');
}

// ---------- Escape priority (selection → filters → mode) ----------
{
  const r = resolveGastroMapEscapeAction;
  assert(r({ hasSelection: true, filtersOpen: true, mode: 'fullscreen' }) === 'close-selection', '1st: open card / chooser closes first');
  assert(r({ hasSelection: false, filtersOpen: true, mode: 'expanded' }) === 'close-filters', '2nd: open filters panel closes next');
  assert(r({ hasSelection: false, filtersOpen: false, mode: 'expanded' }) === 'exit-mode', '3rd: then the expanded mode is left');
  assert(r({ hasSelection: false, filtersOpen: false, mode: 'fullscreen' }) === 'exit-mode', '3rd: or the CSS-fallback fullscreen');
  assert(r({ hasSelection: false, filtersOpen: false, mode: 'normal' }) === 'none', 'nothing to do in normal mode → Escape untouched');
  assert(r({ hasSelection: true, filtersOpen: false, mode: 'normal' }) === 'close-selection', 'card still closes with Escape in normal mode');
}

// ---------- Fullscreen API availability ----------
{
  const el = { requestFullscreen: () => Promise.resolve() };
  assert(isGastroMapNativeFullscreenAvailable({ fullscreenEnabled: true }, el) === true, 'native API available');
  assert(isGastroMapNativeFullscreenAvailable({ fullscreenEnabled: false }, el) === false, 'fullscreen disabled by the browser → CSS fallback');
  assert(isGastroMapNativeFullscreenAvailable({ fullscreenEnabled: true }, {}) === false, 'element without requestFullscreen (iPhone Safari) → CSS fallback');
  assert(isGastroMapNativeFullscreenAvailable(undefined, el) === false && isGastroMapNativeFullscreenAvailable({ fullscreenEnabled: true }, null) === false, 'missing document/element → CSS fallback');
}

// ---------- Layout classes per mode ----------
{
  const normal = gastroMapLayoutClasses(INITIAL_GASTRO_MAP_MODE);
  const expanded = gastroMapLayoutClasses(toggleGastroMapExpanded(INITIAL_GASTRO_MAP_MODE));
  assert(/lg:grid-cols-\[minmax\(0,22rem\)/.test(normal.grid) && /lg:h-\[calc\(100dvh/.test(normal.grid), 'normal keeps the current two-column layout');
  assert(/min-h-\[300px\]/.test(normal.map), 'normal keeps the phone map height');
  assert(/lg:grid-cols-1/.test(expanded.grid) && !/lg:h-\[calc/.test(expanded.grid), 'expanded: single full-width column, no fixed grid height');
  assert(/h-\[80dvh\]/.test(expanded.map), 'expanded: ~80 % of the viewport height');
  assert(/lg:row-start-2/.test(expanded.map) && /lg:row-start-4/.test(expanded.list), 'expanded: filters on top, list below the map');
  assert(/lg:row-start-1/.test(expanded.filters), 'expanded: filters stay accessible above the map');
  assert(/lg:row-start-3/.test(expanded.notice), 'expanded: the note flows between the map and the list (no overlay)');
  const full = gastroMapLayoutClasses(enterGastroMapFullscreen(toggleGastroMapExpanded(INITIAL_GASTRO_MAP_MODE)));
  assert(full.map === GASTRO_MAP_FULLSCREEN_SECTION_CLASS && /fixed inset-0/.test(full.map) && /z-\[1000\]/.test(full.map), 'fullscreen: the map section covers the screen above the navbar');
  assert(!/\brelative\b/.test(full.map) && /\brelative\b/.test(normal.map) && /\brelative\b/.test(expanded.map), 'only ONE position utility per mode (relative + fixed would let relative win and break the CSS fallback)');
  assert(full.list === expanded.list && full.grid === expanded.grid, 'fullscreen keeps the previous layout for the rest of the page');
  const fullFromNormal = gastroMapLayoutClasses(enterGastroMapFullscreen(INITIAL_GASTRO_MAP_MODE));
  assert(fullFromNormal.list === normal.list, 'fullscreen from normal keeps the normal layout underneath');
}

// ---------- Wiring guards ----------
{
  const webRoot = resolve(__dirname, '../../..');
  const read = (rel: string) => readFileSync(join(webRoot, rel), 'utf8');
  const view = read('components/gastro/map/GastroMapView.tsx');
  const hook = read('components/gastro/map/useGastroMapMode.ts');
  const canvas = read('components/gastro/map/GastroMapCanvas.tsx');
  const stage = read('components/gastro/map/GastroMapStage.tsx');
  const controls = read('components/gastro/map/GastroMapModeControls.tsx');
  assert((view.match(/<GastroMapStage/g) ?? []).length === 1 && (view.match(/<GastroMapCanvas/g) ?? []).length === 0, 'one single map stage in the tree (no duplicate instance per mode)');
  assert((view.match(/ref=\{mapSectionRef\}/g) ?? []).length === 1, 'one single map section element is reused by every mode');
  assert(!/\brelative\b/.test(view.match(/className=\{`scroll-mt-2[^`]*`\}/)?.[0] ?? 'relative'), 'the map section class in the view does not hard-code a position utility');
  assert(!/key=\{[^}]*mode/.test(view), 'the mode never changes a React key (the map is not remounted)');
  assert(/useGoogleMaps/.test(stage) && !/maps\.googleapis\.com/.test(hook + canvas + controls + view), 'no additional Google SDK load');
  assert(/requestFullscreen/.test(hook) && /exitFullscreen/.test(hook) && /fullscreenchange/.test(hook), 'native Fullscreen API with state reconciliation');
  assert(/isGastroMapNativeFullscreenAvailable/.test(hook) && /catch/.test(hook), 'CSS fallback when the API is missing or refused');
  assert(/body\.style\.overflow/.test(hook) && /scrollTo/.test(hook), 'scroll is locked in fullscreen and restored on exit');
  assert(/focus\(/.test(hook) && /fullscreenButtonRef/.test(hook) && /expandButtonRef/.test(hook), 'focus returns to the control on exit');
  assert(/greedy/.test(canvas) && /gestureHandling/.test(canvas), 'gesture handling follows the mode (greedy in fullscreen)');
  assert(/ResizeObserver/.test(canvas) && /setCenter\(keep\)/.test(canvas), 'the container resize keeps the map center');
  assert(/aria-pressed/.test(controls) && /aria-label/.test(controls) && /min-h-\[44px\]/.test(controls) && /aria-live/.test(controls), 'controls: accessible name, pressed state, 44 px target, announcements');
  assert(/aria-modal/.test(view) && /role=\{fullscreen && !native \? 'dialog'/.test(view), 'CSS-fallback fullscreen behaves as a modal dialog');
  assert(/showModeControls/.test(view) && /mode !== 'normal'/.test(view), 'the exit control stays available in an enlarged mode even if data fails');
  assert(!/[\u{1F300}-\u{1FAFF}]/u.test(controls), 'no emoji icons');
}

console.log('OK: gastro map modes');
