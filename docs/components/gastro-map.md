# Gastro map (`/gastronomicos/mapa`)

Public interactive map of every published gastronomic local, drawn with the official Yo Te Invito pin.
Mapa público e interactivo de los locales gastronómicos publicados, con el pin oficial de Yo Te Invito.

- Page: `apps/web/app/(public)/gastronomicos/mapa/page.tsx` (+ `layout.tsx` metadata)
- Entry point: `GastroMapEntryLink` on the Gastro category landing (`CategoryLandingPage`)
- Components: `apps/web/components/gastro/map/*` · pure logic: `apps/web/lib/gastro/map/*`
- Contract: `GET /public/gastro-locations/map` (`PublicGastroMapService`, schema `packages/shared/src/schemas/gastro-map.ts`)
- Audit / decisions: [`V3_4_E2_GASTRO_MAP_DISCOVERY.md`](../audits/V3_4_E2_GASTRO_MAP_DISCOVERY.md) · closing: [`V3_4_E2_GASTRO_MAP_CLOSING.md`](../audits/V3_4_E2_GASTRO_MAP_CLOSING.md)

## What a pin is

One `GastroProfile` = one pin. Two locals of the same owner are two pins. A local is on the map only when it
is publicly visible: `status = ACTIVE`, linked to a public Event (`publicEventId`), same `tenantId`, and with
valid coordinates (finite, in range, not `(0,0)`). Locals without coordinates are **not** geocoded or invented:
they are only counted (`withoutCoordinates`) and shown in a short note.

## Data flow

```
GET /public/gastro-locations/map?tenantId&limit
  → 4 constant queries (2 counts, 1 profile findMany with subcategories/tags, 1 discounts findMany with `in`)
  → ApiRepository.listMapPoints → useGastroMapPoints (TanStack Query, staleTime 60 s, public freshness policy)
  → filterGastroMapPoints (client)  → GastroMapStage / GastroMapList / GastroMapCard
```

- No private data travels: no owner, e-mail, agreement, commission or settlement fields; `data:` images are
  dropped (`toGastroMapImageUrl`, http(s) only).
- Discounts: `activeCount` + one highlighted benefit, using the single visibility rule
  `publicGastroDiscountsVisibleWhere` (shared with the ficha's discount list).
- Rating: only when `ratingAvg > 0` and `ratingCount > 0`; shown with the existing `RatingBadge`.
- `limit` defaults to 500 (max 1000); `truncated` tells the UI when the server cut the list.
- Filters never hit the API (one cached payload).
- Freshness (V3.4-E3, `lib/query/publicFreshness.ts`): the payload is refetched on the next visit after 60 s,
  when the visitor comes back to the tab (only if stale) and after any local edit/approval (mutations mark
  public queries stale). A local published, edited or archived shows up without clearing any cache; a refetch
  that removes the selected local just closes its card (selection is resolved against visible ids).

## Google Maps

- Reuses the shared loader `useGoogleMaps` / `getGoogleMapsApiKey` (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`). There is
  no second loader; a guard test (`test:web-gastro-map-layout`) fails if one appears.
- The SDK loads only when `GastroMapStage` mounts (route `/gastronomicos/mapa`), so it is not in any other bundle.
- Markers are classic `google.maps.Marker` with `icon { url, scaledSize, anchor }`, `optimized: false`.
  Classic `Marker` is deprecated by Google (no retirement date announced yet) → see pendientes in the closing doc.
- Google unavailable (no key or load error): the stage shows an accessible `role="alert"` message and the page
  keeps working through the list of locals (`resolveGastroMapUnavailableReason`).

## Pin asset

`apps/web/public/maps/yti-gastro-pin.png` — 120×163 px, lossless RGBA (transparent), 29,499 bytes
(source art: 1024×1024, 591,366 bytes).

Optimization process (no colors, face or border touched; no redraw):

1. Crop the source to the pin silhouette: `extract { left: 194, top: 90, width: 623, height: 844 }`
   (silhouette bbox on the source: x 196–814, y 92–931).
2. `resize { width: 120 }` (≈ 3× the 40 px default display size → sharp on retina).
3. `png { compressionLevel: 9, palette: false }` (a 256-color palette variant is 9.5 KB but alters colors; not used).

Anchor: the tip of the artwork sits at 48.56 % of the width (source tip row x = 490–503 inside the 623 px crop
starting at x = 194) and on the bottom edge → `GASTRO_MAP_PIN_ANCHOR_RATIO = { x: 0.4856, y: 1 }`. Displayed at
40×54 (anchor 19,54) and 52×71 when selected. If the asset changes, update the constants in `gastroMapPin.ts`;
`gastroMapLayout.assert.ts` checks the PNG dimensions against them.

## Clustering and close locals

No dependency was added: `gastroMapCluster.ts` implements Web-Mercator pixel-grid clustering (56 px cells).

- Every local belongs to exactly one group; a group of 1 is a pin, 2+ is a green count bubble (not a pin).
- The selected local is never swallowed by a cluster.
- Click on a cluster: zoom in if members can be separated; otherwise (same spot / zoom ≥ 18) open the group
  chooser (`GastroMapGroupChooser`) so each local is still reachable.
- Deterministic and order independent.

## Interaction

- One selection at a time: a pin → one card (`GastroMapCard`); a same-spot group → chooser. Selecting another pin
  replaces the card. Close restores the default pin; Esc closes; focus moves into the card.
- Card: image (placeholder if none), name, `street · city`, subcategories (capped), up to 2 tags (from `sm`),
  existing rating, active-discount chip (no `0%`), «Ver local» → `/gastronomicos/:id` (+ `?tenantId` only when the
  tenant is not `tenant-demo`).
- Filters (client, `gastroMapFilters.ts`): name search, city, subcategories, tags. OR inside a group, AND across
  groups, accent/case insensitive. «Restablecer filtros»; empty state with reset; the selection is dropped when a
  filter hides the selected local.
- No automatic geolocation. «Cerca de mí» is not implemented.
- Category gate: Gastro is "coming soon" for some roles; the page applies the same gate as the category.

## Mobile (320 / 375 / 390 / 430 px)

- Map height `calc(100dvh - var(--public-navbar-height) - 14rem)`, min 300 px (the navbar is sticky and in flow).
- Filters collapse behind a «Filtros» button under `md`; every control ≥ 44 px.
- The card is compact on phones (56 px image, one-line location, tags hidden) and the map recenters so the selected
  pin stays visible above the card (`centerAbovePoint`, only when the map is < 640 px wide).
- Measured with a stubbed SDK: no horizontal scroll at any of the four widths, card inside the map, no overlap with
  the navbar. At 320×568 the card uses ~68 % of the 300 px map (it can be closed).

## Tests

```
pnpm --filter api run test:v34-gastro-map-db            # DB: visibility, 1 pin/local, cross-tenant, privacy, 4 queries
pnpm --filter api run test:web-gastro-map-geometry      # pin anchor, clustering, selection, Google unavailable, contract helpers
pnpm --filter api run test:web-gastro-map-filters-card  # filters, options, card model, public link
pnpm --filter api run test:web-gastro-map-layout        # PNG asset, single loader, mobile classes, route wiring
```

## Edge cases

- No local with valid coordinates → empty panel (no map drawn); if some published locals lack coordinates, a note
  below the map says how many.
- One local → a single pin, the map fits it with a sensible zoom.
- Identical coordinates → chooser instead of overlapped pins.
- Image missing/`data:` → placeholder.
