# Handoff autosuficiente — M5.1 (portal visual de campañas Email)

> **Superado:** M5.1 se ejecutó y cerró en local; ver [`../audits/M5_1_CIERRE.md`](../audits/M5_1_CIERRE.md) y [`M5_2_HANDOFF.md`](./M5_2_HANDOFF.md). Este archivo se conserva como contexto de arranque.

Para abrir una conversación nueva sin el contexto de M5. **M5.1 NO se inició** y requiere aprobación expresa. Estado: M5 **cerrada en desarrollo local, QA de integración pendiente, envío real deshabilitado** ([`../audits/M5_CIERRE.md`](../audits/M5_CIERRE.md)). Etiquetas: **[código]** verificado en el repositorio · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**. Migraciones sin aplicar: `…120000_marketing_role`, `…130000_marketing_staff_account`, `…140000_contact_base`, `…150000_commercial_consent_ledger`, `…160000_m3_consumer_onboarding`, `…170000_marketing_segments`, `20261202180000_marketing_campaigns`. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones.
- Ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes. `packages/shared/src/benefit-settlement-operations.assert.ts`: solo diferencia CRLF en disco.
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `DECISIONS.md` §7 (D-MKT-1…47), [`../modules/marketing-campaigns.md`](../modules/marketing-campaigns.md), [`../modules/rate-limiter.md`](../modules/rate-limiter.md), [`../audits/M5_CIERRE.md`](../audits/M5_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe de M5 [código] (todo backend; no hay interfaz)
API `/marketing/*` (guards `JwtOrDevAuthGuard` + `MarketingGuard`; `Cache-Control: private, no-store`; errores `{code, message, details?}`):
| Ruta | Quién |
|---|---|
| `GET/POST /campaigns`, `GET/PATCH /campaigns/:id`, `POST /:id/duplicate`, `/reopen`, `/archive` | MARKETING escribe lo propio; ambos leen |
| `GET /campaigns/:id/confirmation-preview?mode=&scheduledAt=&timezone=` → `ConfirmationSummary` (asunto, remitente, audiencia, estimados, publicaciones, advertencias, `expectedUpdatedAt`) y `POST /:id/confirm` (`mode NOW|AT`, `expectedUpdatedAt`, `acknowledge:true`) | MARKETING dueño |
| `POST /:id/cancel` · `POST /:id/stop` | cancelar: dueño; detener: ADMIN |
| `GET /:id/metrics` (`CampaignMetrics`) · `GET /:id/recipients?status&page&limit` (correo enmascarado) | ambos |
| `POST /:id/resend` (`recipientIds` ≤ 50, `requestKey`, `acknowledgeDuplicates:true`) | MARKETING dueño |
| `GET/POST/PATCH /templates`, `POST /templates/:id/archive` | MARKETING escribe lo propio; ambos leen |
| `GET/POST/PATCH /senders` | ADMIN gestiona; MARKETING ve los activos y autorizados |
| `GET /publications?contentType=&q=` | ambos (selector de `PUBLICATION`) |
Contratos Zod/TS en `packages/shared/src/marketing-campaigns/` (`campaignBlockSchema` y bloques: heading, paragraph, image, button, divider, publication; `CampaignDetailView`, `ConfirmationSummary`, `CampaignMetrics`, estados y transiciones). El renderizador del servidor (`campaign-renderer.ts`) produce el HTML/texto; para la vista previa desktop/mobile hay que **exponer un endpoint de previsualización** que lo use (no existe aún; `renderCampaignEmail` ya admite `viewport: 'desktop'|'mobile'`).

## 3. Decisiones cerradas que condicionan M5.1 (no reabrir)
D-MKT-1…38 y **D-MKT-39** (MARKETING autónomo; ADMIN solo supervisa, **sin herramienta propia** de crear/editar/programar/enviar), **40** (confirmación explícita), **41** (motor único; retiro visual de lo heredado en M5.1), **42** (reintentos y resultados inciertos), **43** (reenvío manual), **44** (bloques + `PUBLICATION`), **45** (límites), **46** (limitador Redis, falla cerrado), **47** (audiencias, bajas, ventana de gracia 30 min, una migración).

## 4. Alcance reservado a M5.1 (a aprobar)
1. Portal visual de campañas en `/marketing` (secciones «Comunicación» y «Planificación»): lista, borradores, detalle, estados e historial.
2. **Editor de bloques** sin dependencias nuevas (lista ordenable de bloques sobre `campaignBlockSchema`) y **selector de publicaciones** (`/marketing/publications`).
3. Previsualización desktop/mobile (iframe `sandbox` sin scripts con el HTML del servidor).
4. Gestión de plantillas (crear desde campaña, versionado visible).
5. **Calendario** de campañas programadas y zona horaria (`America/Argentina/Buenos_Aires` por defecto).
6. **Confirmación de envío** con el resumen del backend (asunto, remitente, audiencia, estimados, excluidos, fecha, advertencias; invalida al editar).
7. Resultados: métricas SMTP-aceptado (nunca «entregado»), lista enmascarada, **botón de reenvío** con advertencia de duplicados.
8. Vista ADMIN de supervisión: leer, **detener**, gestionar remitentes; **sin** botones de crear/editar/programar/enviar.
9. **Retiro visual** de las herramientas de creación de campañas de ADMIN (`/admin/campanas`: dejar solo el historial) y de la sección heredada «Comunicaciones» de `/me/account` (conservando la baja; considerar rechazar el opt-in heredado de `PATCH /me/marketing-preferences`).
10. Auditoría final y QA de navegador (360 px, claro/oscuro, accesibilidad).

## 5. Fuera de alcance de M5.1
Envíos reales, WhatsApp, tracking de aperturas/clics, métricas avanzadas (M7), exportación de datos personales, importación masiva, doble opt-in para contactos sin cuenta, campañas recurrentes, automatizaciones, backfill, formularios de Actividades/Rentals.

## 6. Requisitos pendientes del operador/usuario
- QA de integración de M1–M5 (`audits/M*_QA_STAGING_CHECKLIST.md`), especialmente `M5_QA_STAGING_CHECKLIST.md` A–I; migraciones solo con `migrate deploy` por el operador.
- Variables del `.env.example` (todo cerrado por defecto): `MARKETING_EMAIL_SENDING_ENABLED`, `MARKETING_EMAIL_DAILY_BUDGET` (0), `MARKETING_ALLOWED_SENDER_ADDRESSES`, `MARKETING_UNSUBSCRIBE_SECRET` (≥ 32), `API_PUBLIC_URL`, límites de reintento, `LEGACY_CAMPAIGN_ENGINE_ENABLED` (cerrado), `REDIS_URL` obligatorio. **Aviso:** el motor heredado quedó cerrado por defecto.
- Revisión jurídica (texto de consentimiento, retención, lo que ve Marketing de contactos sin consentimiento) y verificación SPF/DKIM/DMARC y límites del proveedor.
- Decidir si el tope de 5.000 y el presupuesto inicial se mantienen tras medir.

## 7. Pruebas y validaciones de partida (todas unitarias; ninguna de integración)
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run build` (necesario antes de `test:marketing-campaigns-di`); en `apps/api`: `test:rate-limiter`, `test:marketing-campaign-shared`, `test:marketing-campaigns`, `test:marketing-campaign-audience`, `test:marketing-campaign-engine`, `test:marketing-campaigns-di`, más los de M1–M4 (`marketing-shared`, `marketing-eligibility-batch`, `marketing-contacts`, `marketing-contacts-static`, `marketing-segments`, `web-marketing-contacts`, `web-marketing-portal`, `consent-*`, `m3-*`, `marketing-preferences`, `admin-campaign-*`, `v34-e32-auth-unit`, `web-e32-auth-refresh`, `web-public-freshness`). Builds `shared/api/web/scanner` y lint de `shared/api/scanner`. **FAIL preexistentes:** `web:lint` (`vitest`) y el error de sintaxis de `scripts/smoke-user-portal.ts(635)`. **NO EJECUTADO:** todo lo que requiera PostgreSQL/Redis/SMTP/HTTP/navegador.

## 8. Entorno
Windows + Git Bash, sin Python. Las pruebas usan `apps/api/scripts/contacts-fake-prisma.util.ts` (incluye las tablas de campañas, CHECK/triggers/bloqueos de fila reimplementados), `marketing-read-fake.util.ts` y `marketing-campaigns-fixture.util.ts` (proveedor y cola simulados): **no son PostgreSQL, Redis ni SMTP**. `tsx` no emite metadatos de decoradores: por eso la prueba de cableado DI lee `dist`. Si el editor muestra errores de tipos de Prisma, `pnpm --filter api exec prisma generate` y reiniciar el servidor TS; la verdad es `tsc --noEmit`/`nx run api:lint`. En la herramienta de shell, las barras invertidas y las comillas invertidas dentro de `heredoc`/`node -e` se alteran: escribir ficheros con las herramientas de edición. No ejecutar `prisma format`.

## 9. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy, aplicación de migraciones ni envíos reales). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M5_1_HANDOFF.md` y `docs/audits/M5_CIERRE.md`. Respeta los cambios ajenos y los 2 stashes. Autorizo iniciar **M5.1 — portal visual de campañas**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §7 y propón un plan por slices **sin tocar `schema.prisma` ni migraciones** hasta que yo lo apruebe.
