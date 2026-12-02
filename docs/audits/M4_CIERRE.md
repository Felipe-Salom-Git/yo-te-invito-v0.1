# M4 — CRM, contactos y segmentación: informe de cierre

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones ni acceso a producción**). Estado: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN Y RENDIMIENTO PENDIENTES**. Plan: [`M4_S1_PLAN.md`](./M4_S1_PLAN.md). Decisiones: `DECISIONS.md` D-MKT-32…38. QA: [`M4_QA_STAGING_CHECKLIST.md`](./M4_QA_STAGING_CHECKLIST.md). Handoff: [`../context/M5_HANDOFF.md`](../context/M5_HANDOFF.md). Módulo: [`../modules/marketing-contacts.md`](../modules/marketing-contacts.md). Etiquetas: **PASS** (ejecutado) · **NO EJECUTADO** (requiere PostgreSQL/HTTP/navegador) · **NV** (no verificado).

## 1. Implementación por slice
| Slice | Entregado | Commit |
|---|---|---|
| **S1** Arquitectura y decisiones | Plan definitivo, D-MKT-32…38, erratum de `test:web-e32-auth-refresh` (el script existe en `apps/api`; el «no existe» del primer informe fue un error de invocación con `--filter web`), `prisma generate` | `6760e65` |
| **S2** Backend de consulta | Migración `20261202170000_marketing_segments` (sin aplicar); contratos en `packages/shared/src/marketing/`; módulo `marketing-contacts`: `ContactEligibilityBatchService`, `MarketingContactsService` (listado, ficha, historial), `MarketingAudit`, controlador de solo lectura; dobles de prueba y 4 scripts | `316159a` |
| **S3** CRM visual | `/marketing/contactos` y `/marketing/contactos/[id]`: filtros combinables con estado en la URL, estados de carga/vacío/error/«cálculo no completado», ficha con consentimiento y motivos por canal, responsive; navegación activa | `227233a` |
| **S4** Segmentación y dashboard | Segmentos compartidos dinámicos (CRUD, permisos, auditoría transaccional, baja lógica, vista previa), vista de destinatarios (cuota + auditoría), `GET /stats`, dashboard con indicadores reales, `/marketing/segmentos` y `/marketing/destinatarios` | `2779246` |
| **S5** Auditoría y cierre | Endurecimientos H-1…H-3, regresión completa, QA checklist, este informe, handoff de M5, STATUS/BACKLOG/INDEX | `70db917` |

## 2. Arquitectura definitiva
`Next.js → ApiRepository → MarketingContactsController / MarketingSegmentsController (Zod estricto, JwtOrDevAuthGuard + MarketingGuard) → Services → Prisma → PostgreSQL`.
- **Solo lectura sobre contactos:** ninguna escritura sobre `Contact`, `ContactIdentity`, `ContactInteraction`, libro de consentimientos, preferencias ni usuarios (escaneo estático en `test:marketing-contacts-static` + pruebas de que las lecturas no cambian ninguna tabla). Las únicas escrituras de M4 son `MarketingSegment` y `AuditLog`.
- **Elegibilidad:** `ContactEligibilityBatchService` arma los mismos hechos que `CommercialEligibilityService` (sin modificarlo) y usa las mismas funciones puras; ocho consultas por lote de 1.000 ids y canal, **independientes del tamaño de página** (probado). Sin tabla de elegibilidad ni segunda fuente de verdad.
- **Dos caminos de consulta:** filtros SQL (nombre, ciudad, cuenta, incorporación, edad por cotas de `birthDate`, verificación, email/teléfono por prefijo) con `count` + `skip/take`; y camino de **candidatos** (consentimiento, elegibilidad, cumpleaños, fuente, última interacción) con precondiciones SQL solo **necesarias** (`GRANTED`/`REVOKED`/`SUPPRESSED`; los filtros negativos no la usan) y tope duro de **5.000**: por encima, `calculation.complete=false`, `total=null`, sin lista ni cero.
- **Privacidad:** listado enmascarado en backend (`j***@dominio.com`, `+•••4567`); datos completos solo en la ficha; ficha, historial y destinatarios se **auditan antes de entregar**; `Cache-Control: private, no-store` en todas las rutas; cachés del cliente con clave por usuario.
- **Segmentos:** solo filtros JSON versionados y estrictos (sin email/teléfono, sin vacío); `createdByUserId` `SET NULL` con instantánea de rol y nombre; baja lógica que libera el nombre; alta/edición/baja y su auditoría en una transacción.

## 3. Migración generada (sin aplicar)
`apps/api/prisma/migrations/20261202170000_marketing_segments/migration.sql` (120 líneas): `CREATE TYPE "MarketingSegmentVisibility"`; 6 `ALTER TYPE "AuditAction" ADD VALUE` (`MARKETING_CONTACT_VIEWED`, `…_HISTORY_VIEWED`, `MARKETING_RECIPIENTS_VIEWED`, `MARKETING_SEGMENT_CREATED/UPDATED/DELETED`); `CREATE TABLE "MarketingSegment"` (+4 índices, único `(tenantId, activeNameKey)`, FK a `Tenant` RESTRICT y 3 a `User` SET NULL); `CHECK "MarketingSegment_rules_check"`; trigger `marketing_segment_guard` (tenant de los usuarios, `tenantId` inmutable). Generada con `prisma migrate diff` datamodel→datamodel **sin base de datos**; CHECK/trigger escritos a mano. `prisma validate` y `prisma generate` PASS. **Ningún índice nuevo sobre `Contact`**: sin PostgreSQL no hay evidencia que lo justifique (candidatos en la checklist E).

## 4. Matriz de permisos
| Dato / acción | MARKETING | ADMIN | Otros roles | Otro tenant |
|---|---|---|---|---|
| Listado (nombre, ciudad, edad, origen, estados; email/teléfono enmascarados) | Sí | Sí | 401/403 | 404 / no aparece |
| Ficha, identidades, historial (datos completos) | Sí, **auditado** | Sí, **auditado** | 401/403 | 404 |
| Estado de consentimiento y motivos | Solo lectura | Solo lectura | — | — |
| Segmentos: ver, usar, vista previa | Todos los del tenant | Todos | — | 404 |
| Segmentos: crear | Sí | Sí | — | — |
| Segmentos: editar / eliminar (lógico) | Solo los que creó | Cualquiera del tenant | — | 404 |
| Destinatarios elegibles (vista) | Sí, auditado, con cuota | Sí, auditado, con cuota | — | 404 |
| Indicadores del dashboard | Sí | Sí | — | Solo su tenant |
| Exportar, descargar, enviar | **No** | **No** | — | — |
| Editar datos personales, otorgar o revertir consentimientos, levantar supresiones, eliminar contactos, datos económicos | **No** | **No** (sin nuevas capacidades en M4) | — | — |

## 5. Pruebas y validaciones
Todas las pruebas son **unitarias** (Prisma en memoria, mocks o escaneo de fuentes). **Ninguna ejecutó PostgreSQL, HTTP ni un navegador.**
| Validación | Resultado |
|---|---|
| `pnpm --filter shared run build`; `prisma validate`; `prisma generate` | PASS |
| `test:marketing-shared` (40 aserciones: máscaras, 5.000+ casos de cotas de edad contra `calculateAge`, filtros, paginación, segmentos) | PASS |
| `test:marketing-eligibility-batch` (matriz de escenarios + 3 historiales aleatorios reproducibles; **390 evaluaciones idénticas** entre el evaluador individual y el de lotes; 300 contactos cuestan las mismas consultas que 5) | PASS |
| `test:marketing-contacts` (64: aislamiento, máscaras, filtros incl. negativos, paginación sin repetir, presupuesto de consultas, tope de 5.000, ficha/historial auditados, auditoría fallida = sin datos, solo lectura) | PASS |
| `test:marketing-segments` (70: permisos, tenant, auditoría transaccional, baja lógica, ciclo de vida del creador, vista previa dinámica, cuotas, indicadores) | PASS |
| `test:marketing-contacts-static` (87: guards, solo GET en contactos, sin escrituras ni SQL crudo ni exportación, `no-store`, forma de la migración) | PASS |
| `test:web-marketing-contacts` (96) y `test:web-marketing-portal` (318) | PASS |
| Regresión completa: M1–M3 (`m3-register`, `m3-contact-sync`, `m3-consent`, `consent-schema`, `consent-service`, `consent-eligibility`, `contact-schema`, `contact-normalization`, `contacts-capture`, `contacts-link`, `marketing-access`, `marketing-staff-admin`, `marketing-consumer-separation`, `marketing-auth-defense`, `marketing-preferences`, `admin-campaign-domain`, `admin-campaign-delivery`, `v34-e32-auth-unit`, `web-e32-auth-refresh`, `web-public-freshness`) | PASS (20/20) |
| `nx run shared:lint`, `api:lint`, `scanner:lint`; `tsc --noEmit` de `api` y `web`; builds `shared`, `api`, `web` (incluye `/marketing/contactos`, `/[id]`, `/segmentos`, `/destinatarios`) y `scanner` | PASS |
| `web:lint` | **FAIL preexistente** (`vitest` no instalado en `lib/categories/subcategoryRailThreshold.test.ts`); sin otros errores. No se corrigió, como se indicó |
| Migración, CHECK, trigger, unicidad, `ON DELETE SET NULL`, SQL real de los filtros (`ILIKE`, `startsWith`, `EXISTS`), planes de consulta, índices, tiempos, memoria con 5.000 candidatos, HTTP real con dos tenants, cuotas bajo concurrencia, renderizado y responsive | **NO EJECUTADO** (`M4_QA_STAGING_CHECKLIST.md`) |
| Rendimiento real de PostgreSQL | **NV**: el presupuesto de consultas probado es un conteo de llamadas a Prisma, no una medición |

## 6. Hallazgos e incidencias (auditoría S5)
Corregidos en S5, con prueba:
- **H-1 (privacidad, media):** un segmento podía guardar un filtro por email o teléfono, es decir, un identificador directo compartido con todo el equipo. Ahora el contrato lo rechaza (`segmentFiltersSchema`; `test:marketing-shared`).
- **H-2 (corrección, media):** `GET /marketing/contacts?segmentId=…` ignoraba en silencio el segmento y mostraba «todos» como si fuera el segmento. Ahora responde 400 (el segmento solo se aplica en `/recipients`).
- **H-3 (privacidad, baja):** el middleware por defecto de la API responde `Cache-Control: private, no-cache` (revalida pero puede almacenar). Todas las rutas de M4 fijan `private, no-store` (`test:marketing-contacts-static`).

Corregidos durante la etapa: el escaneo de `test:consent-eligibility` («nada consume el evaluador individual») fallaba por mencionar su nombre en un comentario del servicio de lotes; reformulado sin modificar esa prueba.

Abiertos (no bloquean el cierre local; ver `BACKLOG` Q):
- **H-4 (rendimiento, NV):** `startsWith` genera `LIKE 'x%'`, que con la colación por defecto no usa el índice `(tenantId, type, valueNormalized)`; `name`/`city` usan `ILIKE '%x%'` (recorrido del tenant); la carga de interacciones lee todas las del lote. Medir antes de decidir `text_pattern_ops`, `pg_trgm` (no autorizado) o un índice de interacciones.
- **H-5 (rendimiento, NV):** el camino de candidatos carga hasta 5.000 contactos completos y ejecuta ~8 consultas por lote; `GET /stats` evalúa cinco filtros por petición (limitado a 20/min).
- **H-6 (seguridad, media):** límites de lectura y cuota de destinatarios **en memoria por instancia**: se reinician con la API y no se comparten entre instancias. Necesario un limitador persistente antes de datos reales.
- **H-7 (privacidad, decisión):** Marketing ve nombre, ciudad y edad de contactos **sin consentimiento** (email/teléfono enmascarados). Confirmar con asesoría legal.
- **H-8 (alcance de los datos):** hoy solo existen interacciones de origen `ACCOUNT`; la distribución por fuente es mayormente «sin dato». No existen intereses ni conversiones y no se muestran.
- **H-9 (convención):** `birthMonth` usa el mes almacenado (un 29-feb queda en febrero) mientras «próximos cumpleaños» usa el 1-mar en años no bisiestos (D-MKT-16).
- **H-10 (informativo):** la intención de consentimiento pendiente del registro se muestra en la ficha pero **no** cambia la elegibilidad (igual que el evaluador individual).
- **H-11 (entorno):** el servidor de tipos del IDE muestra errores de Prisma obsoletos tras cada `prisma generate`; `tsc --noEmit` y `nx run api:lint` son la verdad. Las barras invertidas dentro de `heredoc` se alteran en esta herramienta de shell (afectó a scripts auxiliares, no al código entregado).
- **H-12 (Git):** `packages/shared/src/benefit-settlement-operations.assert.ts` (cambio ajeno) difería de `HEAD` solo por saltos de línea CRLF en el disco; tras refrescar el índice Git ya no lo lista como modificado. No se tocó su contenido ni se incluyó en ningún commit. Los 2 stashes y `.claude/settings.json.20261130_180329.bak`/`.cursorignore` siguen intactos.

Decisiones respetadas: ninguna desviación de D-MKT-1…38. No se modificó ningún evaluador, worker, audiencia heredada, texto de consentimiento ni migración histórica; no hay exportación, envío, importación, backfill ni WhatsApp.

## 7. Pendientes
QA de integración y de rendimiento (checklist M4 y las de M1–M3), aplicar migraciones solo por el operador con `migrate deploy`, limitador persistente (H-6), revisión legal (H-7), decisiones de índices/extensiones tras medir (H-4), exportación y audiencia de campaña (M5 con aprobación expresa), paneles de consentimientos y formularios de Actividades/Rentals (fuera de M4).

## 8. Estado final de Git
Rama `staging`, sin push. Commits de M4 (de más antiguo a más reciente): `6760e65` (S1), `316159a` (S2), `227233a` (S3), `2779246` (S4), `70db917` (S5) y un commit documental final con estos hashes (`git log --oneline 9d900da..HEAD`). Sin cambios sin confirmar propios; sin confirmar y ajenos: `.claude/settings.json.20261130_180329.bak` y `.cursorignore` (no versionados). 2 stashes intactos.
