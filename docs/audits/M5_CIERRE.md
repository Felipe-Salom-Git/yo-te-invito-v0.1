# M5 — Campañas Email: informe de cierre consolidado

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones, envíos reales, servicios remotos ni producción**). Estado: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; ENVÍO REAL DESHABILITADO**. Plan: [`M5_S1_PLAN.md`](./M5_S1_PLAN.md) · decisiones `DECISIONS.md` D-MKT-39…47 · QA [`M5_QA_STAGING_CHECKLIST.md`](./M5_QA_STAGING_CHECKLIST.md) · handoff [`../context/M5_1_HANDOFF.md`](../context/M5_1_HANDOFF.md) · módulos [`marketing-campaigns`](../modules/marketing-campaigns.md), [`rate-limiter`](../modules/rate-limiter.md). Etiquetas: **PASS** (ejecutado) · **NO EJECUTADO** (requiere PostgreSQL/Redis/SMTP/HTTP/navegador) · **NV** (no verificado).

## 1. Implementación por slice
| Slice | Entregado | Commit |
|---|---|---|
| **S1** Plan | Plan definitivo, schema exacto, D-MKT-39…47 | `08394c1` |
| **S2** Limitadores | `RateLimiterService` Redis (Lua atómico, reloj de Redis, reserva/liberación, **falla cerrado**), reglas centralizadas, migración de listado, ficha, estadísticas, segmentos y cuota de destinatarios de M4 | `00ea449` |
| **S3** Dominio | Schema + migración `20261202180000_marketing_campaigns` (sin aplicar), contratos Zod de bloques/ciclo/reintentos, plantillas versionadas inmutables, remitentes autorizados por el servidor, borradores, confirmación explícita, cancelar/detener, duplicar, bloque `PUBLICATION`, renderizador seguro, permisos MARKETING/ADMIN en los servicios | `dd5c462` |
| **S4** Audiencias y bajas | Materialización desde filtros congelados, reevaluación antes de cada intento, token de baja derivado (solo hash), `List-Unsubscribe`/`-Post`, clasificación SMTP, aislamiento del motor heredado | `14e8e1b` |
| **S5** Motor | Despachador único, reconciliador, reintentos y resultados inciertos, cancelación, reenvío manual, métricas, motor BullMQ, comprobación de cableado DI | `f41dd99` |
| Cierre | Este informe, QA, handoff, STATUS/BACKLOG/INDEX/SCRIPTS | commit documental final (`git log --oneline 21efaf1..HEAD`) |

## 2. Arquitectura definitiva
`Web → ApiRepository → Controllers (Zod estricto, JwtOrDevAuthGuard + MarketingGuard) → Services → Prisma` con un único camino de envío:

`CampaignConfirmationService` (confirma y congela) → `CampaignRunnerService` (reconciliador) → `CampaignAudienceService` (materializa) → cola BullMQ → `CampaignDispatcherService` (**único punto que habla con el proveedor**).

- **Compuertas (todas cerradas por defecto):** `MARKETING_EMAIL_SENDING_ENABLED`, presupuesto diario ≥ 1, lista de remitentes del servidor, `MARKETING_UNSUBSCRIBE_SECRET` (≥ 32) y `API_PUBLIC_URL` (https). Cerradas ⇒ no se confirma, no se inicia, no se encola, no se envía, no se reintenta ni se reenvía (probado en cada camino).
- **Sin Redis no hay motor ni camino alternativo:** el motor no arranca y el limitador bloquea lo sensible (503).
- **Una sola fuente de consentimiento:** `CommercialConsentEvent` vía `CommercialEligibilityService`; el motor nuevo no lee `UserMarketingPreference` ni `emailOptIn` (escaneo estático).
- **Contenido inmutable:** contenido, filtros, remitente y tarjetas `PUBLICATION` se congelan con hash al confirmar; se verifica la integridad antes de ejecutar.
- **Sin bloqueos durante SMTP:** una transacción corta (bloqueo de la fila `Contact` → reevaluación → reclamo) y el SMTP fuera de ella (probado).

## 3. Migración (sin aplicar, generada sin base de datos)
`apps/api/prisma/migrations/20261202180000_marketing_campaigns/migration.sql` (388 líneas): 4 enums, 15 valores de `AuditAction`, 5 tablas (`MarketingEmailTemplate`, `…Version`, `MarketingSender`, `MarketingCampaign`, `MarketingCampaignRecipient`) con FK compuestas por tenant, CHECK (coherencia estado↔confirmación, hashes, contadores, límites) y 3 triggers (versiones inmutables, contenido congelado inmutable y sin volver a borrador tras iniciar, destinatario con claves inmutables y `SENT` terminal). `prisma migrate diff` datamodel→datamodel; CHECK/triggers escritos a mano. `prisma validate` PASS. **Es la única migración de M5**; no se tocaron migraciones históricas. **Los CHECK y triggers nunca se ejecutaron contra PostgreSQL** (reimplementados en el doble de pruebas).

## 4. Matriz de permisos (D-MKT-39)
| Acción | MARKETING | ADMIN |
|---|---|---|
| Crear, editar (propias), duplicar, confirmar, programar, cancelar, reabrir, archivar, solicitar reenvíos | Solo **propias** | **No** (`FORBIDDEN_ROLE` en el servicio, también por llamada directa) |
| Plantillas | Crea/edita/archiva las propias; usa todas | Lee |
| Consultar campañas, resultados, destinatarios enmascarados | Todo el tenant | Todo el tenant |
| Detener (`stop`) | No | Sí (programadas o en curso; auditado como acción ADMIN) |
| Remitentes | Elige uno activo y autorizado | Crea/edita (solo direcciones de la lista del servidor) |
| Proveedor, límites globales, consentimientos, supresiones | No | Proveedor/límites: operador; resto por sus canales ya existentes |
Otro tenant: `NOT_FOUND` uniforme. `ADMIN` no se convierte en `MARKETING`.

## 5. Ciclo de vida
`DRAFT → SCHEDULED → PREPARING → SENDING → COMPLETED | PARTIAL | FAILED`; `CANCELLED` (desde borrador, programada, o solicitud durante la ejecución); `SCHEDULE_MISSED` (gracia de **30 min**, o compuerta/remitente/publicación/integridad que impiden iniciar: se revisa con `reopen` y se reprograma); `archivedAt`. La confirmación (quién, cuándo, versión vista, hashes) lleva `DRAFT → SCHEDULED`; editar asunto, contenido, remitente, filtros o zona horaria de una campaña confirmada la devuelve a `DRAFT` e invalida la confirmación (renombrar no). El estado terminal de una campaña es el resultado de su ejecución original; los reenvíos posteriores se ven en las métricas en vivo.

## 6. Política de reintentos (D-MKT-42)
Defaults conservadores y configurables dentro de límites (valores fuera de rango vuelven al default): 3 intentos, espera inicial 300 s, factor 4, tope 6 h, plazo de entrega 48 h desde la programación.
| Resultado | Estado | Reintento |
|---|---|---|
| Aceptado por SMTP | `SENT` | **Nunca** |
| Rechazo permanente confirmado del destinatario (550/551/553 a `RCPT TO` sobre el buzón) | `FAILED` + supresión `HARD_BOUNCE` (actor `SYSTEM`) | No |
| Temporal / conexión (nada se entregó) | `PENDING` con `nextAttemptAt` | Sí, con backoff, hasta el tope |
| Autenticación, configuración, política/reputación (554), cuota | `PENDING` → `FAILED` al agotar | Acotado; **jamás** supresión |
| Tiempo de espera, excepción, error desconocido, reclamo vencido (worker caído) | `UNCERTAIN` (+ `nextAttemptAt`) | Sí; agotado queda `UNCERTAIN`, **nunca** `FAILED` |
Se registran intentos, último intento, próximo intento, resultado conocido, `providerMessageId`, motivo estructurado; `Message-ID` estable por destinatario (no se asume deduplicación). Un destinatario `UNCERTAIN` sin `nextAttemptAt` no se vuelve a intentar solo (solo reenvío manual).

## 7. Seguridad del reenvío manual (D-MKT-43)
Solo `FAILED`/`UNCERTAIN` agotados (nunca aceptados, rechazos permanentes, bajas ni reintentos en curso); máximo 50 por solicitud, 2 por destinatario y max(10, 10 %) por campaña; confirmación explícita con advertencia de duplicados; `requestKey` idempotente (repetición = sin cambios); actualización optimista por destinatario (dos solicitudes concurrentes no lo encolan dos veces); límite Redis; auditoría sin datos personales. Después **sigue el mismo camino que cualquier intento**: compuertas, presupuesto diario, reevaluación completa de elegibilidad, supresiones y bajas. No reactiva contactos inelegibles.

## 8. Transición del motor anterior (D-MKT-41)
`AdminCampaign`/`AdminCampaignDelivery` se conservan como historial (sin backfill ni cambios retroactivos; visibles para ADMIN). El motor heredado queda **cerrado por defecto** (`LEGACY_CAMPAIGN_ENGINE_ENABLED` debe ser `true` **y** `MARKETING_EMAIL_SENDING_ENABLED` distinto de `true`): nunca conviven; se comprueba al pedir el envío y en **cada entrega** (jobs antiguos en Redis → `SKIPPED` con motivo, sin enviar). Los enlaces de baja históricos siguen funcionando (la ruta pública prueba primero el token heredado y luego el de destinatario). Correos transaccionales: sin cambios (los campos añadidos a `SendEmailOptions`/resultado son aditivos y `retryable` conserva su significado). Pendiente (M5.1): retirar la interfaz heredada de creación y la sección «Comunicaciones» de `/me/account`; el `PATCH` de preferencias sigue permitiendo opt-in heredado, que **no** concede nada al motor nuevo.

## 9. Pruebas y validaciones
Todas las pruebas son **unitarias** (Prisma en memoria con triggers/CHECK/bloqueos de fila reimplementados, limitador en memoria, proveedor y cola simulados). **Ninguna ejecutó PostgreSQL, Redis, SMTP, HTTP ni un navegador y no deben presentarse como evidencia de esos servicios.**
| Validación | Resultado |
|---|---|
| `shared` build; `prisma validate`; `prisma generate` | PASS |
| `test:rate-limiter` (57), `test:marketing-campaign-shared` (61), `test:marketing-campaigns` (122), `test:marketing-campaign-audience` (97), `test:marketing-campaign-engine` (116), `test:marketing-campaigns-di` (112 parámetros, sobre `dist`) | PASS |
| Regresión M1–M4: `marketing-shared`, `eligibility-batch`, `marketing-contacts`, `contacts-static`, `marketing-segments`, `consent-service/eligibility/schema`, `contact-schema/normalization`, `contacts-capture/link`, `marketing-preferences`, `m3-consent/register/contact-sync`, `marketing-access`, `staff-admin`, `consumer-separation`, `auth-defense`, `admin-campaign-domain/delivery`, `v34-e32-auth-unit`, `web-e32-auth-refresh`, `web-public-freshness`, `web-marketing-contacts/portal` | PASS (33/33 en la última pasada) |
| `nx run shared:lint`, `api:lint`, `scanner:lint`; builds `shared`, `api`, `web`, `scanner`; `tsc` de los scripts nuevos | PASS |
| `web:lint` | **FAIL preexistente** (`vitest` no instalado en `lib/categories/subcategoryRailThreshold.test.ts`); no se corrigió |
| `tsc -p tsconfig.scripts.json` | **FAIL preexistente**: error de sintaxis en `scripts/smoke-user-portal.ts(635)` (commit `47da109`, ajeno a M5); impide el typecheck global de scripts. Los scripts de M5 se comprobaron con un tsconfig acotado |
| Migración, CHECK, triggers, Lua, BullMQ, SMTP real (incl. `List-Unsubscribe`), DKIM/SPF/DMARC, HTTP, navegador, arranque real de la API, concurrencia real (bloqueos de fila), rendimiento con 5.000 destinatarios | **NO EJECUTADO** (`M5_QA_STAGING_CHECKLIST.md`) |
Los 2 guardianes estáticos de M2.1/M3 (`consent-service`, `consent-eligibility`, «nadie consume el evaluador») se actualizaron para admitir **solo** al motor de campañas de M5 como consumidor previsto (D-MKT-24, D-MKT-47).

## 10. Hallazgos
Corregidos durante la etapa (con prueba):
- **H-1 (crítico, arranque):** `MarketingQuota` tenía parámetros con valor por defecto de tipo interfaz; Nest no los habría podido inyectar y **la API no habría arrancado**. Lo detectó la comprobación estática de cableado (`test:marketing-campaigns-di`, que lee los metadatos del código compilado porque `tsx` no los emite). Corregido con `@Optional()`.
- **H-2 (reintentos):** el despachador reintentaba solo a un `UNCERTAIN` agotado (sin `nextAttemptAt`). Ahora todo trabajo pendiente exige fecha de vencimiento.
- **H-3 (doble de pruebas):** `updateMany` no emulaba el bloqueo de fila de PostgreSQL (dos reconciliadores arrancaban la misma campaña). Se añadió el bloqueo y la reevaluación del `WHERE`; sigue sin verificarse en PostgreSQL real.
Abiertos:
- **H-4:** `LEGACY_CAMPAIGN_ENGINE_ENABLED` cambia el comportamiento previo del motor heredado (antes abierto): ahora cerrado por defecto, según D-MKT-41; el operador debe saberlo antes de desplegar.
- **H-5:** SPF/DKIM/DMARC, soporte real del proveedor para `List-Unsubscribe-Post`, límites de DonWeb y rebotes asíncronos/quejas: **NV / no observables con SMTP**; solo se usa el rechazo síncrono de destinatario.
- **H-6:** el límite de 5.000 y el cálculo de coincidencias dependen del rendimiento real de PostgreSQL (H-4/H-5 de M4 siguen abiertos).
- **H-7:** «Locales gastronómicos» no es un tipo de publicación soportado por el dominio actual (se reutilizan descuentos, cupones de actividad, eventos y excursiones); no se inventó.
- **H-8:** el archivo de pruebas del motor supera 400 líneas (excepción solo de pruebas).
- **H-9:** una indisponibilidad de Redis hace que `POST /public/marketing/unsubscribe` use una ventana local por instancia solo contra inundación de tokens inválidos; una baja válida nunca se limita.

## 11. Pendientes
QA de integración de M1–M5 (migraciones solo por el operador con `migrate deploy`), configuración del operador (variables del `.env.example`), revisión jurídica (consentimiento, retención, lo que ve Marketing de contactos sin consentimiento), verificación SMTP/DNS, medición de rendimiento, retiro de la interfaz heredada y de «Comunicaciones» (M5.1), exportación (sin aprobar), doble opt-in para contactos sin cuenta, WhatsApp (M6), métricas avanzadas y entregabilidad (M7).

## 12. Estado final de Git
Rama `staging`, sin push. Commits de M5 (más antiguo a más reciente): `08394c1`, `00ea449`, `dd5c462`, `14e8e1b`, `f41dd99` y el commit documental de cierre. Sin cambios propios sin confirmar. Ajenos preservados: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes; `benefit-settlement-operations.assert.ts` sigue siendo solo una diferencia CRLF en disco (no listado por Git).
