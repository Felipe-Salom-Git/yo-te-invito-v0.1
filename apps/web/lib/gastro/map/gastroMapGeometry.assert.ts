/**
 * V3.4-E2 — Pin, clustering, selection and Google-unavailable logic of the gastro map.
 * Pin, agrupación, selección y estado "Google no disponible" del mapa gastronómico.
 * Run: pnpm --filter api run test:web-gastro-map-geometry
 */
import {
  isValidGastroMapCoordinate,
  resolveGastroMapCoverUrl,
  toGastroMapImageUrl,
} from '../../../../../packages/shared/src/schemas/gastro-map';
import { resolveGastroMapUnavailableReason } from './gastroMapAvailability';
import {
  GASTRO_MAP_CLUSTER_MAX_ZOOM,
  boundsOfGastroMapPoints,
  centerAbovePoint,
  clusterGastroMapPoints,
  projectToWorldPixel,
  resolveGastroMapClusterAction,
  unprojectFromWorldPixel,
} from './gastroMapCluster';
import {
  GASTRO_MAP_PIN_ANCHOR_RATIO,
  GASTRO_MAP_PIN_INTRINSIC,
  GASTRO_MAP_PIN_SRC,
  buildGastroMapClusterIcon,
  buildGastroMapPinIcon,
} from './gastroMapPin';
import {
  EMPTY_GASTRO_MAP_SELECTION,
  resolveGastroMapSelection,
  selectGastroMapGroup,
  selectGastroMapPoint,
} from './gastroMapSelection';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

// ---------- Pin asset / anchor ----------
const pin = buildGastroMapPinIcon('default');
assert(pin.url === GASTRO_MAP_PIN_SRC && pin.url === '/maps/yti-gastro-pin.png', 'marker icon is the official PNG');
assert(!pin.url.startsWith('data:') && !pin.url.includes('google'), 'marker icon is not generated nor a Google default');
assert(pin.anchorY === pin.height, 'anchor Y is the bottom edge (tip of the pin)');
assert(
  Math.abs(pin.anchorX / pin.width - GASTRO_MAP_PIN_ANCHOR_RATIO.x) < 0.02,
  'anchor X is the measured tip of the artwork',
);
assert(
  Math.abs(pin.width / pin.height - GASTRO_MAP_PIN_INTRINSIC.width / GASTRO_MAP_PIN_INTRINSIC.height) < 0.02,
  'default pin keeps the asset aspect ratio (no distortion)',
);
const selectedPin = buildGastroMapPinIcon('selected');
assert(selectedPin.width > pin.width && selectedPin.url === pin.url, 'selected state is larger and uses the same asset');
assert(selectedPin.anchorY === selectedPin.height, 'selected pin keeps the tip anchor');
const bubble = buildGastroMapClusterIcon(7);
assert(bubble.url.startsWith('data:image/svg+xml') && decodeURIComponent(bubble.url).includes('>7<'), 'cluster bubble shows the count');
assert(decodeURIComponent(buildGastroMapClusterIcon(250).url).includes('99+'), 'cluster count is capped at 99+');
assert(bubble.url !== pin.url, 'cluster bubble is visually distinct from a single-local pin');

// ---------- Projection ----------
{
  const { x, y } = projectToWorldPixel(-41.1335, -71.3103, 13);
  const back = unprojectFromWorldPixel(x, y, 13);
  assert(Math.abs(back.lat + 41.1335) < 1e-6 && Math.abs(back.lng + 71.3103) < 1e-6, 'projection round-trips');
  const above = centerAbovePoint({ lat: -41.1335, lng: -71.3103 }, 15, 100);
  assert(above.lat < -41.1335, 'map center moves south so the pin shows ABOVE the card');
  assert(Math.abs(above.lng + 71.3103) < 1e-9, 'recentering does not shift longitude');
}

// ---------- Clustering ----------
type P = { id: string; lat: number; lng: number };
const bariloche: P[] = [
  { id: 'a', lat: -41.1335, lng: -71.3103 },
  { id: 'b', lat: -41.1336, lng: -71.3104 },
  { id: 'c', lat: -41.1337, lng: -71.3102 },
  { id: 'far', lat: -34.6037, lng: -58.3816 },
];
{
  const wide = clusterGastroMapPoints(bariloche, { zoom: 5 });
  const total = wide.reduce((n, g) => n + g.points.length, 0);
  assert(total === bariloche.length, 'every local is in exactly one group (none dropped or duplicated)');
  assert(wide.some((g) => g.points.length === 3), 'close locals collapse into a cluster at low zoom');
  const tight = clusterGastroMapPoints(bariloche, { zoom: 20 });
  assert(tight.length === 4 && tight.every((g) => g.points.length === 1), 'at high zoom every local has its own pin');
  assert(
    clusterGastroMapPoints(bariloche, { zoom: 20 }).every((g) => g.points.length === 1 && g.lat === g.points[0]!.lat),
    'single pins keep their exact coordinates',
  );
  const pinned = clusterGastroMapPoints(bariloche, { zoom: 5, pinnedId: 'b' });
  assert(
    pinned.some((g) => g.points.length === 1 && g.points[0]!.id === 'b'),
    'the selected local is never swallowed by a cluster',
  );
  assert(
    JSON.stringify(clusterGastroMapPoints(bariloche, { zoom: 5 })) ===
      JSON.stringify(clusterGastroMapPoints([...bariloche].reverse(), { zoom: 5 })),
    'clustering is deterministic regardless of input order',
  );
}
{
  const sameSpot: P[] = [
    { id: 's1', lat: -41.1, lng: -71.3 },
    { id: 's2', lat: -41.1, lng: -71.3 },
  ];
  const groups = clusterGastroMapPoints(sameSpot, { zoom: GASTRO_MAP_CLUSTER_MAX_ZOOM + 2 });
  assert(groups.length === 1 && groups[0]!.points.length === 2, 'two locals on the same spot group even at max zoom');
  assert(resolveGastroMapClusterAction(sameSpot, 10) === 'list', 'same-spot cluster opens a chooser instead of zooming forever');
  assert(resolveGastroMapClusterAction(bariloche.slice(0, 3), 8) === 'zoom', 'separable cluster zooms in');
  assert(resolveGastroMapClusterAction(bariloche.slice(0, 3), GASTRO_MAP_CLUSTER_MAX_ZOOM) === 'list', 'max zoom falls back to the chooser');
  assert(boundsOfGastroMapPoints([]) === null, 'no points → no bounds (map keeps its default view)');
  assert(clusterGastroMapPoints([], { zoom: 5 }).length === 0, 'no points → no markers');
}

// ---------- Selection ----------
{
  assert(selectGastroMapPoint('x').selectedId === 'x', 'selecting a pin selects that local');
  assert(selectGastroMapGroup(['a', 'a']).selectedId === 'a', 'a group of one is a plain selection');
  assert(selectGastroMapGroup([]) === EMPTY_GASTRO_MAP_SELECTION, 'empty group clears the selection');
  const g = selectGastroMapGroup(['a', 'b', 'c']);
  assert(g.selectedId === null && g.groupIds?.length === 3, 'a group is a chooser, never several cards');
  assert(resolveGastroMapSelection(selectGastroMapPoint('a'), new Set(['b'])) === EMPTY_GASTRO_MAP_SELECTION, 'a filtered-out local closes its card');
  assert(resolveGastroMapSelection(g, new Set(['a', 'c'])).groupIds?.join() === 'a,c', 'group shrinks with filters');
  assert(resolveGastroMapSelection(g, new Set(['a'])).selectedId === 'a', 'group reduced to one becomes a selection');
}

// ---------- Google unavailable ----------
assert(resolveGastroMapUnavailableReason({ hasApiKey: false, loadError: null }) === 'missing-key', 'no API key → unavailable state');
assert(resolveGastroMapUnavailableReason({ hasApiKey: true, loadError: 'boom' }) === 'load-error', 'SDK load failure → unavailable state');
assert(resolveGastroMapUnavailableReason({ hasApiKey: true, loadError: null }) === null, 'healthy SDK → map renders');

// ---------- Shared contract helpers ----------
assert(isValidGastroMapCoordinate(-41.13, -71.31), 'real coordinates are valid');
assert(!isValidGastroMapCoordinate(null, null) && !isValidGastroMapCoordinate(-41, null), 'missing coordinates are invalid');
assert(!isValidGastroMapCoordinate(0, 0), '(0,0) is treated as unset');
assert(!isValidGastroMapCoordinate(91, 10) && !isValidGastroMapCoordinate(10, 181), 'out-of-range coordinates are invalid');
assert(!isValidGastroMapCoordinate(Number.NaN, 10), 'NaN is invalid');
assert(toGastroMapImageUrl('data:image/png;base64,AAAA') === null, 'data: images never travel in the payload');
assert(toGastroMapImageUrl('https://cdn.example.com/a.jpg') === 'https://cdn.example.com/a.jpg', 'https images pass');
assert(toGastroMapImageUrl('  ') === null, 'blank image → null');
assert(resolveGastroMapCoverUrl('https://cdn.example.com/cover.jpg') === 'https://cdn.example.com/cover.jpg', 'cover = bannerUrl');
assert(resolveGastroMapCoverUrl(null) === null && resolveGastroMapCoverUrl(undefined) === null, 'no banner → null (no logo fallback)');
assert(resolveGastroMapCoverUrl('/uploads/rel.jpg') === null, 'relative banner → null (placeholder)');

console.log('OK: gastro map geometry');
