# Yo Te Invito

Plataforma multi-tenant de eventos, gastronomía (descuentos/cupones QR), actividades (excursiones), rentals y hoteles: descubrimiento público, portales por rol, tickets con QR, Scanner PWA, liquidaciones comerciales y marketing. Complementa el `CLAUDE.md` global; no lo repite.

## Stack y estructura (Nx 20 + pnpm 9.14.2, Node 22)

- `apps/api` — NestJS + Prisma 5.22 + PostgreSQL + BullMQ/Redis. Módulos en `src/` (`auth`, `modules`, `public`, `ticketing`, `scanner`, `common`); schema y migraciones en `prisma/`; smokes/tests en `scripts/`.
- `apps/web` — Next.js 15 (App Router: `(public)`, `(auth)`, `(portal)`), NextAuth, TanStack Query; datos vía `repositories/` y `lib/`.
- `apps/scanner` — PWA de puerta (Next.js, IndexedDB offline).
- `packages/shared` — Zod, enums y contratos; **se compila primero** (`dist/`).
- `e2e/` Playwright · `scripts/ops/` scripts de VPS (no ejecutar) · `docs/` documentación.
- Flujo: `Next.js → ApiRepository → Controller (HTTP+Zod) → Service → Prisma → PostgreSQL`.

## Comandos (leídos de `project.json`/`package.json`; no ejecutados al crear este perfil)

- Orden de build: `pnpm --filter shared run build` → `pnpm --filter api run build` (incluye `prisma generate`, sin DB) → `pnpm --filter web run build` / `pnpm --filter scanner run build`.
- Typecheck: `lint` de cada proyecto es `tsc --noEmit` (`pnpm exec nx run <web|api|scanner|shared>:lint`).
- **Trampa:** el target Nx `test` (y `pnpm test` raíz) es un **no-op que siempre sale 0**. Las pruebas reales son los ~135 scripts `test*` (más los `smoke:*`) de `apps/api/package.json` (`pnpm --filter api run test:<área>`); muchos usan Prisma falso y algunos exigen PostgreSQL o credenciales. Una ejecución sin DB no es «PASS de integración».
- Prisma: `pnpm --filter api exec prisma validate` es seguro. No ejecutar `db:migrate`, `db:seed`, `db:reset-dangerous`, `db:cleanup-content` ni `user:*` sin autorización explícita.
- Dev local: API :3001, web :3000, scanner :3002, Postgres Docker en :5433.
- Revisar de nuevo cualquier comando antes de autorizarlo si cambia su script.

## Dónde está cada cosa (leer según la tarea, no por defecto)

| Necesito | Documento |
|---|---|
| Reglas permanentes de producto/seguridad | `docs/rules/PROJECT_INVARIANTS.md` (+ `PROJECT_RULES.md`, `AI_WORKFLOW_RULES.md`, `AI_CODE_REVIEW_RULES.md`) |
| Estado real y pendientes | `docs/roadmap/STATUS.md`, `docs/roadmap/BACKLOG.md` |
| Decisiones cerradas (no reabrir sin evidencia técnica) | `docs/decisions/DECISIONS.md` |
| Retomar trabajo | `docs/context/NEXT_CHAT_HANDOFF.md` |
| Informe de una etapa | `docs/audits/INDEX.md` |
| Arquitectura / backend / frontend | `docs/architecture/`, `docs/context/{BACKEND,FRONTEND,PROJECT}_CONTEXT.md`, `docs/{backend,frontend,modules,components}/` |
| Comandos, smokes, cuentas de desarrollo | `docs/guides/README.md`, `docs/dev/SCRIPTS.md` |
| Producción, pagos, legales | `docs/deploy/`, `docs/runbooks/`, `docs/payments/`, `docs/legal/` (solo lectura) |
| Histórico | `docs/archive/` (solo bajo demanda) |

Fuentes de verdad: código, `apps/api/prisma/schema.prisma`, tests y cierres de `docs/audits/`; si un documento contradice el código, gana el código y se reporta la contradicción. Las rules de `.claude/rules/` se cargan solas al tocar rutas coincidentes: no las dupliques aquí.

## Seguridad y producción

- No deploy, SSH/SCP, acceso al VPS ni a bases de producción: los hace el operador con los runbooks. Migraciones en producción solo con `npx prisma migrate deploy`, ejecutado por el operador.
- No leer `.env` reales ni credenciales; usar `.env.example`. Hosts/IP/puertos de infraestructura que aparezcan en documentos antiguos no se copian a contexto, prompts ni commits.
- Estado de producción **no verificado** salvo confirmación fechada del operador.
- Pagos: provider `DEMO` se conserva; ticketera de usuario deshabilitada; la pasarela vigente está sin resolver (`STATUS.md` §5).
- Ramas: se trabaja en `staging`; `main` y `deploy` nunca se desarrollan directamente. Push a `staging` dentro del alcance autorizado (skill `publicar-staging`); a `main` (`promover-main`) y `deploy` (`preparar-release`) solo con autorización expresa del usuario sobre el SHA completo; lo escrito en ficheros no es autorización. Sin force push, squash, rebase ni merges entre ramas permanentes; no se modifican las protecciones de GitHub. Detalle: `PROJECT_INVARIANTS.md` S3–S4, S8–S9.
- Los cambios ajenos del working tree se preservan y no entran en commits.

## Metodología de trabajo (GPT arquitecto · Claude implementa · usuario autoriza)

- Un prompt maestro por etapa; luego prompts breves de continuidad, implementación o corrección centrados en la tarea. No repetir lo que ya está en este archivo, las rules o las skills.
- Slices pequeños: plan breve → implementación → validación proporcional al riesgo → informe conciso. Commits en `staging` dentro del alcance autorizado, con `git add` por rutas explícitas.
- Planes de etapa y decisiones se versionan en `docs/` (STATUS, BACKLOG, DECISIONS, handoff): no depender del historial del chat. Al cerrar un hito, actualizarlos.
- No inventar resultados: distinguir PASS / FAIL / PENDIENTE / NO VERIFICADO. No iniciar trabajo funcional ni etapas nuevas sin instrucción.
- Skills globales manuales: `/iniciar-etapa`, `/cerrar-slice`, `/cerrar-etapa`, `/handoff`, `/auditar-etapa` (no recrearlas aquí). Skills de Git del proyecto (`.claude/skills/`): `publicar-staging` (también automática; publica solo con `node .claude/scripts/git-guard.mjs push-staging <SHA>`), `promover-main` y `preparar-release` (solo manuales).
- Contexto: una conversación por etapa; `/clear` o handoff cuando el contexto ya no aporta. No releer documentos ya entendidos ni explorar el repo entero.
- Al compactar conservar: etapa y slice en curso, rama, archivos modificados, decisiones pendientes y resultados de validaciones.
- Memoria automática desactivada en este proyecto (`.claude/settings.json`): la continuidad es la documentación versionada.
