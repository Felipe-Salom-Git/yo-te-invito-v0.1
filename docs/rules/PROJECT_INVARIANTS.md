# PROJECT_INVARIANTS.md — Reglas permanentes de Yo Te Invito

Reglas de aplicación permanente extraídas de `AI_ENTRYPOINT.md` y `NEXT_CHAT_HANDOFF.md` (migración Etapa 3, Slice 2). Complementan `PROJECT_RULES.md`, `AI_WORKFLOW_RULES.md` y `AI_CODE_REVIEW_RULES.md`. El texto original completo, con su contexto histórico, está en [`docs/archive/context/AI_ENTRYPOINT_HISTORICO.md`](../archive/context/AI_ENTRYPOINT_HISTORICO.md) y [`docs/archive/context/NEXT_CHAT_HANDOFF_HISTORICO.md`](../archive/context/NEXT_CHAT_HANDOFF_HISTORICO.md). Decisiones de dominio (con motivo y origen): [`docs/decisions/DECISIONS.md`](../decisions/DECISIONS.md).

## 1. Seguridad y operación

| # | Regla |
|---|---|
| S1 | No commitear secretos. `.env` solo local; usar `.env.example`. |
| S2 | Producción: migraciones **solo** con `npx prisma migrate deploy` (en `apps/api`). Nunca `pnpm db:migrate`, `pnpm db:reset-dangerous` ni `pnpm db:cleanup-content` contra producción (salvo emergencia documentada y autorizada por el operador). |
| S3 | Push y deploy los ejecuta el operador siguiendo `docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md` y los runbooks de etapa. El agente no hace push ni deploy ni accede al VPS. |
| S4 | Rama de trabajo del producto: `feat/v1-s03-api-foundation`. No tocar `main` sin instrucción explícita. `development` fue eliminada; no recrearla ni mergear spikes. |
| S5 | No iniciar una etapa funcional nueva sin instrucción explícita del operador. |
| S6 | Nunca marcar PASS una verificación que no se ejecutó (DB integration, Redis, SMTP live, QA manual). Registrar «NO EJECUTADO» / «NO VERIFICADO». |
| S7 | Comandos de datos peligrosos (`db:reset-dangerous`, `db:cleanup-content`, scripts `user:*` destructivos) requieren confirmación explícita; no ejecutarlos para probar. |

## 2. Producto y datos

| # | Regla |
|---|---|
| P1 | **Pago demo sí:** `POST /public/payments/:id/demo-confirm` y provider `DEMO` en checkout no se eliminan. |
| P2 | **Datos demo automáticos no:** sin `demo:seed`, `demo:load`, LocalDB ni usuarios `@demo.local` por defecto. Smokes/E2E exigen credenciales explícitas (`SMOKE_*`, `E2E_*`). |
| P3 | La cuenta maestra del operador se preserva en `db:cleanup-content` y scripts; no borrarla (ver `docs/guides/DEVELOPER_USERS.md`). |
| P4 | La ticketera para usuarios/productoras está deshabilitada en UI (`TICKETING_CREATION_ENABLED = false` en `apps/web/lib/producer/ticketing-config.ts`; el flujo publicitario sigue operativo). Estado de la pasarela de pagos: ver `docs/roadmap/STATUS.md`. |
| P5 | Tickets/órdenes pagadas se emiten **solo** vía `OrderFulfillmentService` (`GetnetReconciliationService`); no emitir tickets por otro camino. |
| P6 | No reintroducir lo eliminado: `demo:seed`/`demo:load`/`cleanup-demo`, `lib/local-db/*`, `lib/auth/demo-users.ts`, rutas `/dev/seed`, `/dev/local-db`, marketplace `/reventa` y módulo API `resale`, rutas web propias de auth/admin (`app/api/admin/*` y rutas de login custom): auth y admin pasan por NestJS; en web solo existe el handler NextAuth `app/api/auth/[...nextauth]` (verificado en código). |
| P7 | Clave técnica `excursion` se mantiene (copy público «Actividades»; rutas `/excursiones/*`). Tenant público por defecto: `tenant-demo`. |

## 3. Arquitectura (límites que no se rompen)

| # | Regla |
|---|---|
| A1 | Flujo: `User → Next.js → ApiRepository → NestJS Controller → Service → Prisma → PostgreSQL`. Controllers: solo HTTP + Zod. Services: lógica de negocio. Prisma: solo persistencia. |
| A2 | Sin `fetch` directo ni `localStorage` en componentes web: usar repositories. |
| A3 | Cambios de UX de Rentals no deben alterar el comportamiento de detalle de eventos/gastro/excursiones (componentes específicos de rental). |
| A4 | No inventar modelos Prisma: leer `apps/api/prisma/schema.prisma`. |
| A5 | Autorización siempre en el servidor (rol, tenant, membership); `?profileId=` es contexto de navegación, no autorización. |
| A6 | Transaccional ≠ marketing: `EmailQueueService`/`emails` y `UserNotificationsService` no son campañas. |
| A7 | Dinero: `BigInt` en centavos (Prisma), `string` en API, `Decimal` para multiplicadores, redondeo half-up. CASH ≠ BARTER (nunca sumarlos como «cobrado»). |

## 4. Auth y sesión (V3.4-E3.2)

- Nunca guardar ni exponer `refreshToken` en texto plano (DB, `session.user`, logs, `localStorage`).
- Nunca reintentar automáticamente mutaciones `POST/PUT/PATCH/DELETE` ya enviadas.
- Verificar en DB, en guards y refresh, usuario activo y rol/tenant vigentes.
- No extender `absoluteExpiresAt`. Scanner: respetar `isScannerBusy()` y modo offline (`ScannerOfflineDB` intacto).
- La compatibilidad con JWT legacy sin `sid` se retira vía `AUTH_LEGACY_JWT_UNTIL`.

## 5. Mantenimiento de documentación

- Al cerrar un hito: actualizar `docs/roadmap/STATUS.md` y `docs/roadmap/BACKLOG.md`; si hay decisión cerrada, `docs/decisions/DECISIONS.md`; el informe de cierre va en `docs/audits/` y se agrega a `docs/audits/INDEX.md`.
- Scripts nuevos: documentar en `docs/guides/DEVELOPER_SCRIPTS_GUIDE.md` y `docs/dev/SCRIPTS.md`; evitar nombres ambiguos (`reset`, `seed`, `demo` sin calificador); marcar riesgo DB.
- Archivos de ~300–400 líneas máximo; reutilizar antes de crear (ver `PROJECT_RULES.md` §7 y §9).
