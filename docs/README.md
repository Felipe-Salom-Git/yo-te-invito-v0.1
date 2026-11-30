# Documentación — Yo Te Invito

Índice de `docs/`. **No es obligatorio leer todo antes de trabajar**: consultar lo relevante a cada tarea (estado actual → reglas → documentación específica; histórico solo bajo demanda).

## Punto de partida

| Qué | Dónde |
|---|---|
| Estado actual (implementado / validado / desplegado / pendiente) | [roadmap/STATUS.md](roadmap/STATUS.md) |
| Pendientes vigentes | [roadmap/BACKLOG.md](roadmap/BACKLOG.md) |
| Decisiones técnicas cerradas | [decisions/DECISIONS.md](decisions/DECISIONS.md) |
| Handoff activo para retomar trabajo | [context/NEXT_CHAT_HANDOFF.md](context/NEXT_CHAT_HANDOFF.md) |
| Índice de contexto por tarea | [context/AI_ENTRYPOINT.md](context/AI_ENTRYPOINT.md) |
| Informes de cierre y auditorías (índice) | [audits/INDEX.md](audits/INDEX.md) |

> Instrucciones esenciales del asistente: [`CLAUDE.md`](../CLAUDE.md) (raíz) y `.claude/rules/` (reglas por ruta, operativas; la fuente de reglas sigue siendo `docs/rules/`). El antiguo «AI Bootstrap» de 9 documentos fue retirado.

## Reglas — `rules/`

- [PROJECT_RULES.md](rules/PROJECT_RULES.md) — reglas de desarrollo (impacto mínimo, dependencias, Prisma, Git, API/Zod, nombres, tamaño de archivos, definición de hecho)
- [AI_WORKFLOW_RULES.md](rules/AI_WORKFLOW_RULES.md) — flujo de trabajo del asistente
- [AI_CODE_REVIEW_RULES.md](rules/AI_CODE_REVIEW_RULES.md) — auto-revisión antes de proponer cambios
- [PROJECT_INVARIANTS.md](rules/PROJECT_INVARIANTS.md) — reglas permanentes de producto, seguridad, operación y arquitectura

## Arquitectura y desarrollo

- `architecture/` — guardrails, arquitectura, sistema, estructura de carpetas, dominio, esquema base ([ARCHITECTURE_GUARDRAILS.md](architecture/ARCHITECTURE_GUARDRAILS.md))
- `backend/`, `api/`, `modules/` — convenciones, contratos y módulos del API
- `frontend/`, `components/` — convenciones y componentes web
- `context/` — contexto de producto, backend y frontend ([PROJECT_CONTEXT.md](context/PROJECT_CONTEXT.md), [BACKEND_CONTEXT.md](context/BACKEND_CONTEXT.md), [FRONTEND_CONTEXT.md](context/FRONTEND_CONTEXT.md)): documentación bajo demanda, no lectura obligatoria
- [guides/templates/README.md](guides/templates/README.md) — plantillas técnicas (endpoints, servicios, componentes…)

## Guías de desarrollo y QA — `guides/`, `dev/`

- [guides/README.md](guides/README.md) — índice de guías vigentes
- [guides/CLAUDE_CODE_WORKFLOW.md](guides/CLAUDE_CODE_WORKFLOW.md) — trabajar con Claude Code (etapas, skills, permisos, handoffs)
- [guides/DEVELOPER_SCRIPTS_GUIDE.md](guides/DEVELOPER_SCRIPTS_GUIDE.md) — manual de comandos (español)
- [guides/SMOKE_TESTS_GUIDE.md](guides/SMOKE_TESTS_GUIDE.md) — smokes API + E2E Playwright
- [dev/SCRIPTS.md](dev/SCRIPTS.md) — referencia técnica breve
- [guides/DEMO_REMOVAL.md](guides/DEMO_REMOVAL.md) — qué se quitó de seeds/demo (el pago demo se mantiene)
- [guides/DEVELOPER_USERS.md](guides/DEVELOPER_USERS.md) — cuentas, roles y entorno local
- [guides/GUIA_PRUEBAS_FLUJOS_Y_API.md](guides/GUIA_PRUEBAS_FLUJOS_Y_API.md) — flujos contra el API
- `dev/Yo_Te_Invito_Checklist_*.md` — checklists por versión (históricos con ítems abiertos no verificados; ver [BACKLOG §J](roadmap/BACKLOG.md))

## Dominio y operación

`payments/` (Getnet, fulfillment), `deploy/` y `runbooks/` (producción: los ejecuta el operador), `legal/`, `emails/`, `onboarding/`, `tickets/`, `user/`, `gastro/`, `hotel/`, `referrals/`, `reviews/`.

## Histórico — `archive/`

`archive/legacy/guides/` (planes y smokes de slices antiguos, **no usar para implementar**: [índice](archive/legacy/guides/README.md)) y `archive/context/` (versiones completas previas de `AI_ENTRYPOINT`, `NEXT_CHAT_HANDOFF` y `CONTEXT_PENDIENTES`).
