# Mapa gastronómico (mejoras UX) — Slice 5 — Modos de visualización

**Estado:** implementado y verificado en Chromium con SDK de Google simulado · mapa real de Google **PENDIENTE** · sin push, deploy ni migraciones
**Rama:** `feat/v1-s03-api-foundation` · **Fecha:** 2026-11-30

## Objetivo
Tres modos sobre una sola instancia del mapa: **Normal** (distribución actual), **Expandido** (ancho completo del contenido, ~80 % del alto, filtros arriba y listado debajo del mapa) y **Pantalla completa** (Fullscreen API con alternativa CSS).

## Viabilidad y hallazgo de diseño
Viable con la arquitectura existente, sin remontar el mapa: el contenedor del mapa es un único elemento y los modos solo cambian clases. En escritorio el modo Normal ya ocupa ~85–90 % del alto, por eso «Expandido» se diferencia por **ancho** (la columna lateral pasa arriba/abajo) y, en tablet/móvil, por **alto** (80 dvh en lugar de `100dvh − navbar − 14rem`).

## Solución
| Archivo | Cambio |
|---|---|
| `apps/web/lib/gastro/map/gastroMapMode.ts` (nuevo, puro) | Máquina de estados (`normal`/`expanded`/`fullscreen` con regreso al modo previo), prioridad de Escape, disponibilidad de la Fullscreen API, textos de anuncio y clases de layout por modo. |
| `apps/web/components/gastro/map/useGastroMapMode.ts` (nuevo) | Hook: Fullscreen API sobre el contenedor (así la tarjeta, el selector y los controles siguen visibles), reconciliación con `fullscreenchange`, alternativa CSS (`fixed inset-0 z-[1000]`) si la API falta o se rechaza, bloqueo/restauración del scroll del body y de la posición, restauración de foco, scroll al mapa al expandir, trampa de Tab en la alternativa CSS (`role="dialog" aria-modal`), y `useGastroMapEscape` (único manejador). |
| `apps/web/components/gastro/map/GastroMapModeControls.tsx` (nuevo) | Botones «Expandir/Reducir» y «Pantalla completa/Salir» (≥ 44 px, `aria-pressed`, `aria-label`, íconos SVG, anuncio `aria-live`). La salida queda disponible aunque falle la carga de datos. |
| `GastroMapView.tsx` | Aplica las clases del modo, el modo en `data-map-mode`, controles dentro del contenedor, estado del panel de filtros elevado para Escape. |
| `GastroMapCanvas.tsx`, `gastroMapGoogle.types.ts` | `ResizeObserver` que conserva centro y zoom ante cambios de tamaño (`event.trigger('resize')` si existe + `setCenter`), `gestureHandling` `greedy` en pantalla completa y `auto` en el resto. |
| `GastroMapFilters.tsx` | Estado abierto/cerrado controlable (opcional). |
| `GastroMapCard.tsx`, `GastroMapGroupChooser.tsx` | Se retira su propio listener de Escape (manejo único, sin doble acción). |
| Asserts | `gastroMapMode.assert.ts` (+ script `test:web-gastro-map-mode`), `gastroMapLayout.assert.ts` actualizado. |

**Prioridad de Escape (cuando la página recibe la tecla):** 1) cerrar tarjeta/selector, 2) cerrar panel de filtros, 3) salir del modo ampliado. En Fullscreen API nativa el navegador consume el primer Escape (sale de pantalla completa) y la página se reconcilia por `fullscreenchange`.

## Bug encontrado por la QA en navegador
La sección del mapa tenía `relative` y `fixed` a la vez; en Tailwind `relative` gana, así que la alternativa CSS ocupaba el tamaño de pantalla pero seguía en el flujo (botón de salida fuera del viewport). Corregido: `relative` pasó a las clases de Normal/Expandido y la pantalla completa solo lleva `fixed`; hay un assert que lo impide.

## Validaciones
| Comprobación | Resultado |
|---|---|
| `test:web-gastro-map-mode` (estados, Escape, API, clases por modo, cableado: una sola instancia, sin carga extra del SDK, scroll, foco, gestos, controles) | PASS |
| `test:web-gastro-map-geometry` / `-layout` / `-filters-card` / `-focus` | PASS |
| `pnpm --filter web exec tsc --noEmit` | Solo el error PREEXISTENTE de `vitest` |
| Chromium + Playwright, SDK simulado, API simulada, 1440 / 820 / 390 px × Fullscreen API nativa / sin API (186 comprobaciones): modo expandido (ancho, 80 % de alto, orden filtros → mapa → aviso → listado, sin solape ni scroll horizontal); misma instancia y mismos nodos de marcadores; centro, zoom, selección, tarjeta y filtros conservados; prioridad de Escape (tarjeta → panel de filtros en móvil → modo); foco devuelto al control; scroll bloqueado y posición restaurada; `greedy` ↔ `auto`; alternativa CSS como diálogo modal con Tab atrapado; entrada desde Expandido y regreso a Expandido; botón de salida | PASS 186/186 |
| Mapa de Google real (re-medición del contenedor por Google, gestos, rendimiento) | **PENDIENTE** (sin API key) |
| Safari iOS / Fullscreen API real en móviles | **NO VERIFICADO** (la alternativa CSS está probada simulando la ausencia de la API) |

## Límites / decisiones
- `event.trigger('resize')` es opcional y su efecto real sobre Google no se pudo contrastar (sin API key ni verificación contra documentación oficial en esta sesión); se compensa con `setCenter` al centro previo.
- En pantalla completa los filtros no son accesibles (quedan fuera del contenedor, como en el pedido: «mapa, tarjetas y controles»); su estado se conserva.
- El arnés de QA (SDK simulado + Playwright) vive fuera del repo; se propone convertirlo en una spec de `e2e/` como tarea aparte (ver BACKLOG).
