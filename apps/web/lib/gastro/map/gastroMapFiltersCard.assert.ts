/**
 * V3.4-E2 — Filters and card model of the gastro map.
 * Filtros y modelo de tarjeta del mapa gastronómico.
 * Run: pnpm --filter api run test:web-gastro-map-filters-card
 */
import type { GastroMapPoint } from '../../../../../packages/shared/src/schemas/gastro-map';
import { buildGastroMapCardHref, buildGastroMapCardModel, formatGastroMapDiscountLabel } from './gastroMapCard';
import { buildGastroMapNotice, formatGastroMapUnlocatedNotice } from './gastroMapNotice';
import {
  EMPTY_GASTRO_MAP_FILTERS,
  buildGastroMapFilterOptions,
  countActiveGastroMapFilters,
  filterGastroMapPoints,
  hasActiveGastroMapFilters,
  normalizeGastroMapText,
  toggleGastroMapFilterValue,
} from './gastroMapFilters';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

function point(over: Partial<GastroMapPoint> & { id: string }): GastroMapPoint {
  return {
    name: `Local ${over.id}`,
    imageUrl: null,
    address: 'Mitre 100',
    city: 'Bariloche',
    province: 'Río Negro',
    lat: -41.13,
    lng: -71.31,
    subcategories: [],
    tags: [],
    ratingAvg: null,
    ratingCount: 0,
    discounts: { activeCount: 0, highlight: null },
    ...over,
  };
}

const parrilla = { id: 'sub-parrilla', name: 'Parrilla' };
const cafe = { id: 'sub-cafe', name: 'Café' };
const vegan = { id: 'tag-vegan', name: 'Vegano', slug: 'vegano' };
const points: GastroMapPoint[] = [
  point({ id: 'p1', name: 'La Parrilla Sur', subcategories: [parrilla], tags: [vegan] }),
  point({ id: 'p2', name: 'Café del Lago', city: 'Bariloché ', subcategories: [cafe] }),
  point({ id: 'p3', name: 'Ñandú Bistró', city: 'Córdoba', subcategories: [parrilla, cafe] }),
  point({ id: 'p4', name: 'Sin ciudad', city: null }),
];
const ids = (list: GastroMapPoint[]) => list.map((p) => p.id).join(',');

// ---------- Filters ----------
assert(normalizeGastroMapText(' Bariloché  ') === 'bariloche', 'text is accent/case/space insensitive');
assert(ids(filterGastroMapPoints(points, EMPTY_GASTRO_MAP_FILTERS)) === 'p1,p2,p3,p4', 'no filters → every local');
assert(!hasActiveGastroMapFilters(EMPTY_GASTRO_MAP_FILTERS), 'empty filters are inactive');
assert(
  ids(filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, city: 'bariloche' })) === 'p1,p2',
  'city filter ignores accents and trailing spaces',
);
assert(
  ids(filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, subcategoryIds: [parrilla.id] })) === 'p1,p3',
  'subcategory filter',
);
assert(
  ids(filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, subcategoryIds: [parrilla.id, cafe.id] })) === 'p1,p2,p3',
  'several subcategories match ANY (OR inside a group)',
);
assert(ids(filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, tagIds: [vegan.id] })) === 'p1', 'tag filter');
assert(
  ids(filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, query: 'nandu' })) === 'p3',
  'name search ignores accents (nandu → Ñandú)',
);
assert(
  ids(filterGastroMapPoints(points, { city: 'bariloche', subcategoryIds: [cafe.id], tagIds: [], query: 'lago' })) === 'p2',
  'groups combine with AND',
);
assert(
  filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, query: 'zzz' }).length === 0,
  'no match → empty list (the page shows the empty state)',
);
assert(
  countActiveGastroMapFilters({ city: 'x', subcategoryIds: ['a', 'b'], tagIds: ['c'], query: ' q ' }) === 5,
  'active filter counter',
);
assert(
  !hasActiveGastroMapFilters({ ...EMPTY_GASTRO_MAP_FILTERS, query: '   ' }),
  'whitespace-only search is not an active filter',
);
const before = JSON.stringify(points);
filterGastroMapPoints(points, { ...EMPTY_GASTRO_MAP_FILTERS, city: 'cordoba' });
assert(JSON.stringify(points) === before, 'filtering never mutates the cached payload');

const options = buildGastroMapFilterOptions(points);
assert(options.cities.map((c) => c.key).join() === 'bariloche,cordoba', 'cities are de-duplicated by normalized key (null skipped)');
assert(options.cities[0]!.count === 2, 'city option counts locals');
assert(options.subcategories.find((s) => s.id === parrilla.id)?.count === 2, 'subcategory option counts locals');
assert(options.tags.length === 1 && options.tags[0]!.id === vegan.id, 'tag options come from the payload');
assert(toggleGastroMapFilterValue(['a'], 'b').join() === 'a,b', 'toggle adds');
assert(toggleGastroMapFilterValue(['a', 'b'], 'a').join() === 'b', 'toggle removes (reset one chip)');

// ---------- Card ----------
{
  const full = point({
    id: 'prof-1',
    name: 'Casa Llao',
    imageUrl: 'https://cdn.example.com/x.jpg',
    subcategories: [parrilla, cafe],
    tags: [vegan, { id: 't2', name: 'Pet', slug: 'pet' }, { id: 't3', name: 'Vista', slug: 'vista' }],
    ratingAvg: 8.4,
    ratingCount: 12,
    discounts: { activeCount: 1, highlight: { title: '20% off', type: 'PERCENT', value: 20 } },
  });
  const model = buildGastroMapCardModel(full);
  assert(model.id === 'prof-1' && model.name === 'Casa Llao', 'card is built from the selected local');
  assert(model.href === '/gastronomicos/prof-1', 'card links to the canonical public ficha of THAT local');
  assert(buildGastroMapCardHref('prof-1', 'tenant-demo') === '/gastronomicos/prof-1', 'default tenant adds no query');
  assert(buildGastroMapCardHref('prof-1', 'acme') === '/gastronomicos/prof-1?tenantId=acme', 'other tenants keep their scope');
  assert(model.locationLine === 'Mitre 100 · Bariloche', 'location line = street · city');
  assert(model.tags.length === 2, 'tags are capped on the card');
  assert(model.rating?.avg === 8.4 && model.rating.count === 12, 'existing rating is shown');
  assert(model.discount?.count === 1 && formatGastroMapDiscountLabel(model.discount) === 'Descuento 20%', 'discount label uses the real benefit');
  assert(formatGastroMapDiscountLabel({ count: 3, benefit: '20%', title: null }) === '3 descuentos', 'several discounts are counted');

  const bare = buildGastroMapCardModel(point({ id: 'prof-2', ratingAvg: 0, ratingCount: 0 }));
  assert(bare.rating === null, 'no rating is invented when there are no votes');
  assert(bare.discount === null, 'no discount chip without an active benefit');
  assert(bare.imageUrl === null, 'no image stays null (the card renders its placeholder)');
  const zero = buildGastroMapCardModel(
    point({ id: 'prof-3', discounts: { activeCount: 1, highlight: { title: null, type: 'PERCENT', value: 0 } } }),
  );
  assert(!JSON.stringify(zero.discount).includes('0%'), 'a 0% benefit is never advertised');
}

// ---------- S4: note about locals without a location ----------
{
  assert(formatGastroMapUnlocatedNotice(0) === null, 'zero unlocated locals → no note');
  assert(formatGastroMapUnlocatedNotice(-3) === null && formatGastroMapUnlocatedNotice(Number.NaN) === null, 'negative / NaN counts → no note');
  assert(formatGastroMapUnlocatedNotice(1) === '1 local todavía no tiene ubicación en el mapa.', 'singular copy');
  assert(formatGastroMapUnlocatedNotice(2) === '2 locales todavía no tienen ubicación en el mapa.', 'plural copy');
  assert(formatGastroMapUnlocatedNotice(37)?.startsWith('37 locales') === true, 'the real count is shown as is');
  assert(buildGastroMapNotice({ withoutCoordinates: 0, truncated: false }) === null, 'nothing to say → note not rendered');
  assert(buildGastroMapNotice({ withoutCoordinates: 1, truncated: false })?.length === 1, 'one sentence for one unlocated local');
  assert(
    buildGastroMapNotice({ withoutCoordinates: 0, truncated: true })?.[0] === 'Se muestran los primeros resultados.',
    'truncated feed is still announced without the unlocated sentence',
  );
  assert(buildGastroMapNotice({ withoutCoordinates: 2, truncated: true })?.length === 2, 'both sentences when both apply');
}

console.log('OK: gastro map filters and card');
