# Módulo `marketing-campaigns` — campañas Email del portal Marketing (M5)

Estado: **S3 implementado en local** (dominio comercial); S4 (audiencias, bajas) y S5 (motor) se documentan abajo al implementarse. Decisiones: D-MKT-39…47 ([`DECISIONS.md`](../decisions/DECISIONS.md)) · plan: [`M5_S1_PLAN`](../audits/M5_S1_PLAN.md). Migración `20261202180000_marketing_campaigns` **sin aplicar**. Todo lo que requiere PostgreSQL/Redis/SMTP/HTTP/navegador es **NO EJECUTADO**.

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
