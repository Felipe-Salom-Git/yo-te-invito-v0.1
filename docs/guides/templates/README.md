# Plantillas técnicas

Plantillas de patrones de código y documentación. Úsalas como punto de partida cuando se crea un módulo nuevo; el código existente en `apps/` prevalece si difiere (contrastar antes de copiar).

| Plantilla | Para qué |
|---|---|
| [ENDPOINT_TEMPLATE.md](./ENDPOINT_TEMPLATE.md) | Endpoints HTTP: validación Zod, controller, respuestas, errores |
| [SERVICE_TEMPLATE.md](./SERVICE_TEMPLATE.md) | Services NestJS: lógica de negocio, orquestación |
| [REPOSITORY_TEMPLATE.md](./REPOSITORY_TEMPLATE.md) | Acceso a datos con Prisma: queries, paginación, filtros |
| [ERROR_HANDLING_TEMPLATE.md](./ERROR_HANDLING_TEMPLATE.md) | Tipos de error y mapeo a respuestas HTTP |
| [FRONTEND_COMPONENT_TEMPLATE.md](./FRONTEND_COMPONENT_TEMPLATE.md) | Componentes React/Next.js (UI separada de lógica) |
| [HOOK_TEMPLATE.md](./HOOK_TEMPLATE.md) | Custom hooks (inputs, outputs, loading, errores) |
| [DOCS_TEMPLATE.md](./DOCS_TEMPLATE.md) | Documentación de módulo/componente (`docs/modules`, `docs/components`) |

Reglas de uso: [`docs/rules/PROJECT_RULES.md`](../../rules/PROJECT_RULES.md) (antiduplicación, límite de 300–400 líneas, documentación obligatoria) y [`docs/rules/AI_WORKFLOW_RULES.md`](../../rules/AI_WORKFLOW_RULES.md).

> Nota de migración (Etapa 3): las plantillas de prompts para Cursor/Antigravity (`PROMPT_HEADER`, `TASK_PROMPT_TEMPLATE`) y su guía se retiraron; su contenido (orden de lectura, formato de plan de ejecución, restricciones por capa) ya está en `docs/rules/`. Una `MODULE_TEMPLATE.md` mencionada en la guía antigua nunca existió en el repositorio.
