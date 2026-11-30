/**
 * V3.4-E2 — Static guards for the gastro map: official pin asset, single Google loader,
 * mobile layout classes and no forbidden marker shortcuts.
 * Guardas estáticas: pin oficial, un solo loader de Google, layout mobile y sin atajos prohibidos.
 * Run: pnpm --filter api run test:web-gastro-map-layout
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GASTRO_MAP_PIN_INTRINSIC, GASTRO_MAP_PIN_SRC } from './gastroMapPin';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

const webRoot = resolve(__dirname, '../../..');
const read = (rel: string) => readFileSync(join(webRoot, rel), 'utf8');

// ---------- Official asset ----------
{
  const file = join(webRoot, 'public', GASTRO_MAP_PIN_SRC);
  assert(existsSync(file), 'official pin PNG exists in public/maps');
  const buf = readFileSync(file);
  assert(buf.subarray(1, 4).toString() === 'PNG', 'pin is a real PNG');
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  assert(
    width === GASTRO_MAP_PIN_INTRINSIC.width && height === GASTRO_MAP_PIN_INTRINSIC.height,
    'asset dimensions match the constants used for the anchor',
  );
  assert(buf.length < 40 * 1024, 'optimized asset stays under 40 KB (source was ~590 KB)');
  assert(buf[25] === 6, 'pin is lossless RGBA (transparent background, original colors untouched)');
}

// ---------- Single Google loader / no forbidden marker shortcuts ----------
{
  const dir = join(webRoot, 'components', 'gastro', 'map');
  const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f));
  const libDir = join(webRoot, 'lib', 'gastro', 'map');
  const libFiles = readdirSync(libDir).filter((f) => /\.ts$/.test(f) && !f.endsWith('.assert.ts'));
  const sources = [
    ...files.map((f) => readFileSync(join(dir, f), 'utf8')),
    ...libFiles.map((f) => readFileSync(join(libDir, f), 'utf8')),
  ].join('\n');

  assert(!/maps\.googleapis\.com\/maps\/api\/js/.test(sources), 'the map never loads its own Google script');
  assert(/useGoogleMaps/.test(read('components/gastro/map/GastroMapStage.tsx')), 'the map reuses the shared Google loader');
  assert(!/geocode|Geocoder|places\.|PlacesService/i.test(sources), 'the map never geocodes nor calls Places');
  assert(!/navigator\.geolocation/.test(sources), 'no automatic geolocation');
  assert(!/optimized:\s*true/.test(sources), 'markers are not rasterized into a canvas (keeps the PNG sharp)');
  const canvas = read('components/gastro/map/GastroMapCanvas.tsx');
  assert(/buildGastroMapPinIcon/.test(canvas), 'markers use the official pin builder');
  assert(!/icon:\s*undefined|SymbolPath|google\.maps\.Symbol/.test(canvas), 'no default marker nor vector symbol');
  assert(!/[\u{1F300}-\u{1FAFF}]/u.test(sources), 'no emoji used as a marker');
}

// ---------- Mobile layout ----------
{
  // Layout classes live in the pure mode module (S5) next to the view that applies them.
  const view = read('components/gastro/map/GastroMapView.tsx') + '\n' + read('lib/gastro/map/gastroMapMode.ts');
  assert(/min-w-0/.test(view), 'map column can shrink (no horizontal overflow)');
  assert(/public-navbar-height/.test(view), 'map height is computed from the navbar height (no overlap)');
  assert(/min-h-\[300px\]/.test(view), 'map keeps a usable minimum height on short phones');
  assert(/lg:grid-cols-\[/.test(view), 'two-column layout only from lg');
  const card = read('components/gastro/map/GastroMapCard.tsx');
  assert(/max-h-full overflow-y-auto/.test(card), 'card never exceeds the map and scrolls if needed');
  assert(/h-11 w-11/.test(card), 'close button has a 44px touch target');
  assert(/min-h-\[44px\]/.test(card), '"Ver local" has a 44px touch target');
  assert(/Escape/.test(read('components/gastro/map/useGastroMapMode.ts')), 'Esc closes the card (single handler with priority, S5)');
  assert(!/'Escape'/.test(card), 'the card no longer listens to Escape on its own (no double handling)');
  assert(!/'Escape'/.test(read('components/gastro/map/GastroMapGroupChooser.tsx')), 'the chooser no longer listens to Escape on its own');
  const filters = read('components/gastro/map/GastroMapFilters.tsx');
  assert(/md:hidden/.test(filters) && /md:block|md:flex/.test(filters), 'filters collapse on mobile and show inline from md');
  assert(/aria-live/.test(filters), 'result count is announced');
  const list = read('components/gastro/map/GastroMapList.tsx');
  assert(/aria-label|<ul/.test(list), 'accessible list of locals exists as a fallback');
}

// ---------- Cover (S1): canonical bannerUrl, shared image component, load-failure fallback ----------
{
  const apiService = readFileSync(
    resolve(webRoot, '../api/src/public/public-gastro-map.service.ts'),
    'utf8',
  );
  assert(/resolveGastroMapCoverUrl\(r\.bannerUrl\)/.test(apiService), 'map cover comes from the canonical bannerUrl');
  assert(!/logoUrl|galleryUrls/.test(apiService), 'map feed never falls back to logo or gallery');
  const card = read('components/gastro/map/GastroMapCard.tsx');
  assert(/onError=/.test(card) && /GASTRO_MAP_PIN_SRC/.test(card), 'cover that fails to load falls back to the placeholder');
  assert(/GastroMapCardImage/.test(read('components/gastro/map/GastroMapList.tsx')), 'list and card share the same image component');
}

// ---------- S4: the note lives in the grid flow (no overlay) ----------
{
  // Layout classes live in the pure mode module (S5) next to the view that applies them.
  const view = read('components/gastro/map/GastroMapView.tsx') + '\n' + read('lib/gastro/map/gastroMapMode.ts');
  const notice = read('components/gastro/map/GastroMapNotice.tsx');
  assert(/<GastroMapNotice/.test(view) && /lg:grid-rows-\[auto_auto_minmax\(0,1fr\)\]/.test(view), 'the note is a grid item with its own row');
  assert(!/absolute|fixed|sticky/.test(notice), 'the note is never positioned over other controls');
  assert(/lg:max-h-\[calc/.test(view) && /lg:overflow-y-auto/.test(view), 'tall filter sets scroll inside their own box');
  assert(!/withoutCoordinates\s*>\s*0/.test(view), 'the visibility rule lives in the pure helper, not in the page');
}

// ---------- Route wiring ----------
{
  const routeDir = join(webRoot, 'app', '(public)', 'gastronomicos', 'mapa');
  assert(existsSync(join(routeDir, 'page.tsx')) && statSync(join(routeDir, 'layout.tsx')).isFile(), 'public route /gastronomicos/mapa exists');
  assert(/comingSoon|isCategoryComingSoon|canAccessPublicCategory/i.test(read('app/(public)/gastronomicos/mapa/page.tsx')), 'map honours the category availability gate');
  assert(/GastroMapEntryLink/.test(read('components/categories/CategoryLandingPage.tsx')), 'category landing links to the map');
}

console.log('OK: gastro map layout guards');
