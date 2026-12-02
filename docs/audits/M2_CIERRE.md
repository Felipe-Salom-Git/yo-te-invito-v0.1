# M2 Marketing — Base centralizada de contactos: cierre de etapa

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, sin deploy, migraciones sin aplicar**, sin `amend`/`rebase`/`reset`).
**Clasificación: CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE** (ver [`M2_QA_STAGING_CHECKLIST.md`](./M2_QA_STAGING_CHECKLIST.md)). Pendiente de la aprobación expresa del usuario. **M2.1 no se ha iniciado.**
Plan aprobado: [`M2_S1_PLAN_CONTACTOS.md`](./M2_S1_PLAN_CONTACTOS.md) · decisiones `DECISIONS.md` D-MKT-13…18 · módulo [`../modules/contacts.md`](../modules/contacts.md) · handoff [`../context/M2_1_HANDOFF.md`](../context/M2_1_HANDOFF.md).

## 1. Resumen
Se creó la base centralizada de contactos de Yo Te Invito como **capa de servicios internos**: tres modelos (`Contact`, `ContactIdentity`, `ContactInteraction`) aislados por tenant e independientes de `User`; un servicio de captura (normalización, deduplicación por email, precedencia de datos, idempotencia, concurrencia, historial acumulativo) y un servicio de vinculación segura con cuentas; utilidades compartidas (email, teléfono E.164, edad) y contratos Zod. **No se expone ningún endpoint ni se conecta ningún flujo existente** (registro, perfiles, Actividades, Rentals); no hay consentimiento, campañas ni backfill.

## 2. Implementación por slice
| Slice | Contenido | Commit |
|---|---|---|
| S1 — Planificación | Lectura completa del contexto, validaciones de partida, plan definitivo y D-MKT-13…18 | `8b417fc` |
| S2 — Modelo | Prisma (3 modelos, 3 enums, índices, FK compuestas), migración aditiva `20261202140000_contact_base` generada con `migrate diff` sin DB + `CHECK` escritos a mano, `test:contact-schema` | `c81d6a7` |
| S3 — Captura | `libphonenumber-js` 1.13.17, utilidades compartidas (edad, email, teléfono), contratos, `ContactsCaptureService`, doble de Prisma con lecturas confirmadas/bloqueos/unicidad/`CHECK`, pruebas | `e96ec75` |
| S4 — Vinculación | `ContactsLinkService` (`syncFromAccount`), módulo Nest, pruebas | `07e47cb` |
| S5 — Auditoría y cierre | Endurecimiento tras la auditoría (reintento ante estado obsoleto), documentación, QA, handoff | commit de cierre (el último de `git log`) |

## 3. Arquitectura definitiva
Igual a la aprobada, con estas precisiones (ver [`../modules/contacts.md`](../modules/contacts.md) para las reglas completas):
- **Sin payload libre:** `ContactInteraction` guarda solo `kind`, `sourceChannel`, entidad de origen, `outcome`, **nombres** de campos aplicados/ignorados, `requestKey`, `payloadHash` y `actorUserId` (se sustituyó el `payload Json?` del borrador por datos estructurados, por la condición de privacidad del usuario).
- **Claves auxiliares no eludibles:** `emailUniqueKey` y `primaryKey` están ligadas por `CHECK` a su identidad (existen exactamente cuando la identidad es un email activo / primaria activa y siempre coinciden con su valor), de modo que no pueden usarse para saltarse la deduplicación ni para tener dos primarias.
- **Anonimización prevista:** `anonymizedAt` en `Contact` e `ContactIdentity`, `payloadHash`/`actorUserId` anulables, `CHECK` que admiten identidades anonimizadas (retiradas, sin formato exigido). No implementada (D5).
- **Coherencia de tenant:** garantizada por FK compuestas para identidades e interacciones; para `linkedUserId` y `actorUserId` por el servicio dentro de la transacción (una FK compuesta bloquearía el borrado físico de usuarios por `admin-deep-delete`) más consultas de integridad en el QA (§C).
- **`SCANNER` y staff** se excluyen por rol **y** por la existencia de `ScannerAccount`/`MarketingStaffAccount`.

## 4. Migración generada
`apps/api/prisma/migrations/20261202140000_contact_base/migration.sql` (205 líneas): 3 `CREATE TYPE`, 3 `CREATE TABLE`, 12 índices, 5 FK, 11 `CHECK`. **100 % aditiva** (verificado por `test:contact-schema`: solo `CREATE`/`ADD CONSTRAINT` sobre tablas nuevas; sin `DROP/UPDATE/INSERT/ALTER TYPE`; sin tocar `User`/`Tenant`). Reversión: borrar las 3 tablas y los 3 enums. **No aplicada a ninguna base; el SQL nunca se ha ejecutado** (riesgo conocido: un error de sintaxis aparecería recién en el QA A1).

## 5. Dependencias
Una sola: **`libphonenumber-js` 1.13.17** (MIT, sin dependencias transitivas, publicada el 2026-11-19), solo en `packages/shared`. La instalación offline no era posible (`ERR_PNPM_NO_OFFLINE_META`); se descargó únicamente ese paquete desde el registro oficial de npm (autorizado). Diff revisado: `packages/shared/package.json` (+12: dependencia exacta, subruta `./phone`, `typesVersions`) y `pnpm-lock.yaml` (+8). Sin cambios en dependencias ajenas ni en la configuración de pnpm. Se expone por la subruta `@yo-te-invito/shared/phone` y **no** por el índice: verificado que el bundle de `web` no la contiene.

## 6. Pruebas y validaciones (todas locales)
| Validación | Resultado |
|---|---|
| `test:contact-schema` (estática: migración aditiva, aislamiento, `CHECK`, sin consentimiento/payload libre) | PASS 59 |
| `test:contact-normalization` (edad, bisiestos y 29-feb, zonas horarias, email, teléfonos AR/internacionales, contratos Zod) | PASS 76 |
| `test:contacts-capture` (Prisma en memoria; colisiones, teléfonos compartidos, idempotencia, contradicciones, tenants, protegidos, atomicidad, 25 intercalados × 4 carreras, estáticas) | PASS 758 |
| `test:contacts-link` (elegibilidad, conflictos, cambio de email, calidad de datos, tenants, atomicidad, 25 intercalados × 3 carreras, estáticas) | PASS 876 |
| Mutaciones de control (capturar sin `restricted`, sin tope de teléfonos, con sobrescritura, sin tenant en el lookup; vincular sin exclusión de roles, sin evidencia de email verificado, sin tenant en el usuario, tomando un contacto ajeno) | las 8 **detectadas** por las pruebas; código restaurado |
| Regresión: marketing-access 73 · staff-admin 159 · consumer-separation 126 · auth-defense 121 · preferences 32 · campaign-domain 29 · campaign-delivery 29 · auth 92 · refresh web+Scanner 43 · caché pública 65 | PASS |
| Builds `shared`, `api`, `web`, `scanner` · `lint` shared/api/scanner · `prisma validate` · `prisma generate` | PASS |
| `web:lint` / `tsc` | FAIL preexistente (`vitest`), no corregido |
| **Pruebas de integración con PostgreSQL / HTTP** | **NO EJECUTADAS** (checklist QA) |

**Límite del doble de Prisma:** modela lecturas confirmadas, escrituras en búfer, bloqueos de fila, unicidad (P2002) y reimplementa los `CHECK`, pero **no es PostgreSQL**: no prueba el SQL real, los planes de ejecución ni el aislamiento de PostgreSQL.

## 7. Hallazgos e incidencias
| # | Hallazgo | Resolución |
|---|---|---|
| H-1 | **Defecto real encontrado por las pruebas de carrera** (vinculación): dos sincronizaciones paralelas de la misma cuenta podían terminar con `CONFLICT` falso porque la segunda veía el contacto ya vinculado a **ella misma** como «de otro usuario». | Corregido (`contacts-link.service.ts`): si el contacto ya está vinculado a la misma cuenta se continúa como sincronización normal. Cubierto por `sync-race` (25 intercalados). |
| H-2 | Estado leído antes de bloquear podía quedar obsoleto (identidad retirada o recodificada por un cambio de email concurrente). | Corregido en la auditoría: tras el bloqueo se revalida y se reintenta (`ContactRetrySignal`, máx. 3). Cubierto por `email-change-race`. |
| H-3 | **Oráculo de enumeración:** `outcome` y `possibleDuplicateContactIds` revelan si un email ya existe. | Sin riesgo hoy (sin endpoints). **Requisito documentado** para los futuros endpoints públicos (uniformar respuestas): `../modules/contacts.md` §Requisitos 2. |
| H-4 | **`requestKey` elegible por el cliente** permite ocupar la clave de otro (DoS de esa petición) y cada captura sin email crea un contacto (crecimiento sin límite). | Sin riesgo hoy. Requisito: clave atada al servidor y rate limit/captcha a cargo del llamador (el limitador actual es en memoria por instancia). |
| H-5 | Los `CHECK` y los índices nunca se ejecutaron contra PostgreSQL. | QA A1–A6 (bloqueante antes de aplicar en producción). |
| H-6 | Un email retirado (por cambio de email de la cuenta) queda libre: otra captura creará un contacto nuevo. Es intencional (no hay fusiones), pero debe verificarse y documentarse al definir la política de retención. | QA B7; M2.1/política D5. |
| H-7 | Diagnósticos del editor sobre tipos Prisma obsoletos (`contact`, `marketingStaffAccount`…): caché del servidor de lenguaje; `nx lint` (compila desde cero) y los builds pasan. | Sin acción. |
| H-8 | El editor reportó varias veces fallos de análisis de `heredoc` en la herramienta de shell al escribir ficheros con comillas; se usaron las herramientas de escritura de ficheros. Un `sed` con barras invertidas dañó un fichero de pruebas, detectado al ejecutar y corregido con edición exacta antes de cualquier commit. | Sin impacto. |

Sin hallazgos críticos de seguridad abiertos. No se tocó `auth/`, `common/guards/`, `RolesGuard`, `UserMarketingPreference`, el worker de campañas, migraciones históricas ni el error de `vitest`.

## 8. Cobertura de las condiciones de la aprobación
Aislamiento por tenant (FK compuestas + servicio + pruebas + QA C) ✔ · vinculación solo en el mismo tenant ✔ · tenant de `actorUserId` validado ✔ · identidades activas/retiradas/primarias coherentes por `CHECK` ✔ · claves nullable no eludibles ✔ · una primaria activa por tipo ✔ · sin reutilización silenciosa de eliminados/anonimizados ✔ · verificadas vs no verificadas diferenciadas ✔ · evidencia de titularidad exigida para vincular ✔ · sin sobrescritura de datos de cuenta por capturas anónimas ✔ · identidades anónimas no se asocian a cuentas verificadas ✔ · exclusión de MARKETING, `MarketingStaffAccount` y SCANNER ✔ · sin consentimiento, audiencias comerciales, `UserMarketingPreference` ni worker ✔ · sin backfill ✔ · sin payloads arbitrarios ✔ · anonimización futura prevista ✔ · fecha de nacimiento como fecha de calendario nullable, edad calculada (no persistida), 29-feb → 1 de marzo documentado ✔.

## 9. Pendientes de QA y de producto
- **QA de integración de M2:** [`M2_QA_STAGING_CHECKLIST.md`](./M2_QA_STAGING_CHECKLIST.md) (A1 aplicar la migración es bloqueante) y los de M1/M1.1 (`M1_QA_STAGING_CHECKLIST.md` §B).
- **Antes de captar datos reales:** política de retención/anonimización/supresión aprobada (D5), edad mínima y elegibilidad de menores (D3), y los requisitos H-3/H-4.
- Independientes (sin cambios): `RolesGuard` fail-open · migración histórica ausente · `vitest` · auditoría de reclamos públicos para SCANNER · tema claro · VPS staging.

## 10. Estado final de Git
Rama `staging`, 5 commits locales de M2 sobre `70b6cdc` (`8b417fc`, `c81d6a7`, `e96ec75`, `07e47cb` y el de cierre). **Sin push.** Working tree: solo los 3 cambios preexistentes (`packages/shared/src/benefit-settlement-operations.assert.ts` modificado; `.claude/settings.json.20261130_180329.bak` y `.cursorignore` sin seguimiento); los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`) intactos.
