# Mapa gastronómico (mejoras UX) — Slice 3 — Selección y scroll automático

**Estado:** implementado · QA visual/navegador **PENDIENTE** · sin push, deploy ni migraciones
**Rama:** `feat/v1-s03-api-foundation` · **Fecha:** 2026-11-30

## Objetivo
Al elegir un local del listado: scroll suave al mapa (si no se ve), centrar el mapa en el local, zoom solo si hace falta, marcador destacado y tarjeta visible. Sin scrolls inesperados al filtrar o al usar el mapa.

## Estado previo comprobado
Listado y pines usaban el mismo `handleSelectPoint`: no había centrado explícito, zoom ni scroll. El efecto de selección del canvas solo hacía `panTo` si el pin quedaba fuera de límites (o lo subía en mapas < 640 px).

## Solución
| Archivo | Cambio |
|---|---|
| `apps/web/lib/gastro/map/gastroMapFocus.ts` (nuevo, puro) | `GastroMapFocusRequest {id, nonce}`, regla de zoom (mínimo 14, nunca aleja), decisión de scroll (solo < `lg` y con < 60 % del mapa visible), comportamiento según `prefers-reduced-motion`. |
| `apps/web/components/gastro/map/useGastroMapFocus.ts` (nuevo) | Hook: guarda el `focusRequest` y hace `scrollIntoView` solo cuando corresponde, respetando `scroll-margin-top`. |
| `apps/web/components/gastro/map/GastroMapView.tsx` | `handleSelectFromList` (único llamador de `requestFocus`); ref y `scroll-mt-[calc(var(--public-navbar-height)+0.5rem)]` en la sección del mapa; el listado usa el handler nuevo. El pin conserva `handleSelectPoint`. |
| `apps/web/components/gastro/map/GastroMapCanvas.tsx` | Prop `focusRequest`; el efecto de selección centra siempre (sobre la tarjeta en < 640 px), hace zoom solo si < 14, usa `setCenter` con movimiento reducido y se reaplica al elegir el mismo local otra vez. Si el SDK aún no cargó, se aplica al montar el canvas. |
| `apps/web/lib/gastro/map/gastroMapFocus.assert.ts` + script `test:web-gastro-map-focus` (`apps/api/package.json`) | 24 comprobaciones puras y guardas de cableado. |
| `docs/components/gastro-map.md` | Sección «Select from the list» y comando de test. |

## Casos del discovery
- **Clusters:** el seleccionado es su propio marcador (`pinnedId`), el clustering no se toca.
- **Sin coordenadas:** no aparecen en el listado (la API solo envía locales con coordenadas); su aviso es S4.
- **Mapa sin inicializar:** la solicitud queda en estado y se aplica al montar el canvas.
- **Selecciones consecutivas / mismo local:** cada solicitud tiene `nonce` nuevo.
- **Header fijo:** `scroll-margin-top` con la altura de la navbar.
- **Desktop:** nunca hay scroll de página (el listado está junto al mapa).
- **«Ver local»:** enlace independiente, sin cambios.

## Validaciones
| Comando | Resultado |
|---|---|
| `pnpm --filter api run test:web-gastro-map-focus` | PASS |
| `test:web-gastro-map-geometry` / `layout` / `filters-card` | PASS |
| `pnpm --filter web exec tsc --noEmit` | Solo el error PREEXISTENTE de `vitest` |
| QA en Chromium (Playwright 1.58, SDK de Google **simulado** con proyección Web-Mercator real, API simulada por intercepción de red, sesión ADMIN simulada) en 390/820/1440 px, con y sin `prefers-reduced-motion`: filtros y pines nunca hacen scroll; el listado sí (solo < `lg`); `behavior` smooth/auto; mapa justo bajo la navbar; punta del pin centrada; zoom ≥ 14; pin elevado sobre la tarjeta en móvil; `setCenter` (sin `panTo`) con movimiento reducido; selección consecutiva; «Ver local»; portada rota → placeholder | PASS 75/75 (arnés fuera del repo; capturas en el scratchpad de la sesión) |
| Mapa de Google REAL (tiles, gestos, animación de `panTo`) | **PENDIENTE** (sin API key) |

## Corrección encontrada con la QA en navegador
`html` ya define `scroll-padding-top: var(--public-navbar-height)` (`styles/globals.css`). El primer `scroll-mt` (navbar + 0,5 rem) descontaba la navbar dos veces: el mapa quedaba a ~2× navbar del borde. Corregido en el commit de S4: la sección usa `scroll-mt-2` y el hook calcula el offset como `scroll-padding-top` de `html` + `scroll-margin-top`.

## Decisiones / límites
- Umbral de zoom 14 y visibilidad mínima 60 %: valores elegidos en esta etapa, ajustables con QA visual.
- No se modificó clustering, contrato ni datos.
