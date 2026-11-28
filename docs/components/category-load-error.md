# Category Load Error

## Purpose

Shown by the category landings when public content failed to load, so a failure is never presented as «No hay contenido disponible en esta categoría por ahora» (V3.4 Hotfix E3.1).

## Files

| File | Role |
|------|------|
| `components/categories/CategoryLoadError.tsx` | `role="alert"` message + «Reintentar» button (min 44 px, same on mobile and desktop) |
| `lib/categories/categoryLandingStatus.ts` | `resolveCategoryLandingStatus` → `ready` / `loading` / `error` / `empty`; copy constants |
| `lib/query/useCategoryCarousels.ts` | Exposes `isEmpty`, `isError`, `retryFailedContent` |
| `components/categories/CategoryLandingPage.tsx`, `components/events/discovery/EventDiscoveryContent.tsx` | Render error before empty |

## Inputs

- `onRetry: () => void` — the landings pass `retryFailedContent`.

## Status order

1. Any visible section → `ready` (partial failures keep what loaded).
2. Still loading → `loading`.
3. A rail query failed → `error`.
4. Other content (discounts loading or present) → `ready`.
5. Otherwise → `empty`.

## Rules

- `retryFailedContent` refetches only the failed rail queries, plus discounts if they failed. Never invalidate the whole cache.
- The ≥5 threshold (`MIN_SUBCATEGORY_RAIL_ITEMS`) gates only the extra per-subcategory rails, not the subcategory the visitor picked.

## Tests

`pnpm --filter api run test:web-e31-gastro-public-rails`.
