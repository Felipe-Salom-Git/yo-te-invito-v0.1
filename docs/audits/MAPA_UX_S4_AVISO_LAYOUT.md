# Mapa gastronómico (mejoras UX) — Slice 4 — Aviso de locales sin ubicación y layout responsive

**Estado:** implementado y verificado en navegador con SDK simulado · mapa real de Google **PENDIENTE** · sin push, deploy ni migraciones
**Rama:** `feat/v1-s03-api-foundation` · **Fecha:** 2026-11-30

## Objetivo
Que «N locales todavía no tienen ubicación en el mapa» no se superponga a los filtros ni a los controles, con singular/plural, oculto en cero y sin tocar el conteo.

## Estado previo y causa
El `<p>` del aviso estaba **fuera** de la grilla (`GastroMapView`), y la grilla de escritorio tiene altura fija (`lg:h-[calc(100dvh-navbar-6rem)]`) con la fila de filtros `auto`: un conjunto alto de filtros desbordaba la grilla y podía pisar lo que siguiera. Mecanismo comprobado por lectura de código; la superposición visual original no se reprodujo con datos reales (solo se verificó que la solución elimina la condición).

## Solución
| Archivo | Cambio |
|---|---|
| `apps/web/lib/gastro/map/gastroMapNotice.ts` (nuevo, puro) | Copy singular/plural; `null` si el conteo es 0/negativo/NaN; frase de «primeros resultados» independiente (`truncated`). El conteo es el de la API, sin recalcular. |
| `apps/web/components/gastro/map/GastroMapNotice.tsx` (nuevo) | Ítem de grilla (sin posicionamiento absoluto/fijo); no se renderiza si no hay nada que avisar. |
| `apps/web/components/gastro/map/GastroMapView.tsx` | Grilla `lg` de 3 filas (`auto auto minmax(0,1fr)`: filtros, aviso, listado; el mapa ocupa las 3); filtros con `max-h` 45 % del alto de la grilla y scroll propio; aviso dentro de la grilla. Incluye la corrección de `scroll-mt-2` de S3. |
| `useGastroMapFocus.ts`, `gastroMapFocus.ts` | Offset de scroll = `scroll-padding-top` de `html` + `scroll-margin-top` (corrección de S3). |
| Asserts | `gastroMapFiltersCard.assert.ts` (9 casos del aviso), `gastroMapLayout.assert.ts` (4 guardas de layout), `gastroMapFocus.assert.ts` (offset). |

## Validaciones
| Comprobación | Resultado |
|---|---|
| `test:web-gastro-map-geometry`, `-layout`, `-filters-card`, `-focus` | PASS |
| `pnpm --filter web exec tsc --noEmit` | Solo el error PREEXISTENTE de `vitest` |
| Chromium + Playwright, SDK simulado, API simulada: 4 anchos (1440, 1280×720, 820, 390) × aviso 1 / 3 / 0 × filtros pocos y muchos (52 comprobaciones): aviso presente/oculto, copy, **sin solape** con filtros/mapa/listado (medido contra el contenedor visible), sin scroll horizontal, listado ≥ 120 px de alto, hijos de la grilla dentro de la grilla | PASS 52/52 |
| Mapa de Google real | **PENDIENTE** (sin API key) |

Nota del arnés: un primer intento marcó 4 falsos positivos porque comparaba el aviso con la caja interna (recortada) del contenedor de filtros; se corrigió el chequeo para usar el contenedor visible y se revisó la captura.

## Decisiones / límites
- Posición del aviso: entre filtros y listado (escritorio) y al final del listado (móvil/tablet, orden del DOM).
- Los filtros muy altos tienen scroll interno (puede cortar un chip a mitad); alternativa no adoptada: colapsarlos también en escritorio.
- «Funcionar en todos los modos»: los modos Expandido/Pantalla completa llegan en S5; allí se reubica el aviso junto al listado.
