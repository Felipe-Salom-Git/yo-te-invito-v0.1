# Módulo `marketing-campaigns` — campañas Email del portal Marketing (M5)

Estado: **S3–S5 implementados en local** (dominio, audiencias/bajas y motor; envío real deshabilitado). Cierre: [`M5_CIERRE`](../audits/M5_CIERRE.md). Decisiones: D-MKT-39…47 ([`DECISIONS.md`](../decisions/DECISIONS.md)) · plan: [`M5_S1_PLAN`](../audits/M5_S1_PLAN.md). Migración `20261202180000_marketing_campaigns` **sin aplicar**. Todo lo que requiere PostgreSQL/Redis/SMTP/HTTP/navegador es **NO EJECUTADO**.

## 1. Piezas (S3)
| Pieza | Ubicación | Función |
|---|---|---|
| Contratos | `packages/shared/src/marketing-campaigns/` | Bloques (Zod estricto, variables cerradas), ciclo de vida puro, política de reintentos y clasificación de resultados, cuerpos HTTP estrictos |
| Configuración | `campaign-config.ts` | Todo **cerrado por defecto**: interruptor `MARKETING_EMAIL_SENDING_ENABLED`, presupuesto diario `MARKETING_EMAIL_DAILY_BUDGET` (0), `MARKETING_ALLOWED_SENDER_ADDRESSES`, `MARKETING_ALLOWED_LINK_HOSTS`/`_IMAGE_HOSTS`, `MARKETING_UNSUBSCRIBE_SECRET`, reintentos (`MARKETING_EMAIL_MAX_ATTEMPTS`, `_RETRY_BASE_SECONDS`, `_RETRY_FACTOR`, `_RETRY_MAX_SECONDS`, `_DELIVERY_WINDOW_HOURS`) |
| Políticas | `campaign-policy.ts` | MARKETING-only y dueño-only **en el servicio**; hosts autorizados de enlaces/imágenes; hashes |
| Renderizador | `campaign-renderer.ts` | Puro; escapa todo; encabezado, pie y baja fijos; sin HTML libre, scripts ni tracking |
| Publicaciones | `publication-resolver.service.ts` | Reutiliza `CampaignContentService` (descuentos gastro, cupones de actividad, eventos, excursiones); enlace armado por el servidor; instantánea al confirmar. «Locales gastronómicos» no tiene soporte en el dominio actual de campañas y no se inventó |
| Remitentes / plantillas / borradores | `marketing-senders|templates|campaigns.service.ts` | ADMIN gestiona remitentes (solo direcciones de la lista del servidor); MARKETING plantillas (versiones inmutables) y borradores propios |
| Confirmación / cancelación | `campaign-confirmation|cancel.service.ts` | Confirmación explícita (versión vista, hashes, quién y cuándo); cancelar (dueño) / detener (ADMIN) |
| API | `marketing-campaigns.controller.ts` | `/marketing/campaigns`, `/templates`, `/senders`, `/publications`; todo `Cache-Control: private, no-store` |

## 2. Permisos (D-MKT-39)
MARKETING: crea, edita (propias), duplica, confirma, programa, cancela; lee todo el tenant. ADMIN: lee, **detiene** y gestiona **remitentes**; recibe `FORBIDDEN_ROLE` en cualquier escritura comercial (también por llamada directa al servicio). Otro tenant: `NOT_FOUND`.

## 3. Ciclo de vida
`DRAFT → SCHEDULED → PREPARING → SENDING → COMPLETED | PARTIAL | FAILED`, `CANCELLED`, `SCHEDULE_MISSED` (ventana de gracia 30 min), `archivedAt`. Editar una campaña `SCHEDULED` (asunto, contenido, remitente, audiencia o zona horaria) la devuelve a `DRAFT` e invalida la confirmación; renombrar no. El contenido y los filtros confirmados son inmutables (trigger SQL; emulado en las pruebas, real **NO EJECUTADO**).

## 4. Confirmación sin envío real
`confirm` exige los interruptores abiertos (si no, `SENDING_BLOCKED`), un remitente autorizado, audiencia elegible (1…5.000, cálculo completo), publicaciones disponibles, fecha válida (NOW, o entre +1 min y +1 año). Mientras el entorno esté cerrado, ninguna campaña puede programarse.

## 5. Pruebas
`test:marketing-campaign-shared` (contratos puros), `test:marketing-campaigns` (servicios con Prisma en memoria y limitador en memoria; **no** PostgreSQL ni Redis).

## 6. S4 — audiencias, bajas y aislamiento del motor heredado (implementado en local)
| Pieza | Función |
|---|---|
| `CampaignAudienceService` | Al **iniciar**, materializa destinatarios desde los **filtros congelados** (no desde el segmento actual) con `MarketingContactsService.resolve` y `ContactEligibilityBatchService`; verifica los hashes de contenido y filtros antes de ejecutar; guarda contadores (coincidentes, elegibles, excluidos y motivos, solo conteos). Cada destinatario queda ligado a la **identidad concreta** (`identityId` + huella sha-256); no se copia el email (solo pista enmascarada). Reejecutable sin duplicados |
| `CampaignRecipientGuardService` | Reevaluación **inmediatamente antes de cada intento** (primeros intentos, reintentos, reenvíos): `CommercialEligibilityService` (libro = única fuente; `emailOptIn` heredado no concede nada; baja heredada posterior al `GRANTED` revoca), identidad invariable (`IDENTITY_CHANGED`), enlace de baja usado (`UNSUBSCRIBED_LINK`, también en otras campañas del contacto) |
| Token de baja | `HMAC-SHA256(MARKETING_UNSUBSCRIBE_SECRET, recipientId)` (64 hex): se **re-deriva** en cada reintento y **nunca** se guarda crudo; se guarda `sha256(token)` único |
| `RecipientUnsubscribeService` | La ruta pública existente (`GET`/`POST /public/marketing/unsubscribe?token=`) prueba primero el token heredado y luego el de destinatario. La baja usa `ConsentOptOutService` (libro + bandera heredada + intenciones, una transacción; D-MKT-28/31) y marca al destinatario; idempotente, sin sesión, independiente del estado de la campaña |
| Ruta pública | Solo los tokens **inválidos** consumen el límite por IP hasheada (`PUBLIC_UNSUBSCRIBE_INVALID`); una baja **válida** nunca se limita ni se pierde, tampoco si el limitador está caído (D-MKT-46) |
| Correo | `SendEmailOptions.headers`/`messageId` (aditivos); `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click`; `classifySmtpError` (solo un 550/551/553 a `RCPT TO` sobre el buzón es rechazo del destinatario; el resto —autenticación, configuración, reputación, cuota— jamás suprime). Los correos transaccionales no cambian (`retryable` conserva su significado) |
| Motor heredado | **RETIRADO** (M5.1, D-MKT-54; antes interruptor de M5-S4): sin interruptor ni camino de envío. `LEGACY_CAMPAIGN_ENGINE_ENABLED` es **obsoleta** (no se lee). Solo queda el historial de lectura (`AdminCampaign`/`AdminCampaignDelivery`) y las bajas históricas (la ruta pública sigue probando primero el token heredado) |

**Ventana residual (documentada):** una baja confirmada después de la reevaluación y antes de que SMTP acepte el mensaje no puede evitarse (la duración del envío); el siguiente intento ya la respeta. No se mantiene ningún bloqueo de PostgreSQL durante la llamada SMTP.
**Límites conocidos:** el límite de 5.000 y la cuota se prueban con servicios en memoria; SPF/DKIM/DMARC y el soporte real del proveedor para `List-Unsubscribe` son **NV**; rebotes asíncronos y quejas no son observables con SMTP.
**Pruebas:** `test:marketing-campaign-audience`. **NO EJECUTADO:** PostgreSQL real, Redis, SMTP, HTTP, navegador.

## 7. S5 — motor, reintentos, reenvío y métricas (implementado en local)
| Pieza | Función |
|---|---|
| `CampaignDispatcherService` | **Único** punto que habla con el proveedor. Orden: compuertas → cancelación/ventana/integridad → presupuesto diario (reserva) → transacción corta (bloqueo de `Contact`, reevaluación, reclamo) → **SMTP fuera de toda transacción** → resultado explícito |
| `CampaignRunnerService` | Reconciliador: la base manda y cada transición es una actualización condicional (varias instancias a la vez, una gana). Inicia las vencidas o las marca `SCHEDULE_MISSED` (30 min, compuerta/remitente/publicación/integridad), convierte reclamos vencidos en `UNCERTAIN`, reanuda preparaciones interrumpidas, encola lo vencido y cierra campañas |
| `MarketingCampaignEngine` | Cableado BullMQ: cola `marketing-campaign-send` (jobId `rcp-<destinatario>-<intento>`, sin reintentos propios de BullMQ) y tick repetible único. **Sin `REDIS_URL` no arranca**: no hay camino en línea ni en memoria |
| `CampaignResendService` | Reenvío manual: solo `FAILED`/`UNCERTAIN` agotados; idempotente, acotado, auditado; vuelve a `PENDING` y pasa por el mismo despachador |
| `CampaignMetricsService` | Métricas con datos verificables (aceptado por SMTP ≠ entregado); lista de destinatarios enmascarada |
Reintentos y resultados inciertos: ver [`M5_CIERRE`](../audits/M5_CIERRE.md) §6. Pruebas: `test:marketing-campaign-engine`, `test:marketing-campaigns-di` (requiere `pnpm --filter api run build`). **NO EJECUTADO:** Redis/BullMQ, PostgreSQL, SMTP, HTTP, navegador.

## 8. M5.1 — lecturas aditivas para el portal visual (implementado en local)
Decisiones D-MKT-48…53; interfaz en [`marketing-campaigns-portal.md`](./marketing-campaigns-portal.md); informe [`M5_1_CIERRE`](../audits/M5_1_CIERRE.md). Sin Prisma, migraciones, autenticación ni worker.
| Pieza | Función |
|---|---|
| `CampaignPlanningService` | `capabilities` (solo booleanos y un motivo genérico), `calendar` (fechas reales, ≤ 62 días y ≤ 500), `estimateAudience` (mismos servicios de M4/M5; incompleto ⇒ error) y `preview` (único renderizador; MARKETING para contenido de borrador; una campaña confirmada muestra lo **congelado**) |
| `MarketingCampaignsService.list` | `q` (nombre/asunto), `owner=mine`, rangos de fecha programada/creación, `sort`/`direction` |
| `MarketingTemplatesService.versions` | Versiones inmutables (solo lectura) |
| `PublicationResolverService` | `GASTRO_LOCATION` (`GastroProfile` `ACTIVE` + `publicEventId` + mismo tenant; enlace `/gastronomicos/:id`); `previewBlocks` (marcador si una publicación no está disponible); `MARKETING_PUBLICATION_TYPES` en `packages/shared` (el enum heredado no cambia) |
| `CampaignAudienceService.excludedReasonsFor` | Conteo de motivos de exclusión sin materializar |
Rutas nuevas (antes de `:id`): `GET campaigns/capabilities`, `GET campaigns/calendar`, `POST campaigns/audience-estimate`, `POST campaigns/preview`, `GET templates/:id/versions`, `GET publications/snapshot`. Regla de frecuencia nueva: `CAMPAIGN_PREVIEW`.
**Fuera de este módulo:** `PATCH /me/marketing-preferences` rechaza `emailOptIn=true` con `LEGACY_OPT_IN_DISABLED` (409, D-MKT-51).
**Pruebas:** `test:marketing-campaigns-portal-api`. **NO EJECUTADO:** PostgreSQL, Redis, HTTP, navegador.

### 8.1 Retiro definitivo del motor heredado (ajuste final de M5.1, D-MKT-54)
`modules/admin-campaigns`: `AdminCampaignsService` conserva `list`, `get`, `listDeliveries`, `channelStatus`; todo lo demás (`create`, `update`, `preview`, `send`, `cancel`, `archive`, `removeDraft`, selector) y las rutas correspondientes responden **410 `LEGACY_ENGINE_RETIRED`** (`LegacyEngineRetiredGuard` tras la autenticación ADMIN + el propio servicio). `CampaignEmailQueueService`: sin `EmailService`; `processDelivery` marca `SKIPPED` (`LEGACY_ENGINE_RETIRED`) las entregas `QUEUED` de jobs pendientes y no toca ninguna otra; `enqueueCampaign` ya no encola. Los correos transaccionales (`email/`) y el motor nuevo no se modificaron. **Pruebas:** `test:legacy-campaign-engine-retired`. **NO EJECUTADO:** Redis/BullMQ, PostgreSQL, HTTP reales. El resumen de confirmación del motor nuevo incluye `excludedReasons`.

## 9. Baja de destinatarios externos y guarda previa al envío (H-12, D-MKT-80)
- `RecipientUnsubscribeService` registra la baja de un destinatario cuyo contacto **no tiene cuenta** en el libro (ver `consent.md` §8). Con cuenta, el comportamiento anterior no cambió (`ConsentOptOutService`).
- `CampaignRecipientGuardService` conserva `UNSUBSCRIBED_LINK` (marca propia del destinatario y marca de **otras** campañas del mismo contacto) como defensa adicional. La marca de otra campaña ya no bloquea si es **anterior al último otorgamiento** del titular: un consentimiento nuevo y legítimo posterior a la baja se reconoce. Un contacto revocado en el libro ni siquiera se materializa en campañas nuevas.
- Ventana residual: un correo ya aceptado por SMTP o en vuelo entre la comprobación previa y el envío no puede retirarse; la comprobación ocurre inmediatamente antes de cada intento y no se mantiene ninguna transacción abierta durante la llamada a SMTP.
