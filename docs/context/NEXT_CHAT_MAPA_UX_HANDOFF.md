# Handoff — Mapa gastronómico (mejoras UX, S1–S5)

Convención del proyecto: los handoffs viven en `docs/context/` (no `docs/handoff/`). Handoff general: [`NEXT_CHAT_HANDOFF.md`](./NEXT_CHAT_HANDOFF.md).

## 1. Objetivo y etapa
Mejoras visuales y de UX del mapa `/gastronomicos/mapa` (pedidos del cliente M1–M5). **Etapa cerrada a nivel de implementación local**; falta validación con Google real y datos reales. No hay una etapa siguiente decidida: esperar al operador.

## 2. Estado
Rama `feat/v1-s03-api-foundation` · base `8320e8a` · último commit de código `d0ecd4e` (+ commit de documentación de cierre). Árbol: solo cambios preexistentes ajenos (`packages/shared/src/benefit-settlement-operations.assert.ts`, `.cursorignore`). Sin push. `.workbench/` (arte de referencia del cliente) es local y no se versiona.

## 3. Decisiones cerradas
Sin fallback al logo; `bannerUrl` canónica; sin `data:` por el endpoint; PNG como marcador, sin `AdvancedMarkerElement` ni cambios de clustering; Expandido = ancho completo + listado debajo; Escape: tarjeta → panel de filtros → modo. Constan en [`audits/MAPA_UX_S1..S5`](../audits/INDEX.md) y [`components/gastro-map.md`](../components/gastro-map.md).

## 4. Trabajo realizado
[`audits/MAPA_UX_CIERRE.md`](../audits/MAPA_UX_CIERRE.md) (commits, requisitos, archivos) · [`audits/MAPA_UX_AUDITORIA_ETAPA.md`](../audits/MAPA_UX_AUDITORIA_ETAPA.md) (hallazgos por severidad).

## 5. Validaciones
Ejecutadas (sobre `d0ecd4e`): builds shared/api/web/scanner PASS; 25 suites PASS (incl. `test:v34-gastro-map-db` con PostgreSQL local `:5433`, migraciones al día); Chromium + Playwright con SDK de Google, API y sesión **simulados**: 313/313. `tsc` web: solo el error preexistente de `vitest`.
No ejecutadas / no verificadas: Google Maps real (tiles, gestos, re-medición del contenedor), iOS real, diagnóstico de `bannerUrl` con datos reales, el resto de las ~135 suites `test:*`.

## 6. Pendientes, riesgos y bloqueos
BACKLOG B4 (QA manual) y E9 (portadas reales / spec e2e). Riesgo: rebote de centro ante resizes móviles; causa raíz de portadas ausentes sin comprobar. Sin bloqueos técnicos.

## 7. Próximos pasos
1. Smoke manual con `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` real (matriz de QA del cierre).
2. Diagnóstico de `bannerUrl` por prefijo en staging; si hay `data:`/relativas, proponer migración a GCS por separado.
3. QA en iPhone real (alternativa CSS de pantalla completa).
4. Si se aprueba, convertir el arnés de QA (fuera del repo) en spec `e2e/`.
5. Solo con autorización del operador: staging/despliegue (shared antes de la API; sin migraciones).

## 8. Restricciones vigentes
[`rules/PROJECT_INVARIANTS.md`](../rules/PROJECT_INVARIANTS.md) (S1–S7, A1–A7), `CLAUDE.md`, `.claude/rules/web-nextjs.md`. Sin push/deploy/producción; sin etapas nuevas sin instrucción.

## 9. Prompt de arranque
«Retomá el mapa gastronómico: leé `docs/context/NEXT_CHAT_MAPA_UX_HANDOFF.md` y `docs/audits/MAPA_UX_CIERRE.md`. Estado real: implementado en local, QA con Google real y datos de portadas pendientes. No hagas push ni despliegue; esperá mi instrucción.»

## 10. Ajustes finales post-QA (F1–F3, local, sin push)
- **F1**: sin cambios; `GastroMapEntryLink` ya usa `GASTRO_MAP_PIN_SRC` (`/maps/yti-gastro-pin.png`, PNG transparente). Si producción muestra otro icono, el despliegue es anterior a ese commit.
- **F2** (`32127b1`): `gastro: 'public'` en `packages/shared/src/category-availability.ts`; es una constante de código, **no** hay ajuste en BD. Requiere build de shared → API → web y despliegue por el operador (sin migraciones). Operaciones privadas, permisos y filtros de publicación no cambian.
- **F3** (`6197d28`): causa raíz en `shouldScrollToGastroMap` (devolvía `false` con ancho ≥ 1024 aunque el modo expandido deje el listado debajo). Ahora decide por modo + visibilidad (`isGastroMapListBesideMap`); fullscreen nunca desplaza.
- Pendiente: QA manual con Google real; `test:v34-gastro-public-http`/`e32` (ajustados, NO EJECUTADOS: Docker apagado).
