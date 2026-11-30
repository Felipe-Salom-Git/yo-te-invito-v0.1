/**
 * V3.5-UX S3 — Focus request, zoom and page-scroll decision of the gastro map (pure).
 * Solicitud de foco, zoom y decisión de scroll del mapa gastronómico.
 * Run: pnpm --filter api run test:web-gastro-map-focus
 */
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  GASTRO_MAP_FOCUS_MIN_ZOOM,
  nextGastroMapFocusRequest,
  resolveGastroMapFocusZoom,
  resolveGastroMapScrollBehavior,
  shouldScrollToGastroMap,
} from './gastroMapFocus';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

// ---------- Focus request: every selection is a new request ----------
{
  const a = nextGastroMapFocusRequest(null, 'x');
  const b = nextGastroMapFocusRequest(a, 'x');
  const c = nextGastroMapFocusRequest(b, 'y');
  assert(a.id === 'x' && a.nonce === 1, 'first request starts at nonce 1');
  assert(b.nonce === 2 && b.id === 'x', 'selecting the same local twice is a NEW request (re-centers again)');
  assert(c.nonce === 3 && c.id === 'y', 'consecutive selections of other locals increase the nonce');
}

// ---------- Zoom only when needed ----------
{
  assert(resolveGastroMapFocusZoom(12) === GASTRO_MAP_FOCUS_MIN_ZOOM, 'far zoom → zooms in to the minimum legible level');
  assert(resolveGastroMapFocusZoom(GASTRO_MAP_FOCUS_MIN_ZOOM) === GASTRO_MAP_FOCUS_MIN_ZOOM, 'already at the minimum → unchanged');
  assert(resolveGastroMapFocusZoom(17) === 17, 'already close → zoom untouched (never zooms out)');
  assert(resolveGastroMapFocusZoom(undefined) === GASTRO_MAP_FOCUS_MIN_ZOOM, 'unknown zoom → minimum');
  assert(resolveGastroMapFocusZoom(Number.NaN) === GASTRO_MAP_FOCUS_MIN_ZOOM, 'NaN zoom → minimum');
}

// ---------- Page scroll decision ----------
{
  const base = { viewportWidth: 390, viewportHeight: 800, topOffset: 72 };
  assert(
    shouldScrollToGastroMap({ ...base, mapTop: 1400, mapBottom: 1900 }) === true,
    'phone: map below the fold → scroll to it',
  );
  assert(
    shouldScrollToGastroMap({ ...base, mapTop: -600, mapBottom: -100 }) === true,
    'phone: map scrolled above the viewport → scroll to it',
  );
  assert(
    shouldScrollToGastroMap({ ...base, mapTop: -300, mapBottom: 150 }) === true,
    'phone: map mostly hidden under the navbar → scroll to it',
  );
  assert(
    shouldScrollToGastroMap({ ...base, mapTop: 100, mapBottom: 600 }) === false,
    'phone: map fully visible → no scroll',
  );
  assert(
    shouldScrollToGastroMap({ ...base, mapTop: 300, mapBottom: 900 }) === false,
    'phone: ≥ 60 % of the map visible → no scroll',
  );
  assert(
    shouldScrollToGastroMap({ viewportWidth: 820, viewportHeight: 1100, topOffset: 72, mapTop: 1300, mapBottom: 1800 }) === true,
    'tablet (< lg): map below the fold → scroll to it',
  );
  assert(
    shouldScrollToGastroMap({ viewportWidth: 1280, viewportHeight: 800, topOffset: 72, mapTop: 3000, mapBottom: 3600 }) === false,
    'desktop (list beside the map): never scrolls the page',
  );
  assert(
    shouldScrollToGastroMap({ ...base, mapTop: 100, mapBottom: 100 }) === false,
    'zero-height map → no scroll (nothing to show)',
  );
  assert(resolveGastroMapScrollBehavior(true) === 'auto', 'prefers-reduced-motion → instant scroll');
  assert(resolveGastroMapScrollBehavior(false) === 'smooth', 'default → smooth scroll');
}

// ---------- Wiring guards: scroll/center only from the list ----------
{
  const webRoot = resolve(__dirname, '../../..');
  const read = (rel: string) => readFileSync(join(webRoot, rel), 'utf8');
  const view = read('components/gastro/map/GastroMapView.tsx');
  const canvas = read('components/gastro/map/GastroMapCanvas.tsx');
  const hook = read('components/gastro/map/useGastroMapFocus.ts');
  assert(/onSelect=\{handleSelectFromList\}/.test(view), 'the list uses the list-origin handler');
  assert(/onSelectPoint=\{handleSelectPoint\}/.test(view), 'pin clicks keep the plain handler (no page scroll)');
  const plain = view.match(/const handleSelectPoint = [^\n]+/)?.[0] ?? '';
  assert(plain.length > 0 && !/requestFocus/.test(plain), 'pin selection never requests focus/scroll');
  assert((view.match(/requestFocus\(/g) ?? []).length === 1, 'requestFocus has a single caller (the list handler)');
  assert(!/scrollIntoView|scrollTo\(/.test(canvas) && !/scrollIntoView|scrollTo\(/.test(view), 'filters / map interactions never scroll the page');
  assert(/scrollIntoView/.test(hook) && /prefers-reduced-motion/.test(hook), 'scroll lives in the hook and honours reduced motion');
  assert(/scroll-mt-2/.test(view) && /scrollPaddingTop/.test(hook), 'scroll offset = global scroll-padding-top (navbar) + a small section margin (no double count)');
  assert(/href=\{model\.href\}/.test(read('components/gastro/map/GastroMapCard.tsx')), '«Ver local» stays an independent link to the ficha');
  assert(/prefers-reduced-motion/.test(canvas), 'canvas centering respects reduced motion (no animated pan)');
}

console.log('OK: gastro map focus');
