# M8‑S2 — Informe de integridad de migraciones y de respaldo/restauración

Fecha: 2026‑12‑03 · Entorno: Docker local aislado (`docker/m8/`; PostgreSQL 16.13, Redis 7.4.12, Mailpit 1.27.0) · Referencia **provisional** `5c854f9` (116 migraciones) · HEAD `75a892a`+S1. Todo con datos ficticios; sin acceso a producción. **No extrapolable a producción**: volumen de pruebas ≈ 546 filas.

## 1. Escenario A — base nueva (`yti_m8_test_fresh`)
| Comprobación | Resultado |
|---|---|
| `prisma migrate deploy` (124 migraciones) | **PASS** (≈4 s, sin errores) |
| Segundo `migrate deploy` | **PASS**: «No pending migrations»; no reaplica |
| `migrate status` | **PASS**: «Database schema is up to date» (124/124, 0 con `finished_at` nulo o revertidas) |
| Estructura resultante | 103 tablas, 93 enums, 11 triggers, 43 CHECK, 298 FK, 501 índices; 0 restricciones sin validar |
| `Role` contiene `MARKETING` | PASS |
| Diferencia schema esperado vs resultante (`migrate diff --from-url --to-schema-datamodel`) | **84 líneas de deriva, TODAS en objetos preexistentes** (0 de Marketing); ver §5 hallazgo H‑25 |
| No se usó `db push` | PASS |

## 2. Escenario B — actualización de una base existente (`yti_m8_test_upgrade`)
1. Schema y migraciones **exactos de `5c854f9`** (`git archive`) → 116 migraciones aplicadas con `migrate deploy`; 86 tablas de datos.
2. Datos: sembrador determinista guiado por el DMMF del **schema anterior** (cliente generado aparte; el del repositorio no se tocó): **546 filas en 85/86 tablas**, 3 tenants, ids explícitos, relaciones opcionales vacías en filas alternas (casos límite). La tabla `ReviewDisputeRequest` queda vacía (CHECK XOR de propietario que el generador no satisface). Limitación: estructuralmente representativos, **no** coherentes contablemente (p. ej. pagos que no suman órdenes); la coherencia de negocio se ejercita por HTTP en S3.
3. **Inventario previo**: huella `md5` por tabla (todas las columnas, filas ordenadas) de 86 tablas + conteos + 95 sumas de columnas numéricas (importes, cantidades) + manifiesto estructural (2.031 elementos). Reproducible: dos pasadas idénticas.
4. **Respaldo previo**: `pg_dump -Fc` (≈197 KB, 941 entradas de catálogo).
5. **Aplicación de las 8 migraciones** (`migrate deploy`, exit 0, 0 advertencias):

| # | Migración | Duración |
|---|---|---|
| 1 | `20261202120000_marketing_role` | 10 ms |
| 2 | `20261202130000_marketing_staff_account` | 25 ms |
| 3 | `20261202140000_contact_base` | 67 ms |
| 4 | `20261202150000_commercial_consent_ledger` | 56 ms |
| 5 | `20261202160000_m3_consumer_onboarding` | 44 ms |
| 6 | `20261202170000_marketing_segments` | 31 ms |
| 7 | `20261202180000_marketing_campaigns` | 108 ms |
| 8 | `20261203100000_marketing_external_contacts` | 70 ms |

Cada una se aplicó en una sola transacción (1 paso aplicado); los `ALTER TYPE … ADD VALUE` (`Role`, `AuditAction`, `ContactDataTrust`…) no se usan en CHECK/triggers de la misma migración (si no, habrían fallado). Bloqueos: no hay observación significativa a este volumen; **el impacto de bloqueo en producción no está demostrado**: las migraciones son aditivas (tablas nuevas) salvo los `ADD VALUE` de enums, que son rápidos pero requieren un bloqueo breve del catálogo.

6. **Comparación posterior** (mismas consultas del inventario previo):
| Comprobación | Resultado |
|---|---|
| Filas y contenido de las 86 tablas preexistentes | **PASS** — huellas idénticas |
| Sumas numéricas (95 columnas: importes, cantidades) | **PASS** — idénticas |
| Columnas nuevas en tablas preexistentes | **Ninguna** |
| Restricciones, índices y triggers preexistentes | **Sin cambios** (no hay triggers previos) |
| Cambios esperados en objetos preexistentes | Solo enums `Role` (+`MARKETING`) y `AuditAction` (valores de Marketing) |
| Objetos nuevos | 286 columnas, 91 restricciones, 23 enums, 11 funciones, 82 índices, 11 triggers |
| **Equivalencia de caminos** | **PASS**: la estructura de la base actualizada es **idéntica** a la de la base nueva (2.533 elementos) |
| Deriva `migrate diff` antes y después de Marketing | **idéntica** (84 líneas) ⇒ Marketing no introduce deriva |

7. **Compatibilidad del código anterior** (M8‑MIG‑7): el cliente Prisma de `5c854f9` lee **86/86 modelos** y escribe `User` sobre el schema migrado. **Limitación:** no se arrancó la aplicación anterior completa (requeriría compilar `5c854f9` con sus dependencias); queda **NO EJECUTADO** como arranque real. Revertir el código no revierte la migración: ver §4.

## 3. Restricciones, triggers y FK por SQL directo (63 casos)
Script `docker/m8/sql/db-constraints-test.sql`, transacción revertida. **63/63 conformes** y se verificó que cada rechazo procede de la restricción prevista (no de un error de sintaxis): CHECK de `Contact`/`ContactIdentity`/`ContactInteraction`, unicidades (email activo por tenant, primaria por contacto, nombre de segmento activo), FK compuestas por tenant, `Restrict`, triggers del libro (actor ADMIN real del tenant, `ACCOUNT_SESSION` solo con cuenta de consumidor, `streamSeq` creciente, sin `GRANTED` con supresión en vigor), **append‑only** (UPDATE/DELETE rechazados; anonimización permitida e irreversible), `ConsentTextVersion` inmutable con hash `sha256`, `MarketingSegment` (CHECK, tenant, creador del tenant, `tenantId` inmutable).
- **H‑12 (SQL): PASS** — un `REVOKED` con `actorType=SUBJECT`, sin `userId` ni `actorUserId`, sin prueba, canal EMAIL, origen `UNSUBSCRIBE_TOKEN` es aceptado por el CHECK `actor_rules` y por el trigger `before_insert` (caso `DB-10.01`).
- Cobertura **no** ejecutada por SQL directo (se ejercitará por las rutas HTTP en S3/S4): triggers de `MarketingCampaign`, `MarketingCampaignRecipient`, `MarketingEmailTemplateVersion`, `ContactImport`, `ContactConfirmationRequest`, `PendingConsentIntent`, `GoogleOnboardingTicket`.

## 4. Respaldo, restauración y recuperación
| Paso | Resultado |
|---|---|
| `pg_dump -Fc` de la base de referencia previa a Marketing | **PASS** |
| `pg_restore` en una base independiente (`yti_m8_test_restore`) | **PASS** (exit 0) |
| Huellas de 86 tablas, sumas y manifiesto estructural de la restaurada | **PASS** — idénticos al inventario previo |
| `migrate deploy` sobre la restaurada | **PASS** — aplica las 8; `status` al día |
| Procedimiento | `pg_dump -Fc` previo → `pg_restore` en base vacía distinta → verificar huellas → recién entonces decidir |

**Tres vías de recuperación (no equivalentes):**
1. *Rollback del código*: devuelve la aplicación a la versión anterior; **no** revierte las migraciones. Es viable porque las 8 migraciones son aditivas y el cliente anterior sigue funcionando (§2.7), pero solo mientras no haya escrituras que el código anterior no entienda.
2. *Restauración de la base* (backup previo): vuelve al estado exacto previo a migrar y **pierde todas las escrituras posteriores al respaldo** (órdenes, pagos, tickets, altas, bajas de consentimiento).
3. *Corrección hacia adelante*: migración aditiva que arregla el defecto sin perder datos; preferible si ya hubo escrituras.

**Minimizar la pérdida de escrituras (recomendación para M9):** ventana de mantenimiento anunciada; poner la API en modo solo lectura o detenerla (y los workers) antes del backup; backup → migrar → verificar → reabrir; conservar el backup hasta cerrar el QA; **no restaurar** una vez reabierto el tráfico salvo emergencia documentada y con aceptación expresa de la pérdida. No se realizó ningún respaldo ni restauración de producción.

## 5. Hallazgos de S2 (detalle en `M8_HALLAZGOS.md`)
- **H‑24 (P1, corregido):** borrar un `User` con un `GRANTED`/`ACCOUNT_SESSION` fallaba en PostgreSQL real.
- **H‑25 (P2, preexistente, sin migración):** deriva entre `schema.prisma` y las migraciones en objetos no Marketing.
