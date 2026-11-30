# Mapa gastronómico (mejoras UX, S1–S5) — CIERRE DE ETAPA

**Estado:** implementación completa en local · **QA con Google Maps real, diagnóstico de datos de portadas e iOS real PENDIENTES** · **no declarada lista para producción** · sin push, deploy, migraciones ni acceso a producción
**Rama:** `feat/v1-s03-api-foundation` · **Base:** `8320e8a` · **HEAD:** `d0ecd4e` (+ commit de documentación de cierre) · **Fecha:** 2026-11-30
**Auditoría:** [`MAPA_UX_AUDITORIA_ETAPA.md`](./MAPA_UX_AUDITORIA_ETAPA.md) · **Módulo:** [`../components/gastro-map.md`](../components/gastro-map.md)

## 1. Slices y commits
| Slice | Informe | Commit(s) | Estado |
|---|---|---|---|
| S1 Portadas | [`MAPA_UX_S1_PORTADAS`](./MAPA_UX_S1_PORTADAS.md) | `485cb42` (código), `f18fe4a` (docs) | Implementado; causa raíz en datos reales NO VERIFICADA |
| S2 Marcador | [`MAPA_UX_S2_MARCADOR`](./MAPA_UX_S2_MARCADOR.md) | `3930d65` | Implementado (arte distinto → reemplazo); mapa real pendiente |
| S3 Selección y scroll | [`MAPA_UX_S3_SELECCION`](./MAPA_UX_S3_SELECCION.md) | `eda787e` (+ corrección en `058a1a6`) | Implementado; SDK simulado |
| S4 Aviso y layout | [`MAPA_UX_S4_AVISO_LAYOUT`](./MAPA_UX_S4_AVISO_LAYOUT.md) | `058a1a6` | Implementado; SDK simulado |
| S5 Modos | [`MAPA_UX_S5_MODOS`](./MAPA_UX_S5_MODOS.md) | `d0ecd4e` | Implementado; SDK simulado |

## 2. Requisitos
| Req. | Estado | Evidencia |
|---|---|---|
| M1 Marcador | Cumplido en código; **parcial** en QA visual | PNG RGBA 120×172 con alfa real, ancla recalculada, clustering sin diff |
| M2 Portadas | **Parcial**: corrección implementada, causa raíz sin comprobar | `bannerUrl` solo + placeholder; base local sin portadas |
| M3 Selección | Cumplido (navegador simulado) | 75 comprobaciones |
| M4 Modos | Cumplido (navegador simulado) | 186 comprobaciones, Fullscreen nativo y alternativa |
| M5 Aviso | Cumplido (navegador simulado) | 52 comprobaciones |

## 3. Validación final (sobre `d0ecd4e`)
| Comprobación | Resultado |
|---|---|
| Builds `shared`, `api`, `web`, `scanner` | PASS |
| `tsc` web | Solo el error PREEXISTENTE de `vitest` |
| `prisma migrate status` (local `localhost:5433/yo_te_invito`) | Al día (116 migraciones) |
| 25 suites: 5 del mapa (`geometry`, `filters-card`, `layout`, `focus`, `mode`), `v34-gastro-map-db` (PostgreSQL local), frescura pública, rails públicos, disponibilidad de categorías, tarjetas, estados vacíos, share, ubicación de eventos, multi-local, perfil activo, taxonomía (3), etiquetas, beneficios, QR (3), aislamiento entre perfiles | PASS 25/25 |
| Chromium + Playwright (SDK de Google, API y sesión simuladas), 390/820/1440 px, con y sin movimiento reducido y con/sin Fullscreen API | PASS 313/313 |
| Resto de las ~135 suites `test:*` | NO EJECUTADO (fuera del alcance del mapa) |
| Google Maps real, iOS real, diagnóstico de portadas reales | **PENDIENTE** |

## 4. Archivos de la etapa
Código: `apps/api/src/public/public-gastro-map.service.ts`; `packages/shared/src/schemas/gastro-map.ts`; `apps/web/components/gastro/map/` (`GastroMapCanvas`, `GastroMapCard`, `GastroMapFilters`, `GastroMapGroupChooser`, `GastroMapView` modificados; `GastroMapModeControls`, `GastroMapNotice`, `useGastroMapFocus`, `useGastroMapMode` nuevos); `apps/web/lib/gastro/map/` (`gastroMapPin`, `gastroMapGoogle.types` modificados; `gastroMapFocus`, `gastroMapMode`, `gastroMapNotice` nuevos); `apps/web/public/maps/yti-gastro-pin.png`; `apps/api/package.json` (scripts `test:web-gastro-map-focus` y `-mode`). Asserts: `gastroMap{Geometry,FiltersCard,Layout}.assert.ts` ampliados, `gastroMap{Focus,Mode}.assert.ts` nuevos. Docs: `components/gastro-map.md`, informes S1–S5, auditoría, este cierre, INDEX, STATUS, BACKLOG, handoff.

## 5. Skills y agentes
Skills usadas: `cerrar-slice` (S2), `auditar-etapa`, `cerrar-etapa`; `iniciar-etapa` no llegó como bloque de skill (la lectura inicial se hizo a mano). S1, S3, S4 y S5 se cerraron aplicando el flujo de `cerrar-slice` con las convenciones del proyecto (informes en `docs/audits/`). Sin subagentes. Sin instalar skills, agentes ni dependencias (`sharp` ya estaba en el store de pnpm y solo se usó para producir el asset).

## 6. Riesgos y pendientes
Ver §4 de la auditoría. Principales: (1) QA con Google real (re-medición del contenedor, gestos, rendimiento); (2) diagnóstico de `bannerUrl` en staging y, si aplica, migración de imágenes a GCS como propuesta aparte; (3) iOS real para la alternativa CSS; (4) posible rebote del centro ante resizes móviles; (5) el arnés de QA vive fuera del repo.

## 7. Siguiente fase
Esperar autorización explícita del operador para staging/despliegue. Orden sugerido: smoke con key real → diagnóstico de datos en staging → decisión sobre convertir el arnés en spec `e2e/`.
