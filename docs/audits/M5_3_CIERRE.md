# M5.3 — Integración comercial de contactos externos: informe de cierre consolidado

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones, comunicaciones reales ni producción**). Estado: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN Y DE NAVEGADOR PENDIENTES; ENVÍO DE CAMPAÑAS Y CORREOS DE CONFIRMACIÓN DESHABILITADOS; PRESUPUESTOS EN CERO; REVISIÓN JURÍDICA (R-17) BLOQUEANTE ANTES DE DATOS REALES; HALLAZGO H-12 ABIERTO**. Plan: [`M5_3_S1_PLAN`](./M5_3_S1_PLAN.md) · decisiones `DECISIONS.md` D-MKT-70…79 · módulo [`marketing-external-integration`](../modules/marketing-external-integration.md) · QA [`M5_3_QA_STAGING_CHECKLIST`](./M5_3_QA_STAGING_CHECKLIST.md) · handoff [`M6_HANDOFF`](../context/M6_HANDOFF.md). Etiquetas: **PASS** (ejecutado) · **NO EJECUTADO** (requiere PostgreSQL/Redis/BullMQ/SMTP/HTTP/navegador) · **NV** (no verificado). **Sin migraciones nuevas, sin dependencias nuevas, sin tocar autenticación, libro de consentimientos, worker ni motor de envío.**

## 1. Implementación por slice
| Slice | Entregado | Commit |
|---|---|---|
| **S1** Arquitectura | Recuperación de contexto, inventario, brechas G-1…G-8, plan y decisiones D-MKT-70…77, validaciones de partida (builds y 39 scripts: 39/39) | `b24e9bb` |
| **S2** Objetivos y segmentación | Objetivo comercial en la interfaz (crear, editar, detalle, duplicar, listado y filtro, calendario, resultados); filtros aditivos `population`, `declaredSource` y `confirmation` (CRM, segmentos y campañas); insignias de población y confirmación; atajos de audiencia; prueba `test:marketing-population` | `3464f27` |
| **S3** Campañas e indicadores | Indicadores de captación (`GET /marketing/contacts/captation-stats`, sección del tablero); verificación de campañas de captación con destinatarios externos sobre el motor existente (`test:marketing-external-campaigns`); hallazgo H-12 | `316e769` |
| **S4** Auditoría y cierre | Auditorías (§6), validación consolidada, este informe, checklist de QA, handoff de M6, STATUS/BACKLOG/INDEX/SCRIPTS/DECISIONS | commit documental final (`git log --oneline 316e769..HEAD`) |

## 2. Arquitectura definitiva
`Next.js → ApiRepository → Controllers (Zod estricto, `JwtOrDevAuthGuard` + `MarketingGuard`, `private, no-store`) → Services → Prisma`. **Un único contrato de filtros** (`contactFiltersSchema`) alimenta el CRM, los segmentos guardados (`segmentFiltersSchema`) y la audiencia congelada de cada campaña: lo que se filtra en el CRM es exactamente lo que se guarda y lo que se envía, sin segunda implementación. La etiqueta de cada contacto (`population`, `confirmation`) y el filtro que lo selecciona salen de las mismas funciones puras (`contact-population.util.ts`). No se creó un motor, un sistema de consentimiento ni una base de contactos paralelos.

## 3. Objetivos comerciales
Seis valores aprobados con etiquetas en español (Captación, Fidelización, Reactivación, Promoción, Institucional, Personalizada) y «Sin clasificar» para `NULL` (campañas históricas sin retroclasificar). Selector al crear y en «Datos del envío» del editor, insignia en listado/detalle, filtro del listado (`?objective=`, incluye `NONE`), filtro del calendario (`?objetivo=`, en el cliente) y resultados (mismo listado). **Es solo clasificación:** no modifica la elegibilidad ni preselecciona filtros (los filtros de contactos no conocen el objetivo: guardián estático), y cambiarlo no invalida una confirmación.

## 4. Filtros, segmentos e integración de contactos externos
| Filtro | Significado | Cálculo |
|---|---|---|
| `population` | `REGISTERED` (cuenta vinculada), `EXTERNAL` (sin cuenta y con captura externa), `CONVERTED` (cuenta con una captura externa **anterior** a `linkedAt`) | SQL; `CONVERTED` compara fechas en memoria (≤ 5.000 candidatos) |
| `declaredSource` | Fuente declarada en alguna captura | SQL |
| `confirmation` | `NOT_REQUESTED`, `PENDING` (solicitud **vigente**), `EXPIRED` (sin vigente ni confirmada, incluida una `PENDING` ya vencida sin marcar), `CONFIRMED` | SQL sobre `ContactConfirmationRequest` (no sobre el «pendiente» del libro: **mitiga la lectura errónea de H-5 de M5.2 en el CRM**, el libro no se modificó) |
Reutilizados sin cambios: fecha de incorporación (`createdFrom/To`), `account`, `verification`, `consentStatus`, `eligibleEmail`. Combinaciones contradictorias con `account` se rechazan; segmentos anteriores siguen válidos; ningún filtro admite identificadores personales (un segmento no guarda emails ni teléfonos). Consulta acotada: ≤ 50 por página, profundidad ≤ 5.000, datos enmascarados, sin exportación.

## 5. Campañas de captación e indicadores
- **Audiencias:** atajos editables (externos elegibles, usuarios elegibles, mixta elegible); todos piden `eligibleEmail`, que el servidor reevalúa al estimar, confirmar y materializar. `CAPTACION` solo resalta el atajo de externos.
- **Motor (verificado por prueba, sin cambios en él):** destinatarios por `contactId`/`identityId`, sin `userId` ni cuentas nuevas, sin duplicados, identidad concreta ligada por huella, saludo con nombre y respaldo sin nombre, baja por enlace propio sin autenticación, reevaluación antes de cada intento, reenvío manual, métricas «aceptado por SMTP» (no entrega), sin aperturas/clics/conversiones, sin tracking, máximo 5.000.
- **Indicadores** (sección «Captación» del tablero; período 7/30/90 días): externos totales, incorporados en el período, pendientes (vigentes), vencidas, confirmados, elegibles, convertidos en usuarios, distribución por canal y por fuente declarada, contadores acumulados de importaciones. Cada número usa los mismos filtros que la lista a la que enlaza (probado).

## 6. Indicadores no disponibles
| Indicador | Motivo | Requisito futuro |
|---|---|---|
| Conversión atribuida a una campaña | No existen datos de atribución; no se atribuye un registro a la última campaña enviada ni se infiere histórico | M7: atribución explícita y verificable |
| Aperturas, clics | No hay tracking (D-MKT-2/44) | Decisión de producto y jurídica |
| Elegibles/convertidos con > 5.000 candidatos | Evaluación en memoria acotada | Paginación por lotes o materialización (decisión aparte) |
| Entrega efectiva | El proveedor solo confirma aceptación SMTP | Eventos del proveedor (M7) |

## 7. Matriz de permisos
| Acción | MARKETING | ADMIN |
|---|---|---|
| Ver CRM, fichas, filtros nuevos, segmentos, indicadores de captación | Sí (su tenant) | Sí (su tenant) |
| Crear/editar/duplicar campañas, fijar objetivo, usar atajos de audiencia, confirmar y ejecutar | Sí (propias; ver el equipo) | **No** (solo supervisa y detiene) |
| Guardar segmentos con los criterios nuevos | Sí (edita los propios) | Sí (edita cualquiera) |
| Revisión de evidencia, remitentes, textos de consentimiento | No | Sí |
| Otorgar consentimiento, levantar supresiones, alterar evidencia, eludir bajas, exportar, borrar contactos, otro tenant | **Prohibido** | Sin ampliar |
Todo en el servidor (guardas de clase + servicios); otro tenant ⇒ nunca aparece (`tenantId` del servidor).

## 8. Auditorías (S4)
- **Autorización:** el único endpoint nuevo (`captation-stats`) cuelga del controlador con `JwtOrDevAuthGuard` + `MarketingGuard` y el limitador `CONTACTS_STATS` (sin Redis ⇒ 503); no hay escrituras nuevas. Los permisos de campañas, segmentos y captación no cambiaron (`test:marketing-staff-admin`, `test:marketing-consumer-separation`, `test:marketing-campaigns*` PASS).
- **Elegibilidad:** `git diff 66dae13` sin cambios en `CommercialEligibilityService`, el lote, la guarda de destinatario, la materialización, el despachador, el reenvío, el worker ni el motor heredado. Los filtros nuevos solo seleccionan; la elegibilidad la sigue decidiendo el libro. Equivalencia individual↔lote y guardián `test:consent-eligibility` PASS.
- **Privacidad:** la lista solo agrega etiquetas derivadas (nunca `tokenHash`, `linkedUserId` ni fuente por interacción); los indicadores no llevan datos personales; los segmentos rechazan email/teléfono; sin exportación, sin tracking, sin variables nuevas. **Hallazgo H-12** (abierto, §9).
- **Indicadores:** cada cifra se contrastó con la lista; lo no calculable no se muestra como cero; la conversión atribuida figura como no disponible.
- **Seguridad operativa:** `git diff 66dae13` sin cambios en `prisma/`, autenticación, consentimiento, `marketing-preferences`, `admin-campaigns` ni lockfile; el único cambio de `package.json` son dos scripts de prueba. Envíos y correos de confirmación siguen deshabilitados por configuración (no se tocaron las guardas).

## 9. Hallazgos
| # | Hallazgo | Estado |
|---|---|---|
| **H-12** | Para un contacto externo **sin cuenta**, la baja por el enlace de una campaña (`RecipientUnsubscribeService`) marca al destinatario pero **no escribe `REVOKED` en el libro** (solo lo hace con cuenta vinculada). La guarda previa a cada intento lo protege (`UNSUBSCRIBED_LINK`; probado: ninguna campaña posterior le envía), pero el libro y las estimaciones lo siguen contando como elegible y el CRM lo muestra con consentimiento vigente. **Heredado de M5.2** (antes todo contacto tenía cuenta). | **ABIERTO — requiere aprobación**: toca consentimiento. Corrección propuesta: registrar la revocación con `ConsentService.revokeConsent` (actor titular, origen enlace de baja) cuando no hay cuenta, en la misma operación que marca al destinatario, con prueba de que no puede otorgar nada. Bloqueante recomendado **antes de cualquier envío real a externos**. |
| H-13 | El filtro por objetivo del calendario se aplica en el cliente sobre ≤ 500 campañas del rango (límite existente del calendario; si se trunca, el aviso ya existe). | Aceptado |
| H-14 | `population=CONVERTED`, `eligibleEmail` y `consentStatus` evalúan en memoria hasta 5.000 candidatos; por encima, «no calculable». | Aceptado (patrón de M4) |
| H-15 | `byDeclaredSource` no es excluyente (un contacto con varias capturas figura en varias fuentes). Está rotulado en la interfaz. | Aceptado |
| H-16 | Un error de tipos por import duplicado en un `*.assert.ts` solo lo detecta `next build`/`tsc`, no `tsx` (las pruebas corren sin tipos). Se corrigió y se verificó con `next build`. | Corregido |
| H-5, H-6…H-11 (M5.2) | Sin cambios. H-5 (estado «pendiente» del libro) queda mitigado **solo en la lectura del CRM** con el filtro `confirmation`. | Abiertos |

## 10. Decisiones técnicas adoptadas sin aprobación específica
D-MKT-78 y D-MKT-79 en `DECISIONS.md` (H-12 y alcance de lecturas del calendario/indicadores). Las menores: período de indicadores limitado a 7/30/90 días; filtro de calendario en cliente; `CONVERTED` más específico que `REGISTERED` en la etiqueta pero incluido en el filtro `REGISTERED`; escaneo de importaciones acotado a 2.000.

## 11. Pruebas y validaciones (unitarias o estáticas; **no son evidencia de PostgreSQL, Redis, BullMQ, SMTP, HTTP ni navegador**)
| Validación | Resultado |
|---|---|
| `shared` build; `prisma validate`; `api` build (con `prisma generate`); `next build` de `web` (con la sección de captación); `nx lint` de `api`, `shared` y `scanner` | PASS |
| `web:lint` (`tsc`) | **FAIL preexistente** (`vitest` no instalado en `lib/categories/subcategoryRailThreshold.test.ts`); único error; no se corrigió |
| Nuevas: `test:marketing-population` (derivaciones, contrato, filtros sobre el doble, aislamiento de tenant), `test:marketing-external-campaigns` (campaña de captación de punta a punta, baja, reevaluación, reenvío, objetivo, indicadores, guardianes estáticos); ampliadas: `test:web-marketing-campaigns`, `-contacts`, `-editor`, `-captation` | PASS |
| Regresión: 41 scripts (`external-contacts*`, `double-opt-in*`, `web-subscriptions`, `web-marketing-*`, `marketing-*`, `m3-consent`, `consent-*`, `contacts-*`) + `marketing-staff-admin`, `marketing-consumer-separation`, `rate-limiter`, `legacy-campaign-engine-retired`, `admin-campaign-domain`, `admin-campaign-delivery`, `web-public-freshness` | PASS (48/48) |
| Migración, CHECK y triggers, SQL real de los filtros, Lua, BullMQ, SMTP, HTTP, arranque de la API, concurrencia, rendimiento, renderizado, 360 px, accesibilidad | **NO EJECUTADO** |
Los diagnósticos del servidor de lenguaje del IDE sobre `PrismaService` observados al regenerar el cliente fueron residuales (`tsc` y los builds salen con código 0).

## 12. Commits
`b24e9bb` (S1) · `3464f27` (S2) · `316e769` (S3) · commit documental de cierre (S4). Sin push.

## 13. Pendientes de QA
[`M5_3_QA_STAGING_CHECKLIST`](./M5_3_QA_STAGING_CHECKLIST.md) (A–F) además de los checklists M1…M5.2: SQL real de `population/confirmation/declaredSource`, rendimiento, objetivo y atajos en navegador, campañas de captación con buzón de pruebas, indicadores contra la lista, 360 px y accesibilidad.

## 14. Estado final de Git
Rama `staging`, sin push. **Ocho** migraciones acumuladas sin aplicar (la última, `20261203100000_marketing_external_contacts`; M5.3 no agregó ninguna). Ajenos preservados: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`). Motor heredado retirado, envío de campañas y correos de confirmación deshabilitados, presupuestos en cero.

## 15. Siguiente etapa
**M6 no se inició.** Esperando la aprobación expresa del cierre de M5.3 y, antes de cualquier envío real a contactos externos, la decisión sobre H-12 (y R-17). Ver [`M6_HANDOFF`](../context/M6_HANDOFF.md).
