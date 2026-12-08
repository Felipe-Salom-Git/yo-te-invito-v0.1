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

`apps/web/public/maps/yti-gastro-pin.png` — 120×172 px, lossless RGBA with real transparency, 28,149 bytes.
Source art (client, "laughing face" pin, delivered 2026-11-28 as a **JPEG 1278×1230 with a baked-in
checkerboard**, no alpha). It replaced the previous calm-smile pin (120×163, 29,499 bytes) in V3.5-UX S2.

Optimization process (no colors, face or border redrawn; script kept outside the repo, reference JPEG in the
untracked `.workbench/`):

1. Flood fill of the checkerboard (near-white/grey, low saturation) from the image border; only the silhouette
   connected to the pin centre is kept (stray JPEG specks at the image edge are discarded).
2. Edge antialiasing is "unmixed" against the brown outline colour (rgb 73,51,34): edge pixels get partial alpha
   and the outline colour, so there is no light fringe on any background (checked on #222 and #eee).
3. Crop to the silhouette bbox + 2 source px (source x 266–991, y 93–1133).
4. `resize { width: 120, kernel: lanczos3 }` (≈ 3× the 40 px default display size) and
   `png { compressionLevel: 9, palette: false }`.

Verified: corners alpha 0, centre alpha 255, 32.7 % transparent pixels.

Anchor: the tip of the artwork sits at 49.58 % of the width (centroid of the lowest silhouette rows) and on the
bottom edge (99.42 %) → `GASTRO_MAP_PIN_ANCHOR_RATIO = { x: 0.4958, y: 0.9942 }`. Displayed at 40×57 (anchor 20,57)
and 52×75 when selected (sizes unchanged: 40 / 52 px wide). If the asset changes, update the constants in
`gastroMapPin.ts`; `gastroMapLayout.assert.ts` checks the PNG dimensions against them.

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
- **Select from the list (V3.5-UX S3)**: `GastroMapView.handleSelectFromList` selects the local and emits a
  `focusRequest { id, nonce }` (`lib/gastro/map/gastroMapFocus.ts`, hook `useGastroMapFocus`). The canvas centers the
  local (above the card on maps < 640 px), zooms in only when the current zoom is < 14 (never zooms out), uses
  `setCenter` instead of an animated pan under `prefers-reduced-motion`, and re-centers when the same local is picked
  again. The page scrolls to the map section only when the list is NOT beside the map (below `lg`, or in **expanded** mode at any width: `isGastroMapListBesideMap(width, mode)`; never in fullscreen) and only when < 60 % of the map is visible
  (offset = `html { scroll-padding-top }` (navbar) + the section's `scroll-mt-2`; `behavior: auto` under reduced motion). On desktop in normal mode the list is beside
  the map, so the page never scrolls. A pin click, filters and any other map interaction never scroll the page. The
  selected local is its own marker (`pinnedId`), so clustering cannot hide it. The request is stored in state, so if
  Google is still loading it is applied when the canvas mounts. «Ver local» stays an independent link. The list only
  contains locals with coordinates (the API never sends the others).
- Card: image (placeholder if none), name, `street · city`, subcategories (capped), up to 2 tags (from `sm`),
  existing rating, active-discount chip (no `0%`), «Ver local» → `/gastronomicos/:id` (+ `?tenantId` only when the
  tenant is not `tenant-demo`).
- Filters (client, `gastroMapFilters.ts`): name search, city, subcategories, tags. OR inside a group, AND across
  groups, accent/case insensitive. «Restablecer filtros»; empty state with reset; the selection is dropped when a
  filter hides the selected local.
- No automatic geolocation. «Cerca de mí» is not implemented.
- Category gate: Gastro is "coming soon" for some roles; the page applies the same gate as the category.

## Display modes (V3.5-UX S5)

Pure state in `lib/gastro/map/gastroMapMode.ts`, behaviour in `useGastroMapMode`, buttons in `GastroMapModeControls`.
One map section element and ONE map instance in every mode (the mode only swaps classes, never a React key).

- **Normal**: the layout described above.
- **Expanded**: content width, ~80 dvh high (min 360 px); filters on top, then the map, the unlocated-locals note and
  the list below. On tablet/phone the map is simply taller (it already spans the width).
- **Fullscreen**: the Fullscreen API on the map section (card, chooser and controls are inside it). If the API is
  missing or refused (iPhone Safari, webviews) the section becomes `fixed inset-0 z-[1000]` with the page scroll
  locked, `role="dialog" aria-modal` and a Tab trap. Leaving restores scroll position and focus; going back returns to
  the mode it came from (normal or expanded). `gestureHandling` is `greedy` in fullscreen, `auto` otherwise.
- Center and zoom survive any resize (`ResizeObserver` → `setCenter`); filters, selection and card are plain state.
- **Escape** (single handler, `useGastroMapEscape`): 1) card / chooser, 2) mobile filters panel, 3) leave the enlarged
  mode. In native fullscreen the browser exits fullscreen itself first.
- Controls stay available in an enlarged mode even if the data fails to load (no trap).

## Mobile (320 / 375 / 390 / 430 px)

- Map height `calc(100dvh - var(--public-navbar-height) - 14rem)`, min 300 px (the navbar is sticky and in flow).
- From `lg` the left column is a 3-row grid (`auto auto minmax(0,1fr)`: filters, note, list); a tall filter set scrolls
  inside a box capped at 45 % of the grid height, so it never squeezes the list to 0 or spills over the note.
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
pnpm --filter api run test:web-gastro-map-focus         # list→map focus request, zoom rule, scroll decision, wiring guards
pnpm --filter api run test:web-gastro-map-mode          # normal/expanded/fullscreen state, Escape priority, per-mode classes, wiring guards
```

## Edge cases

- No local with valid coordinates → empty panel (no map drawn); if some published locals lack coordinates, a note
  (`GastroMapNotice`, a grid item between the filters and the list — never an overlay) says how many: singular /
  plural copy and hidden at 0 (`gastroMapNotice.ts`); the count is the API `withoutCoordinates`, untouched.
- One local → a single pin, the map fits it with a sensible zoom.
- Identical coordinates → chooser instead of overlapped pins.
- Image missing/`data:` → placeholder.
