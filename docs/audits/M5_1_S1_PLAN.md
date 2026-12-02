# M5.1-S1 — Plan definitivo del portal visual de campañas Email

Fecha: 2026-12-02 · Rama `staging` (local; sin push, deploy, migraciones, envíos reales ni producción). Base: `2fd6ab6`. Decisiones: `DECISIONS.md` D-MKT-48…53. Contexto: [`M5_CIERRE`](./M5_CIERRE.md), [`../context/M5_1_HANDOFF.md`](../context/M5_1_HANDOFF.md), [`../modules/marketing-campaigns.md`](../modules/marketing-campaigns.md). Etiquetas: **[código]** verificado en el repositorio · **NO EJECUTADO** (PostgreSQL, Redis, SMTP, HTTP, navegador).

## 1. Verificaciones de partida
`shared` build, `prisma validate`, `nx run api:lint` y los 5 tests de M5/portal (`marketing-campaign-shared`, `marketing-campaigns`, `marketing-campaign-audience`, `marketing-campaign-engine`, `web-marketing-portal`): PASS (todas unitarias). Fallos preexistentes que no se tocan: `web:lint` (`vitest`) y `scripts/smoke-user-portal.ts(635)`.

## 2. Modelo multi-local y rutas públicas (verificado [código])
- `GastroProfile` **es** el establecimiento (D-GAS-1): una cuenta gestiona N perfiles por `UserGastroMembership`; no existe `GastroOrganization`. MARKETING elige el `GastroProfile` concreto, no al dueño.
- Visible públicamente = `status ACTIVE` + `publicEventId` no nulo + mismo tenant (D-GAS-8; mismo criterio del mapa y de `PublicGastroLocationsService`).
- Ruta pública canónica: `/gastronomicos/:gastroProfileId` (con `?tenantId=` solo si no es el tenant por defecto; ver `apps/web/lib/home/contentRoutes.ts`). `/restaurants/:eventId` es la ruta del descubrimiento por `Event.id` y no se usa.
- Campos para la tarjeta: `displayName`, `summary`, `city`, `bannerUrl`/`logoUrl`. Sin migración: el snapshot de `PUBLICATION` es JSON; `ADMIN_CAMPAIGN_CONTENT_TYPES` (motor heredado, enum Prisma `AdminCampaignContentType`) **no se modifica**: Marketing define su propia lista `MARKETING_PUBLICATION_TYPES = [...heredados, 'GASTRO_LOCATION']`. Conclusión: **viable sin checkpoint**.

## 3. Inventario de endpoints (backend aditivo de S2, D-MKT-48)
Todos: `JwtOrDevAuthGuard` + `MarketingGuard`, tenant del servidor, Zod estricto, `Cache-Control: private, no-store`, limitador Redis (falla cerrado), sin secretos ni configuración sensible. Las rutas fijas se declaran **antes** de `:id`.
| Endpoint | Quién | Función | Límite |
|---|---|---|---|
| `GET /marketing/campaigns` (ampliado) | MARKETING, ADMIN | Nuevos filtros: `q`, `owner=mine`, `scheduledFrom/To`, `createdFrom/To`, `sort`, `direction`; paginación existente (≤50) | `CAMPAIGN_READ` |
| `GET /marketing/campaigns/calendar?from&to` | MARKETING, ADMIN | Campañas con fecha real en el rango (≤ 62 días, ≤ 500), solo campos de calendario; usa `scheduledAt`, `startedAt`, `completedAt` | `CAMPAIGN_READ` |
| `GET /marketing/campaigns/capabilities` | MARKETING, ADMIN | `{ role, canWrite, sendingAvailable, unavailableReason, maxRecipients, defaultTimezone }`: solo booleanos/códigos; sin presupuesto, secretos ni listas | `CAMPAIGN_READ` |
| `POST /marketing/campaigns/audience-estimate` | MARKETING, ADMIN | Estima coincidentes/elegibles/excluidos y motivos (solo conteos) con los servicios de M4; incompleto ⇒ error, nunca parcial | `CAMPAIGN_AUDIENCE_PREVIEW` |
| `POST /marketing/campaigns/preview` | MARKETING (borrador); ambos (por `campaignId`) | HTML/texto con `renderCampaignEmail` (`desktop`/`mobile`), nombre de muestra fijo, enlace de baja de muestra; publicaciones no disponibles se marcan | `CAMPAIGN_PREVIEW` (nueva) |
| `GET /marketing/publications/snapshot?contentType&contentId` | MARKETING, ADMIN | Tarjeta (`PublicationSnapshot`) de un contenido público del tenant | `PUBLICATION_SEARCH` |
| `GET /marketing/publications` (ampliado) | MARKETING, ADMIN | `contentType` admite `GASTRO_LOCATION` | `PUBLICATION_SEARCH` |
| `GET /marketing/templates/:id/versions` | MARKETING, ADMIN | Versiones inmutables (número, asunto, bloques, fecha, hash corto) | `CAMPAIGN_READ` |
Sin cambio: confirmación, cancelar/detener, métricas, destinatarios, reenvío, plantillas y remitentes. Sin auditoría nueva en lecturas con solo conteos (D-MKT-35 audita datos personales; aquí no se devuelve ninguno).

## 4. Cambios fuera de `/marketing` (D-MKT-51, D-MKT-53)
- `PATCH /me/marketing-preferences`: rechaza `emailOptIn=true` con `LEGACY_OPT_IN_DISABLED` (409); las bajas siguen (D-MKT-28, D-MKT-31). Solo `MarketingPreferencesService` y su contrato.
- Retiro de `MeAccountCommunicationsSection` tras verificar que `MeCommercialConsentCard` gestiona preferencias y revocación.
- ADMIN: se retiran `/admin/campanas/nueva`, las acciones de envío/cancelación heredadas y los enlaces obsoletos; `/admin/campanas` queda como historial. Se verifica que los endpoints heredados no eludan el retiro (`LEGACY_CAMPAIGN_ENGINE_ENABLED` cerrado; sin tocar el worker heredado).

## 5. Pantallas
`/marketing/campanas` (lista, filtros, estados) · `/marketing/campanas/nueva` · `/marketing/campanas/[id]` (detalle, confirmación, resultados, reenvío) · `/marketing/campanas/[id]/editar` (editor de bloques, audiencia, vista previa) · `/marketing/plantillas` (lista, versiones, editor) · `/marketing/calendario` (mensual + cronológico). Navegación: Comunicación → Campañas Email · Plantillas · Resultados (campañas finalizadas) ; Planificación → Calendario; WhatsApp «Próximamente».

## 6. Roadmap
S2 backend aditivo + repositorio + navegación + lista + plantillas · S3 editor, selector, previsualización y audiencias · S4 confirmación, calendario, cancelación, resultados y reenvío · S5 transición, auditoría, QA, handoff. Un commit por slice.

## 7. Pendientes trasladados a M5.2
Objetivos comerciales (`CAPTACION`, `FIDELIZACION`, `REACTIVACION`, `PROMOCION`, `INSTITUCIONAL`, `PERSONALIZADA`): requieren columna y migración nueva; M5.1 no muestra el campo ni el filtro. También: carga manual y CSV/Excel de contactos externos, doble opt-in, campañas de captación y vinculación posterior con usuarios registrados.
