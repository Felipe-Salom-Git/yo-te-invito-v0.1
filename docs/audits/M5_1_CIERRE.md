# M5.1 — Portal visual de campañas Email: informe de cierre consolidado

Fecha: 2026-12-02 · Rama `staging` (local; **sin push, deploy, aplicación de migraciones, envíos reales, servicios remotos ni producción**). Estado: **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN Y DE NAVEGADOR PENDIENTES; ENVÍO REAL DESHABILITADO**. Plan: [`M5_1_S1_PLAN`](./M5_1_S1_PLAN.md) · decisiones `DECISIONS.md` D-MKT-48…53 · módulo [`marketing-campaigns-portal`](../modules/marketing-campaigns-portal.md) · QA [`M5_1_QA_STAGING_CHECKLIST`](./M5_1_QA_STAGING_CHECKLIST.md) · handoff [`M5_2_HANDOFF`](../context/M5_2_HANDOFF.md). Etiquetas: **PASS** (ejecutado) · **NO EJECUTADO** (requiere PostgreSQL/Redis/SMTP/HTTP/navegador) · **NV** (no verificado). **No se aplicó ninguna migración ni se modificó Prisma.**

## 1. Implementación por slice
| Slice | Entregado | Commit |
|---|---|---|
| **S1** Planificación | Plan definitivo, inventario de endpoints, verificación del modelo multi-local y de la ruta pública, D-MKT-48…53 | `b04fc34` |
| **S2** Backend aditivo, campañas y plantillas | 8 lecturas/cálculos nuevos o ampliados, tipo `GASTRO_LOCATION`, repositorio web, navegación, listado con filtros, duplicado, plantillas con versiones | `beaa10d` |
| **S3** Editor y audiencias | Editor de bloques con «Subir/Bajar», selector `PUBLICATION`, vista previa desktop/mobile en iframe aislado, plantillas editables y utilizables, audiencia (segmento o filtros) con coincidentes vs elegibles, aviso de cambios sin guardar | `6daa987` |
| **S4** Confirmación, calendario y resultados | Confirmación explícita con resumen, programación, calendario mensual y cronológico, cancelación/detención, resultados reales y reenvío manual | `25f2c93` |
| **S5** Transición y cierre | Retiro de las herramientas heredadas de ADMIN, remitentes, rechazo del opt-in heredado, baja accesible, guardianes estáticos, auditoría, documentación | `28f9378` + commit documental final (`git log --oneline 2fd6ab6..HEAD`) |

## 2. Arquitectura definitiva
`Next.js (portal /marketing) → ApiRepository (repos.marketing.*) → Controllers (Zod estricto, JwtOrDevAuthGuard + MarketingGuard, `private, no-store`) → Services de M5 → Prisma`. No se creó un segundo motor ni un segundo renderizador: la previsualización, la estimación de audiencia, la confirmación y los reenvíos usan los servicios de M4/M5. El frontend solo decide qué botones **ofrecer** (`campaignActions`); el servidor autoriza todo otra vez (A5).
- **Lógica pura probada** (`apps/web/lib/marketing/`): `campaignsView` (estados, permisos de UI, estado de la URL, zona horaria), `blockEditor` (movimientos, validación con el Zod compartido, cambios sin guardar, cuerpo estricto del PATCH, audiencia sin direcciones), `previewFrame` (aislamiento), `calendarGrid`, `confirmView` (advertencias, fecha de envío, cancelación, reenvío), `useUnsavedChangesGuard`.
- **Hooks** `lib/query/marketing-campaigns.ts`: claves por usuario (sin caché cruzada), sin reintentos.

## 3. Pantallas implementadas (`apps/web/app/(marketing)/marketing/`)
`campanas` (lista con búsqueda, estado, responsable, fechas, orden y paginación en la URL) · `campanas/nueva` · `campanas/[id]` (resumen, vista previa, confirmación, cancelar/detener, reabrir, archivar, duplicar, pestaña Resultados) · `campanas/[id]/editar` (Contenido · Audiencia · Vista previa · Datos del envío) · `plantillas` (+ `nueva`, `[id]/editar`, versiones) · `resultados` · `calendario` (mes y lista) · `remitentes`. Navegación: Comunicación → Campañas Email · Plantillas · Resultados · Remitentes · (WhatsApp «Próximamente»); Planificación → Calendario. Todas con estados de carga, vacío, error, permisos (ADMIN solo lectura) y el aviso «Envío no disponible por configuración».

## 4. Endpoints incorporados (D-MKT-48)
| Endpoint | Quién | Nota |
|---|---|---|
| `GET /marketing/campaigns` (ampliado) | MARKETING, ADMIN | `q`, `owner=mine`, `scheduledFrom/To`, `createdFrom/To`, `sort`, `direction`; consulta estricta |
| `GET /marketing/campaigns/capabilities` | ambos | solo `role`, `canWrite`, `sendingAvailable`, `unavailableReason` (genérico), `maxRecipients`, `defaultTimezone`; sin presupuesto ni secretos |
| `GET /marketing/campaigns/calendar?from&to` | ambos | solo fechas reales, ≤ 62 días y ≤ 500 (con `truncated`) |
| `POST /marketing/campaigns/audience-estimate` | ambos | conteos y motivos de exclusión; incompleto ⇒ error |
| `POST /marketing/campaigns/preview` | borrador: MARKETING; por id: ambos | `renderCampaignEmail`, nombre de muestra fijo, enlace de baja sin token |
| `GET /marketing/campaigns/:id/confirmation-preview` (ampliado) | MARKETING dueño | `excludedReasons` con conteos por motivo (ajuste final) |
| `GET /marketing/publications/snapshot` | ambos | tarjeta del contenido público |
| `GET /marketing/publications` (ampliado) | ambos | admite `GASTRO_LOCATION` |
| `GET /marketing/templates/:id/versions` | ambos | versiones inmutables |
Fuera de `/marketing`: `PATCH /me/marketing-preferences` rechaza `emailOptIn=true` (409 `LEGACY_OPT_IN_DISABLED`).

## 5. Cambios de backend
Lecturas y cálculos aditivos (`campaign-planning.service.ts`; filtros en `marketing-campaigns.service.ts`; versiones en `marketing-templates.service.ts`; tipo y resolución de locales en `publication-resolver.service.ts`; etiqueta «Visitar local» en el renderizador; `excludedReasonsFor` en `campaign-audience.service.ts`; regla `CAMPAIGN_PREVIEW`), contratos en `packages/shared`, y el rechazo del opt-in heredado en `MarketingPreferencesService`. **Sin Prisma, migraciones, autenticación ni worker.** Sin dependencias nuevas (solo se añadieron scripts de prueba a `apps/api/package.json`).

## 6. Matriz de permisos
| Acción | MARKETING | ADMIN |
|---|---|---|
| Crear, editar (propias), duplicar, confirmar, programar, cancelar, reabrir, archivar, reenviar | Solo **propias** (duplicar: cualquiera, crea la copia propia) | **No** (el servidor responde `FORBIDDEN_ROLE`; la interfaz ni lo ofrece) |
| Consultar campañas, resultados, calendario, estimaciones, vista previa de una campaña | Todo el tenant | Todo el tenant |
| Vista previa de contenido de borrador | Sí | No |
| Detener (`stop`) programadas o en curso | No | Sí |
| Plantillas | Crea/edita/archiva las propias; usa todas | Lee y ve versiones |
| Remitentes | Ve los activos y autorizados | Registra, habilita y deshabilita (solo direcciones de la lista del servidor) |
| Historial heredado `/admin/campanas` | — | Solo lectura |
Otro tenant: `NOT_FOUND` uniforme (probado con Prisma en memoria).

## 7. Estado de `PUBLICATION` para locales gastronómicos
**Implementado, sin migración.** `GastroProfile` es el establecimiento (D-GAS-1): MARKETING elige el local concreto, no al dueño. Visible si `ACTIVE` + `publicEventId` + mismo tenant (criterio del mapa, D-GAS-8). Tarjeta: nombre, portada (portada → galería → logo, solo https), resumen (≤ 300), ciudad, tipo y botón «Visitar local»; enlace canónico `/gastronomicos/:id` (con `?tenantId=` solo fuera del tenant por defecto) armado por el servidor. Instantánea al confirmar y revalidación antes de enviar (probado: un local que deja de ser público bloquea la confirmación y se informa antes de enviar). El enum heredado `AdminCampaignContentType` no cambió (`MARKETING_PUBLICATION_TYPES` es lista propia). Marketing no modifica locales.

## 8. Retiro del sistema heredado
- **ADMIN:** `/admin/campanas` es el historial de solo lectura (sin crear, enviar, cancelar, archivar ni eliminar); `/admin/campanas/nueva` solo redirige; los hooks de escritura se eliminaron; la navegación dice «Historial de campañas». Los datos y los endpoints `admin/campaigns` no se tocaron.
- **Consumidor:** se retiró `MeAccountCommunicationsSection`. `MeCommercialConsentCard` ya permitía alta (texto vigente) y baja; se le añadió «Dar de baja la suscripción anterior» para quien conserva solo el opt-in heredado (la revocación aplica también la baja heredada). Los enlaces de baja históricos, D-MKT-28/31 y los correos transaccionales no cambiaron; sin backfill.
- **Verificación del servidor y retiro definitivo (D-MKT-54, ajuste final):** el motor heredado ya **no tiene interruptor**. `AdminCampaignsService` solo conserva la lectura (`list`, `get`, `listDeliveries`, `channelStatus`); `create`, `update`, `preview`, `send`, `cancel`, `archive`, `removeDraft` y el selector de contenido responden **410 `LEGACY_ENGINE_RETIRED`** (guard de ruta `LegacyEngineRetiredGuard` después de la autenticación ADMIN **y** el propio servicio, así que una llamada directa tampoco lo elude). El worker `campaign-emails` quedó sin camino al proveedor: una entrega `QUEUED` de un job pendiente pasa a `SKIPPED` con `LEGACY_ENGINE_RETIRED`; cualquier otro estado no se toca; `enqueueCampaign` ya no encola. `LEGACY_CAMPAIGN_ENGINE_ENABLED` es **obsoleta** (no se lee). Historial, tablas, modelos y bajas históricas intactos.

## 9. Pruebas y validaciones
Todas **unitarias o estáticas**; ninguna ejecutó PostgreSQL, Redis, SMTP, HTTP ni un navegador y **no deben presentarse como evidencia de esos servicios**.
| Validación | Resultado |
|---|---|
| `shared`, `api`, `web`, `scanner` build; `nx run shared/api/scanner:lint`; `prisma validate` | PASS |
| `test:marketing-campaigns-portal-api` (nuevo: capacidades sin secretos, filtros, calendario, estimación, vista previa y escape, locales gastronómicos, versiones) | PASS |
| `test:web-marketing-campaigns`, `-editor`, `-preview`, `-planning`, `-static` (nuevos) y `-portal`, `-contacts` | PASS |
| M5: `rate-limiter`, `marketing-campaign-shared`, `marketing-campaigns`, `…-audience`, `…-engine`, `marketing-campaigns-di` (sobre `dist`) | PASS |
| Regresión M1–M4 y auth (los scripts del handoff §7, incl. `m3-consent` con el opt-in heredado rechazado) | PASS |
| `web:lint` | **FAIL preexistente** (`vitest`); no se corrigió |
| `scripts/smoke-user-portal.ts(635)` | **FAIL preexistente**; no se corrigió |
| `test:legacy-campaign-engine-retired` (ajuste final: ADMIN no crea ni ejecuta con el flag en `true`, jobs pendientes sin envío, historial legible, bajas históricas, transaccional y motor nuevo intactos, envío real cerrado) y regresiones del motor nuevo | PASS |
| Migración y triggers, Lua, BullMQ, SMTP, HTTP real, arranque de la API, concurrencia real, rendimiento con 5.000 destinatarios | **NO EJECUTADO** |
| Renderizado, responsive (360 px), accesibilidad real (teclado/lector de pantalla), `sandbox`/CSP del iframe, flujos de formularios | **NO EJECUTADO** (solo revisión estática de código y lógica pura) |
Se amplió el doble de pruebas `contacts-fake-prisma.util.ts` (operadores combinados, `contains`, `OR/AND`, orden y `skip`): sigue siendo un doble, **no PostgreSQL**.

## 10. Hallazgos e incidencias
- **H-1 (CERRADA en el ajuste final, D-MKT-54):** con el interruptor heredado abierto, un ADMIN podía crear y enviar campañas heredadas por llamada directa. Se retiró el motor (ver §8); `LEGACY_CAMPAIGN_ENGINE_ENABLED=true` ya no reabre nada. Probado con `test:legacy-campaign-engine-retired` (unitaria, stubs y Prisma en memoria; **NO EJECUTADO** contra Redis/BullMQ reales: ver QA §G).
- **H-2 (corregido con prueba):** `PublicationResolverService` tipaba `prisma` con `Pick<…>`, lo que borra los metadatos de inyección (mismo tipo de fallo que H-1 de M5: la API no habría arrancado). Lo detectó `test:marketing-campaigns-di`; se tipó con la clase.
- **H-3 (CERRADA en el ajuste final):** el resumen de confirmación incluye `excludedReasons` (conteos por motivo) calculados con la **misma** función que la estimación del editor y la materialización (`CampaignAudienceService.excludedReasonsFor`); la prueba exige motivos idénticos. Si el cálculo no es posible devuelve `null` y la interfaz lo dice (nunca una tabla parcial).
- **H-4:** el aviso de cambios sin guardar cubre cierre/recarga y clics en enlaces; el botón «Atrás» del navegador dentro de la aplicación no se intercepta (el App Router no ofrece bloqueo de rutas).
- **H-5:** el calendario usa un botón por día (sin navegación con flechas); la accesibilidad real **NO EJECUTADO**.
- **H-6:** «Resultados» filtra por un estado a la vez (el listado de la API admite uno); por defecto «Finalizada».
- **H-7:** las imágenes de las tarjetas `PUBLICATION` no se validan contra `MARKETING_ALLOWED_IMAGE_HOSTS` (igual que los tipos heredados; solo https y provenientes del contenido público). Los bloques de imagen sí.
- **H-8:** `MARKETING_ALLOWED_*`, SPF/DKIM/DMARC y rebotes asíncronos siguen siendo NV (ver M5).

## 11. Pendientes de QA
[`M5_1_QA_STAGING_CHECKLIST.md`](./M5_1_QA_STAGING_CHECKLIST.md) (A–I) además de [`M5_QA_STAGING_CHECKLIST.md`](./M5_QA_STAGING_CHECKLIST.md): navegador real (editor, vista previa, calendario, formularios), 360 px, teclado y lector de pantalla, sandbox/CSP, HTTP con cuentas reales, migraciones por el operador (`migrate deploy`).

## 12. Estado final de Git
Rama `staging`, sin push. Commits de M5.1 (antiguo → reciente): `b04fc34`, `beaa10d`, `6daa987`, `25f2c93`, `28f9378`, `b3849f8` (cierre documental) y el commit del **ajuste final** (retiro definitivo del motor heredado y motivos de exclusión; `git log --oneline b3849f8..HEAD`). Migraciones acumuladas sin aplicar: siete (`…120000_marketing_role` a `20261202180000_marketing_campaigns`); **M5.1 no añadió ninguna**. Ajenos preservados: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`).

## 13. Siguiente etapa
M5.2 **no se inició**: ver [`M5_2_HANDOFF`](../context/M5_2_HANDOFF.md) (objetivos comerciales, contactos externos, importación, doble opt-in).

## 14. Pendientes aceptados tras el ajuste final (BACKLOG R-11…R-15)
Aviso de cambios sin guardar con el botón «Atrás» del navegador · navegación del calendario con flechas · QA real de accesibilidad · QA responsive (360 px) · validación real del iframe y de su CSP · QA de integración acumulado (M1…M5.1). Todos **NO EJECUTADO**.
