# Yo Te Invito — Handoff activo

**Rama del producto:** `feat/v1-s03-api-foundation` · **HEAD funcional de referencia:** `52033cd` (2026-11-28; sin cambios de código desde entonces).
**Etapa 3 (migración a Claude Code):** completada e **integrada localmente** en `feat/v1-s03-api-foundation` por fast-forward (commits `a5e305f`, `05ba9d6`, `bda5f95`, `0283cd4`, `5a9a072` + commit de registro de integración; ver `git log`). Solo documentación y configuración. **Sin push** (`origin/feat` en `52033cd` según la ref local) y sin merge a `main`; la rama `chore/claude-code-workspace` se conserva.
**Entorno de trabajo:** perfil en `CLAUDE.md`, `.claude/rules/` (por ruta) y `.claude/settings.json` (permisos exactos, memoria automática off, plugin `typescript-lsp`); guía: [`../guides/CLAUDE_CODE_WORKFLOW.md`](../guides/CLAUDE_CODE_WORKFLOW.md). Cambios previos del usuario sin commitear en el working tree (`packages/shared/src/benefit-settlement-operations.assert.ts`, `.cursorignore`): no son de la Etapa 3.
**Infraestructura Git/Claude (S4, completa y publicada en `origin/staging` = `3455c63`):** trabajo en `staging`; skills `publicar-staging` (auto), `promover-main` y `preparar-release` (solo manuales); publicación en staging solo vía `node .claude/scripts/git-guard.mjs push-staging <SHA>`; evidencias en `.validation/<SHA>.json`. Informe y pendientes: [`../audits/INFRA_S4_SKILLS_PERMISOS_GIT.md`](../audits/INFRA_S4_SKILLS_PERMISOS_GIT.md), `BACKLOG` L. **F1 instalada** (asks `smoke*`/`db*`/`user*` y `git fetch` a ramas protegidas; settings idéntico a `settings.project.s45.proposed.json`); su efecto post-instalación es NV (validado con overlay antes de instalar). **S5 (2026-11-30, cerrada):** el operador cambió el repositorio del VPS de producción (`/opt/yoteinvito`) a la rama `deploy` en el mismo commit `5c854f9`, sin tocar servicios (informe [`../audits/INFRA_S5_PRODUCCION_A_DEPLOY.md`](../audits/INFRA_S5_PRODUCCION_A_DEPLOY.md), runbook §26, `D-PRD-5`). `.validation/production.json` (local): `vps_repo = 5c854f9`, `deployed_verified = null` (SHA ejecutado **NV**). **Para S6:** no iniciar sin instrucción; candidatos en `BACKLOG` L3 (VPS de staging), L7 (verificar versión ejecutada) y L8; los cambios ajenos del working tree siguen sin tocar.
**Marketing M1 (CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; rama `staging`, sin push):** rol MARKETING de staff interno, administración ADMIN, `/marketing/login`, portal `/marketing` y separación staff/consumidor; commits `b97fc83`…`613c878` + cierre documental; **2 migraciones sin aplicar** (`20261202120000_marketing_role`, `20261202130000_marketing_staff_account`); decisiones D-MKT-5..11; integración NO EJECUTADA. Cierre: [`M1_CIERRE`](../audits/M1_CIERRE.md) · auditoría: [`M1_AUDITORIA_INTEGRAL`](../audits/M1_AUDITORIA_INTEGRAL.md) · QA staging: [`M1_QA_STAGING_CHECKLIST`](../audits/M1_QA_STAGING_CHECKLIST.md) · **M1.1 (hardening, S1–S4 hechos y cerrados en desarrollo local):** [`M1_1_HARDENING_CIERRE`](../audits/M1_1_HARDENING_CIERRE.md), `c8c9f02`…`145469e`, D-MKT-12; el QA de staging tiene requisitos bloqueantes (checklist §B). **M2 — base de contactos (CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; `8b417fc`…`07e47cb` + cierre; migración `20261202140000_contact_base` sin aplicar; D-MKT-13..18):** [`M2_CIERRE`](../audits/M2_CIERRE.md) · [`modules/contacts`](../modules/contacts.md) · QA [`M2_QA_STAGING_CHECKLIST`](../audits/M2_QA_STAGING_CHECKLIST.md). **M2.1 — consentimientos (CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; `988b87e`…`e02185e` + cierre; migración `20261202150000_commercial_consent_ledger` sin aplicar; D-MKT-19..24; servicios internos sin integrar, audiencia nueva = 0):** [`M2_1_CIERRE`](../audits/M2_1_CIERRE.md) · [`modules/consent`](../modules/consent.md) · QA [`M2_1_QA_STAGING_CHECKLIST`](../audits/M2_1_QA_STAGING_CHECKLIST.md). **M3 — registro, perfiles y captación de contactos (CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; `e5f13f5`…cierre; migración `20261202160000_m3_consumer_onboarding` sin aplicar; D-MKT-25..31; registro 18+, onboarding Google, «Completá tu perfil», consentimiento del titular; worker y audiencias intactos, audiencia nueva = 0):** [`M3_CIERRE`](../audits/M3_CIERRE.md) · [`modules/consumer-profile`](../modules/consumer-profile.md) · QA [`M3_QA_STAGING_CHECKLIST`](../audits/M3_QA_STAGING_CHECKLIST.md). Próxima etapa (sin iniciar, requiere aprobación): [`M4_HANDOFF`](./M4_HANDOFF.md).
**Marketing M4 (CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN Y RENDIMIENTO PENDIENTES; rama `staging`, sin push):** CRM de solo lectura para ADMIN/MARKETING, segmentos compartidos dinámicos, vista de destinatarios sin descarga e indicadores reales; **1 migración sin aplicar** (`20261202170000_marketing_segments`); cierre [`../audits/M4_CIERRE.md`](../audits/M4_CIERRE.md), QA [`../audits/M4_QA_STAGING_CHECKLIST.md`](../audits/M4_QA_STAGING_CHECKLIST.md), handoff de M5 [`M5_HANDOFF.md`](M5_HANDOFF.md).
**Marketing M5 (CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE; ENVÍO REAL DESHABILITADO; rama `staging`, sin push):** campañas Email del portal Marketing (backend): limitador Redis, plantillas de bloques, `PUBLICATION`, remitentes autorizados, confirmación explícita, audiencias desde filtros congelados, bajas por token derivado, motor con reconciliador y reintentos, reenvío manual y métricas; **1 migración sin aplicar** (`20261202180000_marketing_campaigns`); motor heredado cerrado por defecto; decisiones D-MKT-39…47; cierre [`../audits/M5_CIERRE.md`](../audits/M5_CIERRE.md), QA [`../audits/M5_QA_STAGING_CHECKLIST.md`](../audits/M5_QA_STAGING_CHECKLIST.md), handoff de M5.1 [`M5_1_HANDOFF.md`](M5_1_HANDOFF.md).
Estado consolidado: [`../roadmap/STATUS.md`](../roadmap/STATUS.md) · Pendientes: [`../roadmap/BACKLOG.md`](../roadmap/BACKLOG.md) · Decisiones: [`../decisions/DECISIONS.md`](../decisions/DECISIONS.md) · Reglas: [`../rules/`](../rules/) · Informes: [`../audits/INDEX.md`](../audits/INDEX.md).
Versión completa anterior (tablas de commits, Etapas 4–9 de V3.3, G7–G12): [`../archive/context/NEXT_CHAT_HANDOFF_HISTORICO.md`](../archive/context/NEXT_CHAT_HANDOFF_HISTORICO.md).

## 1. Stack y comandos

Nx + pnpm; `apps/web` (Next.js 15), `apps/api` (NestJS + Prisma + PostgreSQL + BullMQ/Redis), `apps/scanner` (PWA), `packages/shared`. Flujo: `User → Next.js → ApiRepository → Controller → Service → Prisma → PostgreSQL`.

Validación habitual (orden: `shared` antes de la API):

```bash
pnpm --filter shared run build
pnpm --filter api run build
pnpm --filter scanner run build
pnpm --filter web run build
pnpm --filter api exec prisma validate
```

Tests por área (`pnpm --filter api run <script>`), según el cierre de cada etapa. V3.4: `test:gastro-unlimited-claims`, `test:v34-gastro-unlimited-claims-db` (PostgreSQL), `test:web-gastro-another-qr`, `test:v34-e32-auth-unit`, `test:web-e32-auth-refresh`, `test:v34-e32-auth-http` (PostgreSQL + multi-instancia). Catálogo completo: `guides/DEVELOPER_SCRIPTS_GUIDE.md`, `dev/SCRIPTS.md` (`apps/api/package.json` tiene ~200 scripts; muchos tocan DB: revisar antes de ejecutar).
`test:activity-coupon-scan` PASS = dispatch/unit, **no** integración DB. `benefit-settlements:audit-integrity` es read-only (exit 2 si hay ERROR).

## 2. Producción (según operador/doc; no verificado)

- Cabecera del handoff previo (2026-11-28): V3.4 E1–E3 desplegados en `b6e67ff` con la migración #115; E3.1, E3.2 y la revisión pre-deploy solo en local; única migración pendiente en prod: **#116** `20261128150000_auth_refresh_sessions`.
- Migraciones solo con `npx prisma migrate deploy`. Deploy y acceso al VPS los ejecuta el operador con `deploy/DONWEB_PRODUCTION_RUNBOOK.md`; el push a `staging` lo hace el guard y `main`/`deploy` solo con autorización expresa (`PROJECT_INVARIANTS` S3, S8).
- Nota local: el Postgres local registra `20260324103000_referrer_self_onboarding_fields`, que no está en el repositorio (histórica); no resolver automáticamente.

## 3. V3.4 — estado y reglas a respetar

| Etapa | Estado | Cierre |
|---|---|---|
| E1 QR gastro sin límite comercial | Completa; migración 115 (relajante) | `audits/V3_4_E1_GASTRO_UNLIMITED_QR_CLOSING.md` |
| E2 Mapa gastro interactivo | Completa, sin migraciones; pendiente smoke con key real de Google | `audits/V3_4_E2_GASTRO_MAP_CLOSING.md` |
| E3 Caché, PWA e instalación | Completa, sin migraciones; pendiente QA en dispositivos | `audits/V3_4_E3_CACHE_PWA_UPDATES_CLOSING.md` |
| E3.1 Hotfix locales gastro / sesión vencida | Completa local; deploy solo web | `audits/V3_4_E3_1_GASTRO_PUBLIC_CACHE_HOTFIX.md` |
| E3.2 Renovación segura de sesión | Completa local; migración 116 | `audits/V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`, `…_SECURITY_PREDEPLOY_REVIEW.md` |

**E3.2:** nunca guardar/exponer `refreshToken` en claro (DB, `session.user`, logs, `localStorage`); nunca reintentar mutaciones ya enviadas; verificar usuario activo y rol/tenant en DB en guards y refresh; no extender `absoluteExpiresAt`; Scanner respeta `isScannerBusy()` y offline; retirar compatibilidad legacy sin `sid` vía `AUTH_LEGACY_JWT_UNTIL`.
**E3.1:** un error de carga nunca se muestra como vacío (`resolveCategoryLandingStatus`); «Reintentar» recarga solo queries fallidas; un 401 no se reintenta (`shouldRetryQuery`); `ApiSessionExpiryWatcher` termina la sesión una vez, sin `setInterval`; `OptionalJwtOrDevAuthGuard` no degrada a invitado; umbral ≥5 solo en rails extra, no en la subcategoría elegida.
**E3:** fetches públicos del servidor con `PUBLIC_SERVER_FETCH_INIT` (nunca `next.revalidate` para contenido editable); sin `no-store` en bloque ni todo dinámico; claves públicas nuevas pasan `isPublicContentQueryKey` (agregar casos a `test:web-public-freshness`), las de portal no; nunca recarga automática ni `skipWaiting`; el scanner no se actualiza con `useReportScannerBusy` activo; `beforeinstallprompt` solo en el script de `<head>`; no cambiar el `id` del manifest (`/home`).
**E2:** un pin por `GastroProfile`; visible = `ACTIVE` + `publicEventId` + mismo tenant + coordenadas válidas; no geocodificar ni inventar; no segundo loader de Google (`useGoogleMaps`); marcador = PNG oficial; payload sin datos privados; descuentos vía `publicGastroDiscountsVisibleWhere`.
**E1:** no reintroducir único `(discountId, email)`; dedupe solo por `requestKey`; la ventana antiabuso es protección técnica, no cupo; las solicitudes no crean `GastroDiscountValidation` ni importes; cortesías y Actividades conservan unicidad por email.

## 4. Antecedentes V3.3 (resumen; detalle en `DECISIONS.md` y el handoff histórico)

Etapas 1–9 (UX pública, avatar, Scanner V3, gastro multi-local, descuentos V3, QR Studio, Actividades + cupones, campañas, liquidaciones/ledger), expansión Gastro G1–G12 (cortesías G8, UX G9, acuerdos por descuento G10, UX G11, G12.1–G12.4). Producción: G7.11–G9 y G10/G11 desplegados según el operador (2026-11-02); G12 desplegado con migraciones 113 y 114. QA manual de todo lo anterior sigue acumulada ([`BACKLOG.md`](../roadmap/BACKLOG.md) §B). Handoff de pagos: [`NEXT_CHAT_GETNET_WEBCHECKOUT_HANDOFF.md`](./NEXT_CHAT_GETNET_WEBCHECKOUT_HANDOFF.md) (ver contradicción en `STATUS.md` §5).

## 5. Riesgos conocidos y verificación de comandos

- `nx test` / `pnpm test` son **no-op** (siempre 0): no sirven de evidencia. Reales: scripts `test*` de `apps/api` (revisar cuáles tocan DB). Autorizados sin prompt: `nx run {shared,api,web,scanner}:lint`, `shared build` y 6 tests puros (ver `.claude/settings.json`).
- `web:lint` falla por un error preexistente en `lib/categories/subcategoryRailThreshold.test.ts` (sin Vitest).
- Producción **no verificada**; Getnet/pasarela sin resolver (`STATUS.md` §5); información de acceso al VPS en documentos antiguos (`BACKLOG` E8).
- Builds, lint, `prisma validate/generate` y los 110 tests seguros se ejecutan sin pedir permiso (S4.4); piden confirmación `install/add`, `prisma migrate/db`, `smoke`, `e2e`, los 27 tests sensibles y todo push directo. `nx test` sigue siendo no-op.

## 6. Próximo paso

**Etapa Mapa gastronómico (mejoras UX, S1–S5): implementación completa en local, NO lista para producción.** Commits `485cb42`…`d0ecd4e` (+ docs de cierre). Cierre: [`MAPA_UX_CIERRE`](../audits/MAPA_UX_CIERRE.md) · auditoría: [`MAPA_UX_AUDITORIA_ETAPA`](../audits/MAPA_UX_AUDITORIA_ETAPA.md). Pendiente (BACKLOG B4/E9): QA con Google Maps real e iOS, diagnóstico de portadas reales en staging, arnés de QA fuera del repo. Entorno local: Docker/Postgres :5433 operativo, migraciones al día (116). Handoff dedicado: [`NEXT_CHAT_MAPA_UX_HANDOFF`](./NEXT_CHAT_MAPA_UX_HANDOFF.md). Esperar autorización del operador para staging/despliegue.

No hay un único «siguiente paso» decidido. Líneas abiertas para que el operador y ChatGPT elijan: [`BACKLOG.md`](../roadmap/BACKLOG.md) (A. deploy E3.1/E3.2 con migración 116; B. QA acumulada; D. decisiones de Eventos y pasarela). No iniciar ninguna etapa funcional sin instrucción explícita; no hacer push/deploy desde el agente.
