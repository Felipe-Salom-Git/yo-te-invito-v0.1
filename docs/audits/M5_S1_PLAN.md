# M5-S1 — Plan definitivo de campañas Email (arquitectura, decisiones y schema)

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones, envíos reales ni servicios remotos**). Aprobado por el usuario tras el checkpoint de M5-S1 (D1–D5 y ajustes). Decisiones: `DECISIONS.md` D-MKT-39…47. Estado de las verificaciones: **PASS** (ejecutado) · **NO EJECUTADO** (PostgreSQL/Redis/SMTP/HTTP/navegador) · **NV** (no verificado).

## 1. Inventario del motor heredado [código]
`AdminCampaign`/`AdminCampaignDelivery` están atados a contenido de la plataforma y a `userId`; la audiencia y el worker (`CampaignEmailQueueService`) consultan `UserMarketingPreference.emailOptIn`; BullMQ `campaign-emails` (limiter 4/s, concurrencia 2, 3 intentos, backoff 4 s, `jobId` por entrega). **Defecto conocido:** envía por SMTP y luego marca `SENT`; un fallo entre ambos pasos permite duplicar en el reintento. No existen cabeceras `List-Unsubscribe`, estado «programada», rebotes ni quejas. El token de baja heredado se crea solo si `emailOptIn=true`. Los limitadores de M4 son memoria por instancia. `SendEmailOptions` no admite cabeceras; el proveedor SMTP devuelve siempre `SMTP_SEND_FAILED` (reintentable).

Reutilizable: Redis/BullMQ (`ioredis` y `bullmq` ya instalados), `EmailService`, renderer, `CampaignContentService.resolveEligible` (publicaciones), `ContactEligibilityBatchService`, `CommercialEligibilityService`, `ConsentService`/`ConsentOptOutService`, `MarketingAudit`, `MarketingSegment`, `ContactFilters`. A reemplazar: audiencia, lógica de consentimiento del worker, plantilla fija, modelo de entrega por usuario.

## 2. Arquitectura definitiva
`Web → ApiRepository → Controllers (Zod, MarketingGuard + regla de rol en el servicio) → Services → Prisma`, con un worker BullMQ propio (`marketing-campaign-emails`) y un reconciliador.

| Pieza | Función |
|---|---|
| `RateLimiterService` (S2) | Limitador distribuido Redis (Lua atómico sobre sorted sets, reloj de Redis), con reserva/liberación; **falla cerrado** |
| Contratos (`packages/shared/src/marketing-campaigns/`) | Bloques, plantillas, campañas, estados y transiciones puras, política de reintentos, clasificación de resultados |
| Renderizador seguro (api) | Bloques → HTML/texto con escape; sin HTML libre, scripts ni tracking |
| `PublicationResolverService` | Reutiliza `CampaignContentService`; instantánea de tarjetas |
| `MarketingTemplatesService`, `MarketingSendersService`, `MarketingCampaignsService` | CRUD, confirmación, programación, cancelación, duplicación |
| `CampaignAudienceService` (S4) | Congela filtros; materializa destinatarios con la elegibilidad por lotes |
| `CampaignSendGate` / `CampaignDispatcher` (S4–S5) | Elegibilidad individual + reclamo + SMTP fuera de bloqueos |
| `MarketingUnsubscribeService` (S4) | Baja por token por destinatario (hash) |
| Worker + reconciliador (S5) | Ejecución, reintentos, recuperación y cancelación |

Interruptor: `MARKETING_EMAIL_SENDING_ENABLED` (por defecto apagado) + presupuesto diario por tenant (`MARKETING_EMAIL_DAILY_BUDGET`, por defecto 0) + `MARKETING_ALLOWED_SENDER_ADDRESSES` (lista vacía = sin remitentes). Ninguna ruta (inicio, reconciliador, worker, reintento, reenvío, job recuperado, camino sin Redis) envía si el interruptor está apagado.

## 3. Permisos (D1-A)
| Acción | MARKETING | ADMIN |
|---|---|---|
| Crear/editar borradores, plantillas propias; duplicar; seleccionar segmentos; confirmar, programar y ejecutar; cancelar; solicitar reenvíos | Solo **propias** | **No** (403 en el servicio) |
| Consultar campañas, plantillas y resultados del equipo | Sí (lectura) | Sí (lectura) |
| Detener una campaña por motivo operativo o de seguridad | No | Sí (`stop`) |
| Gestionar remitentes autorizados | No | Sí (solo direcciones de la lista del servidor) |
| Proveedor, límites globales, consentimientos, supresiones, empleados | No | Proveedor/límites: operador; empleados y supresiones: ADMIN por sus canales existentes |
La regla «ADMIN no escribe campañas» se aplica **en el servicio**, no solo en el controlador (llamadas directas incluidas). Una cuenta ADMIN no se convierte en MARKETING.

## 4. Ciclo de vida
`DRAFT → SCHEDULED → PREPARING → SENDING → COMPLETED | PARTIAL | FAILED`; `CANCELLED` desde `DRAFT`, `SCHEDULED`, `PREPARING` o `SENDING` (cancelación solicitada); `SCHEDULE_MISSED` si se supera la ventana de gracia (30 min) o el interruptor/presupuesto impide el inicio; `archivedAt` marca el archivado (patrón heredado). La **confirmación** (D1) es un evento (`confirmedAt/By`, hashes, resumen) que lleva `DRAFT → SCHEDULED` (envío inmediato = `scheduledAt` ahora). Editar una campaña `SCHEDULED` la devuelve a `DRAFT` e invalida la confirmación; tras `PREPARING` no se edita. El contenido congelado es inmutable (trigger).

## 5. Audiencia, consentimiento y bajas
Segmento o filtros propios (`ContactFilters`) → al confirmar se guarda la instantánea de filtros, la referencia y la versión del segmento y los hashes; los destinatarios se materializan al iniciar. Cada destinatario se vincula a la **identidad concreta** (`identityId` + huella); un cambio de dirección lo invalida (`IDENTITY_CHANGED`). Elegibilidad reevaluada antes de **cada** intento. Audiencia real = contactos con cuenta vinculada y `GRANTED` (sin doble opt-in operativo). El motor nuevo **ignora** `emailOptIn`.
Baja: token = `HMAC-SHA256(MARKETING_UNSUBSCRIBE_SECRET, recipientId)` (64 hex; recomputable en cada reintento, **no se guarda en crudo**); se almacena `sha256(token)` (único). La ruta pública existente prueba primero el token heredado y luego el nuevo; la baja nueva pasa por `ConsentOptOutService` (D-MKT-28/31). `List-Unsubscribe` (https) y `List-Unsubscribe-Post: List-Unsubscribe=One-Click`. **Ventana residual:** una baja confirmada después de la reevaluación y antes de la aceptación SMTP no puede evitarse (duración del envío); el siguiente intento la respeta. Sin bloqueos de PostgreSQL durante SMTP.

## 6. Reintentos y resultados inciertos (D3-B)
Aceptado por SMTP → `SENT`, jamás se reintenta. Error temporal, interrupción o resultado incierto sin evidencia de aceptación → `PENDING` con `nextAttemptAt` (backoff exponencial, máx. `MARKETING_EMAIL_MAX_ATTEMPTS`, por defecto 3; base 300 s, factor 4, tope 6 h) y estado `UNCERTAIN` cuando no se sabe si el proveedor aceptó; agotados los intentos quedan `UNCERTAIN`/`FAILED` (nunca ciclos). Rechazo permanente **del destinatario** → `FAILED` y supresión `HARD_BOUNCE` (actor `SYSTEM`); errores de autenticación, configuración, proveedor o cuota **nunca** suprimen. Se registran intentos, último intento, próximo intento, resultado conocido, `providerMessageId` y código estructurado. `Message-ID` estable por destinatario (sin asumir deduplicación). Plazo máximo de entrega: 48 h tras `scheduledAt`.
Reenvío manual (contrato backend): solo destinatarios `FAILED`/`UNCERTAIN`, máx. 50 por solicitud, `requestKey` idempotente, confirmación explícita con advertencia de duplicados, máx. 2 reenvíos por destinatario y 10 % de la campaña, límite Redis, auditoría y revalidación completa al enviar. Lo ya aceptado por SMTP **no** se reenvía: se duplica la campaña.

## 7. Límites (D5)
5.000 destinatarios únicos por campaña; presupuesto diario por tenant (inicial 0; reintentos y reenvíos lo consumen; duplicar no lo evita); límites del proveedor: operador. Redis no disponible ⇒ operaciones sensibles bloqueadas (503). Baja pública: ver S2.

## 8. Schema exacto (migración única `20261202180000_marketing_campaigns`, sin aplicar)
Los modelos se implementan en S3 sin cambios de diseño. Resumen; el SQL de CHECK/triggers se escribe a mano:

- Enums: `MarketingCampaignStatus` (DRAFT, SCHEDULED, PREPARING, SENDING, COMPLETED, PARTIAL, FAILED, CANCELLED, SCHEDULE_MISSED), `MarketingRecipientStatus` (PENDING, SENDING, SENT, SKIPPED, FAILED, UNCERTAIN, CANCELLED), `MarketingTemplateStatus` (ACTIVE, ARCHIVED), `MarketingSenderStatus` (ACTIVE, DISABLED); `AuditAction` += `MARKETING_CAMPAIGN_CREATED|UPDATED|DUPLICATED|CONFIRMED|CONFIRMATION_INVALIDATED|CANCELLED|STOPPED|STARTED|COMPLETED|RESEND_REQUESTED`, `MARKETING_TEMPLATE_CREATED|UPDATED|ARCHIVED`, `MARKETING_SENDER_CREATED|UPDATED`.
- `MarketingEmailTemplate` (nombre único activo por tenant vía `activeNameKey`, `currentVersion`, creador con instantánea) y `MarketingEmailTemplateVersion` (`blocks`, `defaultSubject`, `schemaVersion`, `contentHash`; único `(templateId, version)`; **inmutable**).
- `MarketingSender` (`fromName`, `fromAddress` único por tenant, `replyTo`, `status`).
- `MarketingCampaign`: borrador (`name`, `subject`, `preheader`, `blocks`, `senderId`, `segmentId` sin FK, `filters`, `timezone`, `scheduledAt`), confirmación (`confirmedAt/By`, `frozenContent`, `contentHash`, `frozenFilters`, `filtersHash`, `segmentRef`, `senderSnapshot`, `confirmationSummary`), ejecución (`startedAt`, `preparedAt`, `completedAt`, cancelación, `blockedReason`, `leaseOwner/Until`, contadores de coincidencia/elegibilidad/exclusión y `excludedReasons`), `duplicatedFromId`, `archivedAt`. FK compuestas `(…, tenantId)`; sin FK a `User` (instantáneas de nombre).
- `MarketingCampaignRecipient`: `contactId`, `identityId` + `identityType=EMAIL` (FK compuesta a la identidad), `identityFingerprint`, `targetHint` enmascarado, estado, `skipReason`, `failureCode`, `attempts`, `lastAttemptAt`, `nextAttemptAt`, `lastResult`, `providerMessageId`, `messageKey` (único), `claimedUntil`, `sentAt`, `unsubscribeTokenHash` (único), `unsubscribedAt`, `resendCount`, `lastResendRequestKey`, `lastResendAt`; único `(campaignId, contactId)`.
- SQL manual: CHECK de longitudes y de coherencia (`status` ≠ `DRAFT/CANCELLED` ⇒ confirmación completa), triggers de inmutabilidad (contenido congelado fuera de `DRAFT`; versiones de plantilla; claves del destinatario) y de tenant.

## 9. Roadmap
M5: S1 (este plan) · S2 limitadores distribuidos · S3 dominio comercial · S4 audiencias, bajas y aislamiento heredado · S5 motor, reenvío, métricas, auditoría y cierre. M5.1 (no iniciar sin autorización): portal visual, editor, selector de publicaciones, plantillas, calendario, confirmación, resultados, botón de reenvío, retiro visual de lo heredado y de la sección «Comunicaciones».
