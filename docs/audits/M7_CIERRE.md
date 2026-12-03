# M7 — Métricas y análisis de Marketing: informe de cierre consolidado

Fecha: 2026-12-03 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones, comunicaciones reales ni producción**). Estado: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN, DE RENDIMIENTO Y DE NAVEGADOR PENDIENTES (M8); ENVÍOS Y CORREOS DE CONFIRMACIÓN DESHABILITADOS; PRESUPUESTOS EN CERO; R-17 Y VERIFICACIÓN REAL DE H-12 SIGUEN PENDIENTES**. Plan: [`M7_S1_PLAN`](./M7_S1_PLAN.md) · decisiones `DECISIONS.md` D-MKT-81…86 · módulo [`marketing-analytics`](../modules/marketing-analytics.md) · QA [`M7_QA_STAGING_CHECKLIST`](./M7_QA_STAGING_CHECKLIST.md) · handoff [`M8_HANDOFF`](../context/M8_HANDOFF.md). Etiquetas: **PASS** (ejecutado) · **NO EJECUTADO** (requiere PostgreSQL/Redis/BullMQ/SMTP/HTTP/navegador) · **NV** (no verificado). **Sin migraciones, sin dependencias nuevas, sin cambios de autenticación, consentimiento ni worker.**

## 1. Cambio de prioridades
Orden vigente por entrega al cliente: **M7** → **M8** (auditoría integral con Docker local) → **M9** (preparación de producción) → **M9.1** (QA del operador y validación con el cliente) → **M6** (WhatsApp, postergada). Se conservó la numeración y la documentación histórica. El VPS de staging no es requisito. **M8 no se inició.**

## 2. Implementación por slice
| Slice | Entregado | Commit |
|---|---|---|
| **S1** Arquitectura e inventario | Recuperación de contexto, inventario de fuentes e indicadores, definiciones, permisos, riesgos, plan, decisiones D-MKT-81…85, reordenamiento del roadmap, validaciones de partida (shared, `prisma validate`, build de api: PASS) | `8f23011` |
| **S2** Backend | Módulo de solo lectura `marketing-analytics` (6 servicios + controlador + limitador `ANALYTICS_READ`), contratos compartidos (período, privacidad, vistas), 2 pruebas | `67d3425` |
| **S3** Portal | `/marketing/metricas` (6 pestañas, período en la URL, comparación, gráficos SVG propios, estados), resumen del Dashboard, navegación habilitada, repositorio y hook, prueba web | `7921c89` |
| **S4** Auditoría y cierre | Revisión de consultas (corrección de `distinct` → `GROUP BY`), validación consolidada, documentación, checklist, handoff de M8, D-MKT-86 | commit documental final (`git log --oneline 7921c89..HEAD`) |

## 3. Indicadores implementados
Definición, fuente y tipo (stock/evento/cohorte) de cada indicador: **[`marketing-analytics.md`](../modules/marketing-analytics.md) §Indicadores**. Resumen: **contactos** (total, con cuenta, externos, elegibles/no elegibles, por fuente, nuevos, registros, convertidos, evolución), **demografía** (rangos de edad, ciudades; grupos pequeños ocultos), **captación** (los de M5.3 + incorporados, cohorte de solicitudes e importaciones del período), **consentimientos** (vigentes/revocados/suprimidos y eventos del libro del período, doble opt-in, motivos de exclusión), **campañas Email** (cohorte creada en el período: estados, objetivos, responsables, coincidentes/elegibles/excluidos, destinatarios, únicos, SMTP, fallidos, inciertos, reintentos, reenvíos, bajas) y **actividad** (favoritos, eventos esperados, seguimientos, descuentos, cupones, valoraciones).

## 4. Indicadores diferidos o no disponibles (con motivo)
| Indicador | Motivo | Requisito futuro |
|---|---|---|
| Contactos activos / usuarios activos | No hay dato fiable de actividad (`AuthSession.lastUsedAt` solo cambia al renovar) | Dato de actividad autorizado |
| Género, provincia | No existen campos; no se infiere de nombres, correos ni ciudades | Dato declarado y autorizado (migración + revisión jurídica) |
| Evolución del stock de consentimientos/elegibles | El libro da eventos, no el estado en cada fecha | Instantáneas periódicas (decisión aparte) |
| Aperturas, clics, entrega efectiva | Sin tracking (D-MKT-2/44) ni eventos del proveedor | Decisión de producto y jurídica |
| Conversión atribuida a campañas | Sin datos de atribución | Atribución explícita y verificable |
| Entradas, órdenes, importes, desgloses por productor o local | Datos económicos y operativos privados | Fuera del rol MARKETING |
| Historial de comunicaciones | Sin finalidad nueva respecto de Resultados y del historial por contacto | Definir finalidad |
| WhatsApp | M6 postergada | M6 |
| Exportaciones | Fuera de alcance (D-MKT-34) | — |

## 5. Pantallas y endpoints
- **Pantallas:** `/marketing/metricas` (pestañas Contactos, Demografía, Captación, Consentimientos, Campañas Email, Actividad; filtro de período común; `?tab=&periodo=` o `?desde=&hasta=`); sección «Resumen de los últimos 30 días» en `/marketing`; «Métricas» habilitada en el menú. Reutilizados sin cambios: tablero M4, captación M5.3, listados.
- **Endpoint nuevo:** `GET /marketing/analytics/:category` (`contacts|demographics|captation|consents|campaigns|activity`). Solo GET, sin escrituras ni exportación.

## 6. Matriz de permisos
| Acción | MARKETING | ADMIN | Otros roles / sin sesión |
|---|---|---|---|
| Ver métricas de su tenant | Sí | Sí | No (401/403) |
| Modificar consentimientos, segmentos o campañas desde Análisis | No existe | No existe | — |
| Datos personales, importes, desgloses por productor/local | Ninguno | Ninguno | — |
| Otro tenant | Nunca (el tenant sale de la base) | Nunca | — |
Todo en el servidor (guardas de clase, Zod estricto, `tenantId` del contexto, `private, no-store`, limitador distribuido).

## 7. Auditorías (S4)
- **Exactitud:** cada cifra se contrastó por prueba con su fuente y con el filtro del CRM al que enlaza (`test:marketing-analytics-services`); coherencia de definiciones: stock vs evento vs cohorte, reintentos ≠ destinatarios, SMTP ≠ entrega, solicitud vencida ≠ vigente, «convertido» ≠ atribución. Lo no calculable nunca se muestra como cero (guardianes y pruebas).
- **Seguridad y privacidad:** guardián estático: sin escrituras Prisma ni SQL crudo, sin servicios de consentimiento/elegibilidad/colas/correo, sin columnas personales en `select`, sin llamadas externas, solo GET; las respuestas probadas no contienen nombres, correos, correos enmascarados ni identificadores; demografía con k = 5 y supresión complementaria (500 casos aleatorios); `git diff a248548` sin cambios en `prisma/` ni `pnpm-lock.yaml`.
- **Consultas:** agregados (`count`, `groupBy`, `aggregate`); lecturas de filas solo de fechas o de campañas, acotadas; sin N+1 (hay awaits secuenciales solo en actividad: ≤ 20 conteos independientes). **Corregido en S4:** los contactos únicos usaban `findMany + distinct` (Prisma puede resolverlo en memoria) → `GROUP BY` con tope.
- **Disponibilidad:** sin Redis, 503 (patrón existente); `no-store`.

## 8. Hallazgos
| # | Hallazgo | Estado |
|---|---|---|
| H-17 | El libro `CommercialConsentEvent` no tiene índice `(tenantId, occurredAt)`: los conteos por período recorren los eventos del tenant (acotado a 366 días y 50.000 filas) | Abierto → `EXPLAIN` real en M8; sin migración |
| H-18 | Las tablas de actividad (`UserFavorite`, `GastroDiscountClaim`, `ActivityCouponClaim`, `UserExpectedEvent`, `Review`) no tienen índice por fecha | Abierto → ídem |
| H-19 | Los stocks que usan `resolve` (elegibles, externos, consentimiento) y la demografía por ciudad son «no calculables» por encima de 5.000 contactos/ciudades | Aceptado (patrón de M4/M5.3) |
| H-20 | La comparación usa el primer contacto del tenant como proxy de «desde cuándo hay datos»; una tabla de actividad con historia distinta podría compararse con un período previo incompleto | Aceptado y documentado |
| H-21 | Las métricas de campañas son una cohorte por fecha de creación: una campaña creada antes y enviada en el período no se cuenta (los envíos están deshabilitados) | Aceptado (D-MKT-86) |
| H-22 | «Con cuenta vinculada» cuenta contactos con `linkedUserId`; el vínculo es perezoso y sin backfill, por lo que no equivale al total de usuarios de la plataforma | Aceptado; rotulado en la interfaz |
| H-23 | Una fecha de nacimiento futura (imposible por validación) se contaría como menor; no hay datos que lo provoquen | Aceptado |
| Preexistentes | `web:lint` (`tsc`): único error `vitest` en `lib/categories/subcategoryRailThreshold.test.ts`, no se corrigió; H-5, H-6…H-11, H-12 (verificación real), R-17 | Sin cambios |

## 9. Decisiones técnicas sin aprobación específica
D-MKT-86 en `DECISIONS.md` (cohorte de campañas, topes de lectura, proxy de historia, límite `ANALYTICS_READ`, `GROUP BY` de únicos, categorías por endpoint). Las de producto (D-MKT-81…85) quedaron en el plan de S1.

## 10. Pruebas y validaciones (unitarias o estáticas; **no son evidencia de PostgreSQL, Redis, BullMQ, SMTP, HTTP ni navegador**)
| Validación | Resultado |
|---|---|
| `shared` build; `prisma validate`; `api` build; `next build` de web (`/marketing/metricas` generada); `nx lint` de `api`, `shared` y `scanner`; `tsc` de web | PASS (`web:lint`: solo el error preexistente de `vitest`) |
| Nuevas: `test:marketing-analytics-pure` (período, series, comparación, edades, ciudades, grupos pequeños ×500, guardianes), `test:marketing-analytics-services` (6 categorías, tenants, privacidad), `test:web-marketing-analytics` (vista y guardianes de pantallas) | PASS |
| Regresión: 48 scripts (`marketing-*`, `consent-*`, `contacts-*`, `external-contacts*`, `double-opt-in*`, `m3-consent`, `recipient-unsubscribe-external`, `rate-limiter`, `legacy-campaign-engine-retired`, `admin-campaign-*`, `web-marketing-*`, `web-subscriptions`, `web-public-freshness`; incluye los 3 nuevos y `web-marketing-portal` actualizado para «Métricas») | PASS (48/48) |
| SQL real, índices y `EXPLAIN`, concurrencia, Redis/limitador, HTTP, renderizado, 360 px, accesibilidad, rendimiento con volumen | **NO EJECUTADO** |

## 11. Commits
`8f23011` (S1) · `67d3425` (S2) · `7921c89` (S3) · commit documental de cierre (S4). Sin push.

## 12. Pendientes
[`M7_QA_STAGING_CHECKLIST`](./M7_QA_STAGING_CHECKLIST.md) (A–E) además de los checklists M1…M5.3; R-17 (revisión jurídica); verificación real de H-12 (M5.3 §G); configuración del operador. Candidatos futuros (backlog R-22): índices por fecha, instantáneas de consentimiento, dato declarado de género/provincia, actividad fiable, historial de comunicaciones.

## 13. Estado final de Git
Rama `staging`, sin push. **Ocho** migraciones acumuladas sin aplicar (M7 no agregó ninguna). Ajenos preservados: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`). Motor heredado retirado, envíos y correos de confirmación deshabilitados, presupuestos en cero. `main` y `deploy` intactas.

## 14. Siguiente etapa
**M8 no se inició.** Esperando la aprobación expresa del cierre de M7. Ver [`M8_HANDOFF`](../context/M8_HANDOFF.md).
