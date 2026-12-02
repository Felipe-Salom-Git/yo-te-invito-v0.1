# Handoff autosuficiente — M5.3 (integración comercial de la captación)

> **SUPERADO:** M5.3 se ejecutó y cerró en desarrollo local (`../audits/M5_3_CIERRE.md`). El handoff vigente es [`M6_HANDOFF.md`](M6_HANDOFF.md). Este documento se conserva como referencia histórica.

Para abrir una conversación nueva sin el contexto de M5.2. **M5.3 NO se inició** y requiere aprobación expresa. Estado: M5, M5.1 y **M5.2 cerradas en desarrollo local, QA de integración y de navegador pendientes, envíos (campañas y correos de confirmación) deshabilitados** ([`../audits/M5_2_CIERRE.md`](../audits/M5_2_CIERRE.md), [`../audits/M5_2_QA_STAGING_CHECKLIST.md`](../audits/M5_2_QA_STAGING_CHECKLIST.md)). Etiquetas: **[código]** verificado · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**. **Ocho** migraciones acumuladas sin aplicar (`…120000_marketing_role` … `20261203100000_marketing_external_contacts`). Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones.
- Ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`).
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `DECISIONS.md` §7 (D-MKT-1…69), [`../modules/marketing-external-contacts.md`](../modules/marketing-external-contacts.md), [`../modules/double-opt-in.md`](../modules/double-opt-in.md), [`../modules/marketing-captation-portal.md`](../modules/marketing-captation-portal.md), [`../modules/marketing-campaigns.md`](../modules/marketing-campaigns.md), [`../audits/M5_2_CIERRE.md`](../audits/M5_2_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe hoy [código]
- **Captación (M5.2):** alta manual, corrección controlada, cambio de identidad, importación CSV/XLSX (vista previa + confirmación reanudable), procedencia por evento, evidencia revisada por ADMIN, historial, doble opt-in operativo (solicitud pública o desde importación aprobada → confirmación del titular con su fecha de nacimiento → `GRANTED` `DOUBLE_OPT_IN`), páginas públicas `/suscribirme` y `/confirmar-suscripcion`, portal `/marketing/nuevo-contacto` y `/marketing/importaciones…`. Todo cerrado por configuración.
- **Campaña:** el campo **`MarketingCampaign.objective`** (6 valores, `NULL` = sin clasificar) **ya existe en el schema, los contratos y el servicio** (crear, editar sin invalidar la confirmación, duplicar, filtrar con `objective=` y `NONE`, vista de resumen). **No hay interfaz**: ni selector, ni filtro, ni calendario, ni resultados por objetivo.
- Un contacto externo confirmado es **elegible** con las reglas sin cambios (equivalencia individual↔lote probada con 9 estados). El motor de campañas lo usa tal cual (destinatario por `contactId`/`identityId`, sin `userId`).

## 3. Alcance reservado a M5.3 (aprobado en principio; a planificar)
1. **Objetivos comerciales en la interfaz:** selector al crear/editar borrador, columna y filtro del listado (incl. «sin clasificar»), duplicación, calendario, resultados y futuras métricas. Las campañas anteriores quedan sin clasificar (no inventar).
2. **Segmentación avanzada de contactos externos y audiencias mixtas:** filtros por fuente de captación (`declaredSource`/`captureBasis` por evento de `ContactInteraction`), fecha de incorporación, estado de confirmación (solicitud pendiente / confirmada / vencida), consentimiento efectivo, elegibilidad y **conversión posterior a usuario registrado** (`linkedAt` posterior a la primera interacción externa). Reutilizar `MarketingSegment` y `ContactFilters`; distinguir contactos **capturados** de destinatarios **elegibles**; máximo 5.000 por campaña; sin reglas comerciales duplicadas.
3. **Campañas de captación:** verificar de punta a punta con el motor existente (sin motor paralelo): identificación por `contactId`/`identityId`, personalización con respaldo cuando falte el nombre, enlaces públicos hacia Yo Te Invito, bajas sin autenticación, reevaluación antes de cada intento, cancelación, reintentos, reenvíos, presupuesto, auditoría. No reactivar el motor heredado.
4. **Indicadores iniciales (dashboard):** contactos externos incorporados, confirmados, elegibles, pendientes de confirmación, convertidos a usuarios registrados, distribución por fuente, resultados de importaciones. **Sin inventar métricas**; la atribución de conversiones a campañas es M7; sin seguimiento de aperturas/clics.
5. Auditoría y cierre de M5.3.

## 4. Puntos de enganche [código]
- Filtros: `packages/shared/src/marketing/contact-filters.ts` (`source` ya filtra por canal de la primera interacción: `MARKETING_MANUAL`, `MARKETING_IMPORT`, `PUBLIC_SIGNUP`); estadísticas en `marketing-stats.service.ts` (origen = canal de la primera interacción; ya incluye los canales nuevos).
- Campañas: `createCampaignBodySchema`/`updateCampaignBodySchema`/`campaignListQuerySchema` (campo `objective` ya presente), `CampaignSummaryView.objective`; UI en `components/marketing/campaigns/*` y `lib/marketing/campaignsView.ts` (aún sin el campo).
- Estado de confirmación: `ContactConfirmationRequest` (`status`, `origin`, `importId`) y el libro (`REQUESTED`/`GRANTED`); `ContactEligibilityBatchService` para elegibilidad por lotes (tope 5.000).
- Doble opt-in: `ConsentService.confirmDoubleOptIn` (único camino del `GRANTED` por correo), `ConfirmationRequestService`, `DoubleOptInConfirmService`.

## 5. Fuera de alcance de M5.3
WhatsApp (M6), atribución y métricas avanzadas (M7), exportaciones de contactos, formularios de Actividades/Rentals, tracking de aperturas y clics, campañas recurrentes, automatizaciones, backfill, eliminaciones automáticas, envíos reales sin QA previo.

## 6. Pendientes heredados
QA de integración y de navegador (`M1…M5.2` y los checklists), revisión jurídica **bloqueante** antes de datos reales, configuración del operador (`MARKETING_EMAIL_SENDING_ENABLED`, presupuesto, remitentes, `MARKETING_UNSUBSCRIBE_SECRET`, `API_PUBLIC_URL`, `DOUBLE_OPT_IN_*`, `CONTACT_IMPORT_*`, `WEB_APP_URL`), R-11…R-15, limitaciones de M5.2 (ver el cierre §10: estado «pendiente» del libro tras solicitudes vencidas, concurrencia de importaciones por tenant de mejor esfuerzo, tiempos de respuesta del alta pública, token en el trabajo de la cola), errores preexistentes `web:lint`/`vitest` y `smoke-user-portal.ts(635)` (no corregidos).

## 7. Pruebas y validaciones de partida
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run build`; en `apps/api`: `test:external-contacts-import-file`, `test:external-contacts`, `test:external-contacts-static`, `test:external-contacts-di`, `test:double-opt-in`, `test:double-opt-in-static`, `test:web-subscriptions`, `test:web-marketing-captation`, más los de M1–M5.1 (`test:marketing-campaigns*`, `test:web-marketing-*`, `test:m3-consent`, `test:marketing-eligibility-batch`, `test:consent-*`, `test:contacts-*`). Todas unitarias o estáticas; **NO EJECUTADO** todo lo que requiera PostgreSQL/Redis/BullMQ/SMTP/HTTP/navegador.

## 8. Entorno
Windows + Git Bash, sin Python. El doble `contacts-fake-prisma.util.ts` (con triggers/CHECK reimplementados, incluidos los de `ContactImport` y `ContactConfirmationRequest`) **no es PostgreSQL**. En la herramienta de shell, las comillas invertidas dentro de `heredoc`/`node -e` y los `\n` de literales se alteran: escribir ficheros con las herramientas de edición (o con un script escrito con `Write`). Los ficheros de `apps/web` suelen tener CRLF. No ejecutar `prisma format`. Las dependencias de importación están fijadas: `csv-parse` 7.0.3 y `read-excel-file` 9.3.17.

## 9. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy, aplicación de migraciones ni envíos reales). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M5_3_HANDOFF.md` y `docs/audits/M5_2_CIERRE.md`. Respeta los cambios ajenos y los 2 stashes. Autorizo iniciar **M5.3**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §7 y propón un plan por slices (objetivos en la interfaz, segmentación avanzada y audiencias mixtas, campañas de captación sobre el motor existente, indicadores) **sin migraciones nuevas salvo que las justifiques y yo las apruebe**.
