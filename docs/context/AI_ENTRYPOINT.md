# AI_ENTRYPOINT.md — Índice de contexto

Punto de entrada **breve**. No es obligatorio leer todo `docs/` antes de trabajar: leer lo relevante a la tarea. (Versión completa previa con crónicas V3.1–V3.4: [`../archive/context/AI_ENTRYPOINT_HISTORICO.md`](../archive/context/AI_ENTRYPOINT_HISTORICO.md).)

## 1. Qué leer según la tarea

| Necesidad | Documento |
|---|---|
| Reglas permanentes de producto y seguridad | [`../rules/PROJECT_INVARIANTS.md`](../rules/PROJECT_INVARIANTS.md) |
| Reglas de desarrollo, flujo de trabajo y auto-revisión | [`../rules/PROJECT_RULES.md`](../rules/PROJECT_RULES.md), [`AI_WORKFLOW_RULES.md`](../rules/AI_WORKFLOW_RULES.md), [`AI_CODE_REVIEW_RULES.md`](../rules/AI_CODE_REVIEW_RULES.md) |
| Estado actual y pendientes | [`../roadmap/STATUS.md`](../roadmap/STATUS.md), [`../roadmap/BACKLOG.md`](../roadmap/BACKLOG.md) |
| Decisiones cerradas | [`../decisions/DECISIONS.md`](../decisions/DECISIONS.md) |
| Retomar trabajo (handoff activo) | [`NEXT_CHAT_HANDOFF.md`](./NEXT_CHAT_HANDOFF.md) |
| Informes de cierre/auditoría | [`../audits/INDEX.md`](../audits/INDEX.md) |
| Arquitectura | [`../architecture/`](../architecture/) (`ARCHITECTURE_GUARDRAILS`, `PROJECT_ARCHITECTURE`, `SYSTEM_OVERVIEW`, `FOLDER_STRUCTURE`, `DOMAIN_MODEL`, `CORE_SCHEMA`) |
| Visión de producto / monorepo | [`PROJECT_CONTEXT.md`](./PROJECT_CONTEXT.md) |
| API, Prisma, endpoints | [`BACKEND_CONTEXT.md`](./BACKEND_CONTEXT.md), [`../backend/`](../backend/), [`../api/`](../api/) |
| Web: rutas, repositories, UI | [`FRONTEND_CONTEXT.md`](./FRONTEND_CONTEXT.md), [`../frontend/`](../frontend/), [`../components/`](../components/) |
| Comandos, smokes, E2E, cuentas | [`../guides/README.md`](../guides/README.md), [`../dev/SCRIPTS.md`](../dev/SCRIPTS.md) |
| Producción, infraestructura, runbooks | [`../deploy/`](../deploy/), [`../runbooks/`](../runbooks/) (solo lectura para el agente; los ejecuta el operador) |
| Pagos / Getnet | [`../payments/`](../payments/) (ver contradicción en `STATUS.md` §5) |
| Legales, emails, onboarding | [`../legal/`](../legal/), [`../emails/`](../emails/), [`../onboarding/`](../onboarding/) |
| Plantillas técnicas | [`../guides/templates/README.md`](../guides/templates/README.md) |
| Histórico (no usar para implementar) | [`../archive/`](../archive/) |

## 2. Carpetas clave

```
apps/api/src/       módulos NestJS          apps/api/prisma/   schema + migraciones
apps/api/scripts/   smokes, user:*, tests   apps/web/         Next.js (portales + público)
apps/scanner/       PWA de puerta           packages/shared/  Zod, enums, contratos
e2e/                Playwright              scripts/ops/      scripts de VPS (no npm)
```

## 3. Nota de migración

Las reglas permanentes que vivían en este archivo (pago demo, datos demo, rama, producción, límites de arquitectura, elementos eliminados) están en `docs/rules/PROJECT_INVARIANTS.md`; las decisiones por etapa en `docs/decisions/DECISIONS.md`; el estado en `docs/roadmap/STATUS.md`. En la Etapa 3 (Slice 3) este índice será reemplazado/complementado por `CLAUDE.md` en la raíz.
