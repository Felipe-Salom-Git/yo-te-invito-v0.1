# M2.1 Marketing — Consentimientos y protección de datos: cierre de etapa

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, sin deploy, migraciones sin aplicar**, sin `amend`/`rebase`/`reset`).
**Clasificación: CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** ([`M2_1_QA_STAGING_CHECKLIST.md`](./M2_1_QA_STAGING_CHECKLIST.md)). Pendiente de la aprobación expresa del usuario. **M3 no se ha iniciado.**
Plan: [`M2_1_S1_PLAN_CONSENTIMIENTOS.md`](./M2_1_S1_PLAN_CONSENTIMIENTOS.md) · decisiones `DECISIONS.md` D-MKT-19…24 · módulo [`../modules/consent.md`](../modules/consent.md) · handoff [`../context/M3_HANDOFF.md`](../context/M3_HANDOFF.md).

## 1. Resumen
Se construyó, **de forma independiente y sin conectarlo a ningún flujo existente**, el libro centralizado de consentimientos comerciales: `CommercialConsentEvent` (append-only) y `ConsentTextVersion` (texto exacto e inmutable con hash), el servicio `ConsentService` (único escritor), el registro de textos, el evaluador de solo lectura `CommercialEligibilityService`, el contrato puro de retención/anonimización y el contrato del doble opt-in. Audiencia nueva = **0**; `UserMarketingPreference`, `PATCH /me`, la baja por token, el worker y las audiencias **no se modificaron**.

## 2. Implementación por slice
| Slice | Contenido | Commit |
|---|---|---|
| S1 — Planificación | Lectura de contexto, validaciones de partida, plan definitivo y D-MKT-19…24 | `988b87e` |
| S2 — Modelo | Prisma (3 enums, 2 modelos, relaciones inversas), migración aditiva `20261202150000_commercial_consent_ledger` (diff sin DB + `CHECK` y 3 triggers a mano), `test:consent-schema` | `ba2673d` |
| S3 — Servicio | Contratos Zod y `deriveEffectiveConsent` (shared), `ConsentService`, `ConsentTextService`, `ConsentModule`, ampliación del doble de Prisma, `test:consent-service` | `a6386b1` |
| S4 — Elegibilidad | `evaluateCommercialEligibility`, `CommercialEligibilityService`, `classifyContactRetention`, `ContactRetentionService`, plan de transición, `test:consent-eligibility` | `e02185e` |
| S5 — Auditoría y cierre | Tres defectos corregidos (§7), regresión, builds, documentación, QA y handoff | commit de cierre (el último de `git log`) |

## 3. Arquitectura definitiva
Ver [`../modules/consent.md`](../modules/consent.md). Puntos clave: estado **derivado** de eventos (sin tabla mutable); solo el titular otorga (`ACCOUNT_SESSION`); solicitud pendiente ≠ consentimiento; revocación voluntaria ≠ supresión ≠ levantamiento (ADMIN, sin consentimiento implícito, sin revivir un otorgamiento anterior); consentimiento por identidad; orden determinista `streamSeq` bajo el bloqueo del contacto; idempotencia por `requestKey` + huella; **sin IP, hash de IP, user agent, tokens ni payloads libres**; solo la versión vigente del texto es aceptable.

## 4. Migración generada
`apps/api/prisma/migrations/20261202150000_commercial_consent_ledger/migration.sql` (239 líneas): 3 `CREATE TYPE`, 2 `CREATE TABLE`, 9 índices (8 de las tablas nuevas + 1 único aditivo sobre `ContactIdentity` como destino de FK), 6 FK, 3 `CHECK` (+ 1 de la tabla de textos), 3 funciones y 3 triggers. **Sin DML ni `ALTER` de tablas existentes** (verificado por `test:consent-schema`). Reversión: ver cabecera del SQL. **No aplicada a ninguna base.** El trigger de guarda admite la anonimización autorizada (solo `anonymizedAt` y anular referencias a personas) y lo que dispara `ON DELETE SET NULL` del borrado de usuarios.

## 5. Dependencias
Ninguna nueva (`zod`, `@prisma/client` y `libphonenumber-js` ya estaban).

## 6. Pruebas y validaciones (todas locales)
| Validación | Resultado |
|---|---|
| `test:consent-schema` (estática: aditiva, aislamiento, evidencia mínima, reglas de actor, append-only con anonimización) | PASS 72 |
| `test:consent-service` (Prisma en memoria: precedencia, conflictos, falsificaciones, aislamiento, anonimización, 25 intercalados × grant/suppress/request, estáticas) | PASS 142 |
| `test:consent-eligibility` (edad exacta de 18 y 29-feb, identidad, cuentas/roles/staff, tenants, WhatsApp, bajas heredadas, concurrencia, retención, estáticas) | PASS 65 |
| Mutaciones de control (servicio: otorgar bajo supresión, sin comprobar al titular, MARKETING como ADMIN, sin bloqueo de WhatsApp, sin exclusión de roles, levantar sin supresión; elegibilidad: sin edad mínima, edad desconocida elegible, pendiente habilita, baja heredada ignorada, staff elegible, identidad sin verificar; SQL: ADMIN otorgando) | las 13 **detectadas** (la de exclusión de roles tras añadir un caso); código restaurado |
| Regresión: `contact-schema` 59 · `contact-normalization` 76 · `contacts-capture` 758 · `contacts-link` 876 · `marketing-access` 73 · `staff-admin` 159 · `consumer-separation` 126 · `auth-defense` 121 · `marketing-preferences` 32 · `campaign-domain` 29 · `campaign-delivery` 29 · `v34-e32-auth-unit` 92 · `web-e32-auth-refresh` 43 · `web-public-freshness` 65 | PASS (mismos conteos que en M2) |
| Builds `shared`, `api`, `web`, `scanner` · `lint` (`tsc --noEmit`) de `shared`/`api`/`scanner` · `prisma validate` · `prisma generate` | PASS |
| `web:lint` (`tsc`) | **FAIL preexistente** (`vitest` no encontrado), sin cambios, no corregido |
| **Pruebas de integración con PostgreSQL / HTTP / navegador** | **NO EJECUTADAS** (checklist QA) |

**Límite del doble de Prisma:** re-implementa los `CHECK`, las FK compuestas, los triggers y los bloqueos de fila, pero **no es PostgreSQL**: no prueba el SQL real (incluido `sha256` en `CHECK`), los planes ni el aislamiento transaccional.

## 7. Hallazgos e incidencias
| # | Hallazgo | Resolución |
|---|---|---|
| H-1 | **Defecto (auditoría S5):** una nueva *solicitud* pendiente tras un otorgamiento anulaba la elegibilidad (`CONSENT_PENDING` con consentimiento vigente). Falla hacia el lado seguro, pero contradice «la solicitud no habilita ni deshabilita». | Corregido (`eligibility-contract.ts`) + prueba de regresión. |
| H-2 | **Defecto (auditoría S5):** si se borraba físicamente la cuenta (`ON DELETE SET NULL`), el contacto quedaba sin vínculo pero con un `GRANTED` respaldado por `ACCOUNT_SESSION`, y seguía siendo elegible. | Corregido: un otorgamiento por sesión de cuenta exige que esa cuenta siga vinculada (motivo `ACCOUNT_INACTIVE`) + regresión. |
| H-3 | **Defecto (auditoría S5):** se podía aceptar/solicitar una versión **antigua** del texto aunque existiera una más reciente. | Corregido: `TEXT_VERSION_SUPERSEDED` + regresión. |
| H-4 | **Oráculo de enumeración (futuros endpoints):** `NOTHING_TO_REVOKE`, `CONTACT_NOT_FOUND`, `IDENTITY_NOT_FOUND`, `SUPPRESSED` y los NOOP distinguen estados del contacto. | Sin riesgo hoy (sin endpoints). Requisito documentado en `consent.md` §7: respuestas uniformes. |
| H-5 | La acción de un ADMIN queda en el propio libro (`actorUserId`), **no** en `AuditLog`; no hay un registro de auditoría separado de lecturas del libro. | Pendiente de decidir al integrar (M5): añadir `AuditAction` propio dentro de la misma transacción si se quiere trazabilidad administrativa. |
| H-6 | La «información mínima para respetar la baja» tras anonimizar un contacto **no está resuelta** (el valor del email desaparece al anonimizar la identidad; el libro solo referencia IDs). | Decisión pendiente para la implementación de D-MKT-19 (p. ej. huella del email en una lista de supresión). El libro y las bajas siguen existiendo tras anonimizar. |
| H-7 | `hasEconomicRecords` es siempre `false` en `ContactRetentionService`: los pedidos/liquidaciones no son alcanzables desde el contacto. | El procedimiento futuro debe comprobarlo; el contrato ya lo modela. |
| H-8 | `CHECK` con `sha256(bytea)` exige PostgreSQL ≥ 11; nunca se ejecutó. | QA A1/A3/C6. |
| H-9 | Limitación: no se bloquea `TRUNCATE` del libro (reservado al propietario de la tabla; los scripts destructivos del proyecto ya están vedados al agente). | Sin acción; documentado. |
| H-10 | Diagnósticos del editor sobre tipos Prisma obsoletos (`commercialConsentEvent`, `marketingStaffAccount`, `Table`…): caché del servidor de lenguaje; `tsc --noEmit`, `nx lint` y los builds pasan. | Sin acción. |
| H-11 | Incidencia de herramienta: un `heredoc` con comillas complejas falló y se usó la herramienta de escritura de ficheros. Sin impacto. | — |

Sin hallazgos críticos de seguridad abiertos. No se tocó `auth/`, `common/guards/`, `RolesGuard`, `UserMarketingPreference`, el worker de campañas, `admin-campaigns`, `marketing-preferences` ni migraciones históricas (diff vacío verificado).

## 8. Cobertura de las condiciones de la aprobación
Sin IP/hash de IP/UA/tokens ✔ · texto exacto e inmutable con hash ✔ · sin modificación retroactiva ✔ · preservación de `UserMarketingPreference` y sin backfill ✔ · `LEGACY_UNVERIFIED` no elegible ✔ · audiencia inicial 0 ✔ · pendiente nunca habilita ✔ · sin estados `GRANTED` sin confirmación (`DOUBLE_OPT_IN` rechazado) ✔ · sin endpoints/emails/tokens ✔ · WhatsApp sin elegibilidad ✔ · aislamiento por tenant (FK compuestas + servicio + pruebas) ✔ · identidad del mismo contacto y tenant ✔ · coherencia identidad↔canal ✔ · tenant de usuarios/actores (trigger + servicio) ✔ · idempotencia y orden determinista ✔ · append-only con anonimización posible ✔ · ADMIN/MARKETING/SYSTEM no otorgan ✔ · revocación ≠ supresión ≠ levantamiento ✔ · `GRANTED` no levanta una supresión ni el levantamiento otorga ✔ · MARKETING no modifica el libro ✔ · menores y sin fecha excluidos, 18 no genera consentimiento, edad no persistida ✔ · cuentas suspendidas/eliminadas, MARKETING, SCANNER y staff excluidos ✔ · retención sin ejecución ✔ · escritura doble diferida, sin tocar `PATCH /me`/baja/worker/audiencias ✔.

## 9. Pendientes
- **QA de integración de M2.1:** [`M2_1_QA_STAGING_CHECKLIST.md`](./M2_1_QA_STAGING_CHECKLIST.md) (A1 bloqueante) más los de M1/M1.1/M2.
- **Producto/legal antes de datos reales:** revisión jurídica de D-MKT-19 y del texto de consentimiento; H-5 y H-6.
- **Futuro:** doble opt-in operativo (tokens con hash, endpoints, email), baja para contactos sin cuenta, `List-Unsubscribe`/bounces (campañas Email), M3 (registro 18+, «Completá tu perfil» y reconfirmación), M5 (integración con preferencias, worker y audiencias).
- Independientes (sin cambios): `RolesGuard` fail-open · migración histórica ausente · `vitest` · auditoría de reclamos públicos para SCANNER · tema claro · VPS staging.

## 10. Estado final de Git
Rama `staging`, 5 commits locales de M2.1 sobre `5f9efcf` (`988b87e`, `ba2673d`, `a6386b1`, `e02185e` y el de cierre). **Sin push.** Working tree: solo los 3 cambios preexistentes (`packages/shared/src/benefit-settlement-operations.assert.ts` modificado; `.claude/settings.json.20261130_180329.bak` y `.cursorignore` sin seguimiento); los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`) intactos.
