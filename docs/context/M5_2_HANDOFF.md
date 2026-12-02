# Handoff autosuficiente — M5.2 (contactos externos, importaciones y objetivos comerciales)

Para abrir una conversación nueva sin el contexto de M5.1. **M5.2 se ejecutó y cerró en local** (ver [`../audits/M5_2_CIERRE.md`](../audits/M5_2_CIERRE.md) y [`M5_3_HANDOFF.md`](./M5_3_HANDOFF.md)); este documento se conserva como el handoff de partida. Estado: M5 y **M5.1 cerradas en desarrollo local, QA de integración y de navegador pendientes, envío real deshabilitado** ([`../audits/M5_CIERRE.md`](../audits/M5_CIERRE.md), [`../audits/M5_1_CIERRE.md`](../audits/M5_1_CIERRE.md)). Etiquetas: **[código]** verificado · **[NV]** no verificado/no ejecutado.

## 1. Dónde estás
- Rama `staging` local, **sin push ni deploy**. Siete migraciones acumuladas sin aplicar (`…120000_marketing_role` … `20261202180000_marketing_campaigns`); M5.1 no añadió ninguna. Nunca `migrate dev|reset`, `db push` ni `migrate resolve`; el agente no aplica migraciones.
- Ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`).
- Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `DECISIONS.md` §7 (D-MKT-1…53), [`../modules/marketing-campaigns.md`](../modules/marketing-campaigns.md), [`../modules/marketing-campaigns-portal.md`](../modules/marketing-campaigns-portal.md), [`../modules/contacts.md`](../modules/contacts.md), [`../modules/consent.md`](../modules/consent.md), [`../audits/M5_1_CIERRE.md`](../audits/M5_1_CIERRE.md) y este archivo. Compilar `shared` antes que el resto.

## 2. Qué existe hoy [código]
Portal `/marketing` completo para campañas Email (lista, editor, plantillas, audiencia, confirmación, calendario, resultados, reenvío, remitentes) sobre el motor único de M5; contactos de **solo lectura** (M4); libro de consentimientos (M2.1/M3). Los contactos sin cuenta **no son elegibles** hoy (no hay doble opt-in operativo). Detalle de pantallas, endpoints y permisos: `M5_1_CIERRE` §3–§6.

## 3. Alcance reservado a M5.2 (aprobado en principio; a planificar)
1. **Objetivo comercial** de la campaña: `CAPTACION`, `FIDELIZACION`, `REACTIVACION`, `PROMOCION`, `INSTITUCIONAL`, `PERSONALIZADA`. **No existe en `schema.prisma`**: requiere columna (enum) y **una migración nueva** (sin tocar las históricas), contratos (`createCampaignBodySchema`, `updateCampaignBodySchema`, vistas, `campaignListQuerySchema`), filtro y campo en la lista/editor/detalle, y definir si invalida la confirmación (recomendación: no, como el nombre).
2. **Carga manual de contactos externos** (sin cuenta) y **importación CSV y Excel**: formato, validación, deduplicación por email normalizado (D-MKT-14), límites y vista previa antes de confirmar, auditoría, origen en `ContactInteraction`; **sin** exportación de datos personales.
3. **Doble opt-in** para contactos sin cuenta: el contrato `DoubleOptInTokenRequirements` está preparado (D-MKT-23) pero sin endpoints, correos ni tokens; `GRANTED` por `DOUBLE_OPT_IN` está rechazado hasta implementarlo. Incluye correo de confirmación, tokens (solo hash, expiración, uso único, anti-enumeración, límite Redis) y baja.
4. **Campañas de captación** (invitación a confirmar la suscripción) y **vinculación posterior** de contactos externos con usuarios registrados (D-MKT-14: solo con `emailVerified` y email coincidente; sin fusión).
5. Revisión jurídica (texto de consentimiento, retención D-MKT-19, qué ve Marketing de contactos sin consentimiento) **antes** de datos reales.

## 4. Puntos de enganche en M5.1 [código]
- Audiencia: `CampaignAudienceEstimateService` / `CampaignAudienceService` (filtros congelados + `ContactEligibilityBatchService`); `AudiencePanel.tsx` ya impide direcciones sueltas (`sanitizeAudienceFilters`).
- Lista y formularios: `campaignListQuerySchema`, `CampaignListState` (`campaignsView.ts`), `CampaignsPageClient`, `NewCampaignClient`, `CampaignEditorClient` (pestaña «Datos del envío»). **No hay ningún campo ni filtro de objetivo** en la interfaz (D-MKT-50): agregarlo junto con el backend.
- El calendario ya es neutro al canal (`CalendarEntry.channel`) para WhatsApp (M6).
- **Motor heredado retirado** (D-MKT-54): ya no hay interruptor ni camino de envío; `LEGACY_CAMPAIGN_ENGINE_ENABLED` es obsoleta y `/admin/campaigns` solo ofrece historial (410 `LEGACY_ENGINE_RETIRED` en el resto). El resumen de confirmación ya trae `excludedReasons`.
- `LEGACY_OPT_IN_DISABLED`: el opt-in heredado ya no se puede activar; los consentimientos nuevos van solo por el libro.

## 5. Fuera de alcance de M5.2
Envíos reales sin QA previo, WhatsApp (M6), tracking de aperturas/clics y métricas avanzadas (M7), exportaciones, campañas recurrentes, automatizaciones, backfill de consentimientos.

## 6. Pendientes heredados
QA de integración y de navegador (`M1…M5` y [`../audits/M5_1_QA_STAGING_CHECKLIST.md`](../audits/M5_1_QA_STAGING_CHECKLIST.md)); configuración del operador (`MARKETING_EMAIL_SENDING_ENABLED`, presupuesto, remitentes autorizados, `MARKETING_UNSUBSCRIBE_SECRET`, `API_PUBLIC_URL`); Pendientes aceptados de M5.1 (BACKLOG R-11…R-15: «Atrás» del navegador, flechas del calendario, accesibilidad, responsive, iframe/CSP, QA acumulado); errores preexistentes `web:lint`/`vitest` y `smoke-user-portal.ts(635)` (no corregidos).

## 7. Pruebas y validaciones de partida
`pnpm --filter shared run build`; `pnpm --filter api exec prisma validate`; `pnpm --filter api run build`; en `apps/api`: `test:marketing-campaigns-portal-api`, `test:marketing-campaigns`, `test:marketing-campaign-audience`, `test:marketing-campaign-engine`, `test:marketing-campaigns-di`, `test:web-marketing-{campaigns,editor,preview,planning,static,portal,contacts}`, `test:m3-consent`, `test:marketing-preferences`, más los de M1–M4. Todas unitarias o estáticas; **NO EJECUTADO** todo lo que requiera PostgreSQL/Redis/SMTP/HTTP/navegador.

## 8. Entorno
Windows + Git Bash, sin Python. El doble `contacts-fake-prisma.util.ts` (con triggers/CHECK reimplementados, `OR/contains/orden`) **no es PostgreSQL**. En la herramienta de shell, las comillas invertidas dentro de `heredoc`/`node -e` se alteran: escribir ficheros con las herramientas de edición. Los ficheros de `apps/web` suelen tener CRLF. No ejecutar `prisma format`.

## 9. Prompt de arranque
> Repo de Yo Te Invito, rama `staging` (local; sin push, deploy, aplicación de migraciones ni envíos reales). Lee `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, `docs/context/M5_2_HANDOFF.md` y `docs/audits/M5_1_CIERRE.md`. Respeta los cambios ajenos y los 2 stashes. Autorizo iniciar **M5.2**: ejecuta `/iniciar-etapa`, reejecuta las validaciones del §7 y propón un plan por slices (objetivo comercial con su migración nueva, contactos externos, importación, doble opt-in) **sin modificar migraciones históricas** hasta que yo lo apruebe.
