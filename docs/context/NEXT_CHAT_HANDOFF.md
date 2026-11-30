# Yo Te Invito — Handoff activo

**Rama del producto:** `feat/v1-s03-api-foundation` · **HEAD funcional de referencia:** `52033cd` (2026-11-28; sin cambios de código desde entonces).
**Etapa 3 (migración a Claude Code):** completada e **integrada localmente** en `feat/v1-s03-api-foundation` por fast-forward (commits `a5e305f`, `05ba9d6`, `bda5f95`, `0283cd4`, `5a9a072` + commit de registro de integración; ver `git log`). Solo documentación y configuración. **Sin push** (`origin/feat` en `52033cd` según la ref local) y sin merge a `main`; la rama `chore/claude-code-workspace` se conserva.
**Entorno de trabajo:** perfil en `CLAUDE.md`, `.claude/rules/` (por ruta) y `.claude/settings.json` (permisos exactos, memoria automática off, plugin `typescript-lsp`); guía: [`../guides/CLAUDE_CODE_WORKFLOW.md`](../guides/CLAUDE_CODE_WORKFLOW.md). Cambios previos del usuario sin commitear en el working tree (`packages/shared/src/benefit-settlement-operations.assert.ts`, `.cursorignore`): no son de la Etapa 3.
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
- Migraciones solo con `npx prisma migrate deploy`. Deploy/push los ejecuta el operador con `deploy/DONWEB_PRODUCTION_RUNBOOK.md`.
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
- Builds `api/web/scanner` y `prisma validate` cargan `.env`: pedirlos con autorización.

## 6. Próximo paso

**Etapa en curso — Mapa gastronómico (mejoras UX), S1→S5 (S1→S5 autorizados por el operador).** S1 Portadas: implementada (`485cb42`), causa raíz en datos reales NO VERIFICADA ([`MAPA_UX_S1_PORTADAS`](../audits/MAPA_UX_S1_PORTADAS.md)). S2 Marcador: implementado, pin nuevo con transparencia real y ancla remedida ([`MAPA_UX_S2_MARCADOR`](../audits/MAPA_UX_S2_MARCADOR.md)). S3 Selección + scroll: implementada ([`MAPA_UX_S3_SELECCION`](../audits/MAPA_UX_S3_SELECCION.md)). S4 Aviso + layout: implementada ([`MAPA_UX_S4_AVISO_LAYOUT`](../audits/MAPA_UX_S4_AVISO_LAYOUT.md)). S5 Modos (normal/expandido/pantalla completa): implementada ([`MAPA_UX_S5_MODOS`](../audits/MAPA_UX_S5_MODOS.md)). Pendiente: corrida final, QA con tiles reales y cierre de etapa.

No hay un único «siguiente paso» decidido. Líneas abiertas para que el operador y ChatGPT elijan: [`BACKLOG.md`](../roadmap/BACKLOG.md) (A. deploy E3.1/E3.2 con migración 116; B. QA acumulada; D. decisiones de Eventos y pasarela). No iniciar ninguna etapa funcional sin instrucción explícita; no hacer push/deploy desde el agente.
