# Mapa gastronómico (mejoras UX) — Slice 2 — Marcador personalizado

**Estado:** implementado · QA visual sobre Google Maps real **PENDIENTE** · sin push, deploy ni migraciones
**Rama:** `feat/v1-s03-api-foundation` · **Fecha:** 2026-11-30

## Objetivo
Reemplazar el pin individual por el diseño entregado por el cliente (cara que ríe), con transparencia real, anclaje en la punta, tamaños 40/52 px sin cambios, sin tocar clustering ni migrar a `AdvancedMarkerElement`.

## Comparación con el recurso existente
- Recurso anterior: pin verde con sonrisa serena y ojos abiertos (120×163, 29.499 B).
- Imagen del cliente (`.workbench/assets/`, no versionada): pin verde con cara que ríe (ojos entrecerrados, boca abierta). **Arte distinto → se reemplaza.**
- La imagen del cliente es un **JPEG 1278×1230 sin canal alfa con el cuadriculado horneado** (grises 226/255): no tiene transparencia.

## Cambios
| Archivo | Cambio |
|---|---|
| `apps/web/public/maps/yti-gastro-pin.png` | Nuevo recurso: 120×172 px, RGBA sin pérdida, 28.149 B. |
| `apps/web/lib/gastro/map/gastroMapPin.ts` | `GASTRO_MAP_PIN_INTRINSIC` 120×172; `GASTRO_MAP_PIN_ANCHOR_RATIO` = `{ x: 0.4958, y: 0.9942 }`. Anchos 40/52 px sin cambios (alto 57/75 px). |
| `docs/components/gastro-map.md` | Sección «Pin asset» con el proceso y las medidas nuevas. |

## Proceso (sin redibujar colores, cara ni borde)
Flood fill del cuadriculado desde el borde; se conserva solo la silueta conectada al centro (descarta restos del JPEG en los bordes de la imagen); el antialias del contorno marrón se «desmezcla» (alfa parcial + color de contorno rgb 73,51,34) para evitar halo claro; recorte al bbox + 2 px; `resize` 120 px `lanczos3`; PNG nivel 9 sin paleta. Script fuera del repo (scratchpad de la sesión).

## Validaciones
| Comprobación | Resultado |
|---|---|
| Transparencia real (lectura de píxeles con `sharp` ya presente en el store de pnpm) | PASS: esquinas alfa 0, centro alfa 255, 32,7 % de píxeles transparentes |
| Vista previa sobre fondo `#222` y `#eee` | PASS visual: sin halo ni cuadriculado |
| `test:web-gastro-map-geometry` (ancla X/Y, proporción, seleccionado) | PASS |
| `test:web-gastro-map-layout` (PNG real, dimensiones = constantes, <40 KB, RGBA) | PASS |
| `test:web-gastro-map-filters-card` | PASS |
| `pnpm --filter web exec tsc --noEmit` | Solo el error PREEXISTENTE de `vitest` |
| Pin sobre Google Maps real (ancla visual, retina, 40 vs 52 px) | **PENDIENTE** (sin API key) |

## Decisiones y límites
- PNG se conserva (regla del proyecto); clustering y `google.maps.Marker` intactos.
- El estado seleccionado sigue siendo el mismo PNG a 52 px (con mayor z-index); no se agregó contorno ni sombra.
- La punta es redondeada: el ancla usa el centroide de las últimas filas de la silueta.
- Sin dependencias nuevas (se usó `sharp` ya instalado como dependencia transitiva, solo para producir el asset).

## Pendientes
- Smoke manual con API key real: verificar que la punta cae sobre la dirección y la nitidez en retina.
