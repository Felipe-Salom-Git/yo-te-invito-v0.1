# Mapa gastronómico (mejoras UX) — Slice 1 — Portadas de locales

**Estado:** implementado (commit `485cb42`) · causa raíz en datos reales **NO VERIFICADA** · sin push, deploy ni migraciones
**Rama:** `feat/v1-s03-api-foundation` · **Base:** `8320e8a` · **Fecha:** 2026-11-30

## Objetivo
La portada canónica del local (`GastroProfile.bannerUrl`) debe verse en el listado y en la tarjeta del mapa, con placeholder cuando no exista o no cargue.

## Cambios (5 archivos)
| Archivo | Cambio |
|---|---|
| `packages/shared/src/schemas/gastro-map.ts` | Nuevo `resolveGastroMapCoverUrl(bannerUrl)`: solo `bannerUrl`, solo `http(s)` absoluto. Contrato `imageUrl: string \| null` sin cambios. |
| `apps/api/src/public/public-gastro-map.service.ts` | `imageUrl = resolveGastroMapCoverUrl(bannerUrl)`; se elimina el fallback al logo y `logoUrl` del `select`. |
| `apps/web/components/gastro/map/GastroMapCard.tsx` | `GastroMapCardImage` (compartido por listado y tarjeta): `onError` → placeholder con el pin de marca; recuerda la URL fallida, de modo que una URL nueva se reintenta. |
| `apps/web/lib/gastro/map/gastroMapGeometry.assert.ts` | Casos de `resolveGastroMapCoverUrl` (https, null, relativa). |
| `apps/web/lib/gastro/map/gastroMapLayout.assert.ts` | Guardas estáticas: cover desde `bannerUrl`, sin `logoUrl`/`galleryUrls` en el feed, `onError` + placeholder, imagen compartida. |

## Validaciones
| Comando | Resultado |
|---|---|
| `pnpm --filter shared run build` | PASS |
| `pnpm --filter api exec tsc --noEmit` | PASS |
| `pnpm --filter api run test:web-gastro-map-geometry` | PASS |
| `pnpm --filter api run test:web-gastro-map-layout` | PASS |
| `pnpm --filter api run test:web-gastro-map-filters-card` | PASS |
| `pnpm --filter web exec tsc --noEmit` | Solo el error PREEXISTENTE de `vitest` |
| `pnpm --filter api run test:v34-gastro-map-db` | PASS (2026-11-30, PostgreSQL local `localhost:5433/yo_te_invito`, migraciones al día; tenants descartables) |
| Diagnóstico de `bannerUrl` en la base local (solo conteos) | 2 perfiles ACTIVE, ambos con `bannerUrl` nula → no hay portadas reales; **no representativo**, el diagnóstico de datos reales sigue pendiente de staging |
| QA visual con navegador / tiles reales | **PENDIENTE** |

## Causa raíz — qué está y qué no está comprobado
- **Comprobado en código:** el feed descartaba `bannerUrl` que no fuera `http(s)` absoluto (`data:` o rutas relativas → `null`), caía al logo cuando no había banner (mezclaba logo con portada) y la imagen rota quedaba en blanco sin fallback.
- **NO verificado:** cuál de esas situaciones afecta a los datos reales del cliente. El diagnóstico de solo lectura (contar `banner_url` por prefijo: `https` / `data:` / relativa / nula) no pudo ejecutarse: Docker apagado, sin Postgres en :5433. No se accedió a producción.
- **No se declara resuelto** el problema de portadas reales. Si el diagnóstico confirma `data:` o rutas relativas, la migración de esas imágenes a GCS es una propuesta separada (fuera de esta etapa).

## Decisiones
- Sin fallback al logo (decisión aprobada). `data:` sigue sin viajar por el endpoint (decisión aprobada).
- Sin migraciones ni cambios de contrato.

## Pendientes
- Diagnóstico de datos en base local/staging y evidencia visual (portada válida, sin portada, URL rota) en 3 anchos.
- Ejecutar `test:v34-gastro-map-db` con PostgreSQL disponible.

## Hallazgo operativo
`.workbench/` no está ignorado por Git (`?? .workbench/`). Se excluye de los commits con staging por rutas explícitas; conviene ignorarlo.
