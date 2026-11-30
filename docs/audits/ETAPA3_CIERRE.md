# Etapa 3 — Cierre: migración a Claude Code y reorganización de Yo Te Invito

**Rama:** `chore/claude-code-workspace` · **Base (restauración):** `52033cd1ee7921138509d9a33e2a21c3fc011e75` · Claude Code 2.1.326 · Sonnet 5.5.
**Commits:** `a5e305f` (S1) · `05ba9d6` (S2) · `bda5f95` (S3) · `0283cd4` (S4) · S5 (commit de cierre; hash en `git log -1` de la rama).
Solo documentación y configuración del entorno. Sin push, sin merge, sin acceso a producción, sin migraciones. Evidencia: **[M]** medido · **[R]** reportado por el usuario · **[E]** estimado · **[NV]** no verificado · **[P]** pendiente.

## 1. Auditoría final del alcance [M]

`git diff 52033cd..HEAD` (4 commits): 21 archivos nuevos, 20 modificados, 29 movidos, 9 eliminados.
- **Fuera de `docs/`:** `CLAUDE.md`, `.claude/settings.json`, 7 `.claude/rules/*.md` (nuevos); `.gitignore` y `README.md` (modificados); 5 artefactos retirados del seguimiento (`apps/web/ts_*.txt` ×3, `playwright-report/index.html`, `test-results/.last-run.json`; los archivos locales se conservan).
- **Código funcional, Prisma, migraciones, dependencias (`package.json`, lockfile):** **0 cambios**. Sin credenciales ni IP/puertos nuevos en el diff (búsqueda sobre las líneas añadidas, excluido `docs/archive`). Sin archivos temporales versionados.
- **Configuración global (`~/.claude`) y skills globales:** no tocadas. Reglas globales conservadas (los `deny`/`ask` del proyecto solo añaden).
- **Cambios previos del usuario** (`packages/shared/src/benefit-settlement-operations.assert.ts`, `.cursorignore`): intactos y fuera de todos los commits.
- Cambios fuera de la lista aprobada: ninguno. Corrección propia registrada: error en `PROJECT_INVARIANTS`/`DECISIONS` sobre `app/api/auth` (existe el handler NextAuth), corregido en S3.

## 2. Inventario

- **Creados:** `CLAUDE.md`; `.claude/settings.json`; `.claude/rules/{api-nestjs,prisma-db,web-nextjs,scanner-pwa,auth-security,shared-contracts,tests-qa}.md`; `docs/decisions/DECISIONS.md`; `docs/roadmap/{STATUS,BACKLOG}.md`; `docs/rules/PROJECT_INVARIANTS.md`; `docs/audits/{INDEX,ETAPA3_SLICE1…,ETAPA3_SLICE3…,ETAPA3_SLICE4…,ETAPA3_CIERRE}.md`; `docs/guides/CLAUDE_CODE_WORKFLOW.md`; `docs/guides/templates/README.md`; `docs/archive/context/{AI_ENTRYPOINT,NEXT_CHAT_HANDOFF,CONTEXT_PENDIENTES}_HISTORICO.md`.
- **Reescritos (misma ruta):** `docs/context/AI_ENTRYPOINT.md` (41→3 KB), `NEXT_CHAT_HANDOFF.md` (50→7 KB), `CONTEXT_PENDIENTES.md` y `docs/project/PROJECT_STATUS.md` (punteros).
- **Modificados:** `README.md`, `docs/README.md`, 3 de `docs/rules/` (encuadre Cursor/Antigravity y orden de lectura), `docs/guides/README.md`, `docs/dev/SCRIPTS.md`, `docs/api/ENDPOINTS.md`, `docs/backend/*` (2), `docs/guides/DEVELOPER_SCRIPTS_GUIDE.md`, `docs/deploy/GCS_STORAGE_STRATEGY.md`, `docs/context/PROJECT_CONTEXT.md`, `docs/payments/GETNET_PAYMENTS_AUDIT.md`, `docs/project/ROLES_OBJECTIVES_SPEC.md`, enlaces en 4 archivos de `archive/legacy`, `.gitignore`.
- **Movidos/archivados:** `docs/legacy/` → `docs/archive/legacy/` (29 archivos, historial conservado).
- **Eliminados:** `docs/guides/templates/{PROMPT_HEADER,TASK_PROMPT_TEMPLATE,TEMPLATES_GUIDE_ES}.md` (guía de plantillas técnicas preservada en `templates/README.md`) y el stub `docs/context/Yo_Te_Invito_Checklist_V3_1_Mejoras_Cliente.md`.
- **Consolidados:** decisiones y reglas de `AI_ENTRYPOINT`/`NEXT_CHAT_HANDOFF` → `DECISIONS.md`, `PROJECT_INVARIANTS.md`, `STATUS.md`; 232 pendientes abiertos de `CONTEXT_PENDIENTES` → `BACKLOG.md` (el original íntegro sigue en `archive/context`).
- **Conservados sin cambios:** las 188 auditorías previas, checklists de `docs/dev/` (ítems abiertos), `deploy/`, `runbooks/`, `payments/`, `legal/`, `emails/` y demás dominio.

## 3. Matriz de preservación (conocimiento que afecta mantenimiento, seguridad o continuidad)

| Conocimiento | Ubicación anterior | Ubicación definitiva | Estado |
|---|---|---|---|
| Reglas no negociables (demo, secretos, ramas, prod, límites de arquitectura, elementos eliminados) | `AI_ENTRYPOINT` §0, §7, §10 | `docs/rules/PROJECT_INVARIANTS.md` | Preservado |
| Multi-tenancy, roles, portales, discovery por rol, caché | Entrypoint/handoff/`CORE_SCHEMA` | `DECISIONS.md` §1 (+ `.claude/rules/web-nextjs.md`) | Preservado; vigencia de gating gastro **NV** |
| Auth y sesión (E3.2, scanner username, resend, 401) | Handoff §0, §15 | `DECISIONS.md` §2, `.claude/rules/auth-security.md`, handoff activo §3 | Preservado |
| Gastro multi-local, lifecycle de descuentos, cortesías, QR sin límite, mapa | Handoff §0, §12, §14 | `DECISIONS.md` §3 | Preservado |
| Scanner, QR Studio, cupones de Actividades | Handoff §10, entrypoint | `DECISIONS.md` §4, `scanner-pwa.md` | Preservado; diferidos registrados |
| Tickets (transferencia, multi-fecha, ticketera deshabilitada) | Entrypoint §10, flag en código | `DECISIONS.md` §5 | Preservado; flag verificado en código |
| Acuerdos, liquidaciones, ledger, G10, métricas económicas | Handoff §6, §0 | `DECISIONS.md` §6, `api-nestjs.md` | Preservado |
| Marketing y consentimiento | Handoff §8 | `DECISIONS.md` §7 | Preservado |
| Getnet / pagos | `payments/`, entrypoint | `DECISIONS.md` §8, `STATUS.md` §5 | Preservado; contradicción **abierta** |
| Legales, emails, storage | Entrypoint, `legal/`, `deploy/` | `DECISIONS.md` §9 | Preservado |
| Migraciones y DB | Handoff §4 | `DECISIONS.md` §10, `prisma-db.md` | Preservado; 116 dirs + lock verificados |
| Producción/infra | Runbooks, entrypoint §8 | `DECISIONS.md` §11, `deploy/` (sin tocar) | Preservado; estado **NV** |
| QA y pendientes funcionales | `CONTEXT_PENDIENTES` | `BACKLOG.md` §A–K + histórico íntegro | Preservado; reclasificación de baja actualidad **P** |
| Crónicas V3.1–V3.4, tablas de commits | Entrypoint/handoff | `docs/archive/context/*_HISTORICO.md` | Preservado (bajo demanda) |
| Reglas de revisión/flujo de IA | `docs/rules/*` | Mismos archivos, sin encuadre Cursor | Preservado |
| Checklists por versión | `docs/dev/` | Sin cambios | Preservado |

Verificación mecánica [M]: 21 identificadores técnicos clave (p. ej. `requestKey`, `TOKEN_REUSE`, `PUBLIC_SERVER_FETCH_INIT`, `CREDIT_FROM_SETTLEMENT`, `canScannerAccessActivityCoupon`, `AUTH_LEGACY_JWT_UNTIL`, `OrderFulfillmentService`) aparecen en los documentos definitivos (`decisions/`, `rules/`, `roadmap/`, handoff, `CLAUDE.md`, `.claude/rules/`). No se verificó párrafo a párrafo.

## 4. Comparación antes / después

| Métrica | Antes | Después | Tipo |
|---|---|---|---|
| Archivos `.md` versionados | 444 | ≈461 (+ este informe) | [M] |
| Archivos en `docs/` | 443 | 452 | [M] |
| Tamaño de `docs/` | 3.106.058 B | ≈3.229.600 B | [M] |
| Documentos que mencionan Cursor/Antigravity | 25 | 16 (14 son auditorías/archivo/checklists históricos; 2 operativos: nota de migración y un runbook GCP) | [M] |
| Documentos específicos de Cursor (plantillas de prompts, bootstrap) | 3 plantillas + bootstrap en 2 README | 0 | [M] |
| Documentos duplicados | 4 casos nominales detectados | No remedido (stub eliminado; resto conservado) | [NV] |
| Enlaces Markdown relativos rotos | 5 de 648 | 0 de 964 | [M] |
| Referencias rotas en texto plano | ≥1 (`ARCHITECTURE_GUARDRAILS`, `ROADMAP_BACKEND_V1.2`) | Las 2 resueltas; resto no medido | [NV] |
| Instrucciones permanentes del proyecto | 0 B (solo `CLAUDE.md` global) | `CLAUDE.md` 5.439 B / 56 líneas | [M] |
| Lectura documental habitual (antes: bootstrap de 9 docs) | ≈104 KB, obligatoria | Ninguna obligatoria; conjunto mínimo orientativo ≈21 KB (entrypoint, status, invariants, handoff) | [M] bytes; tokens [NV] |
| Contexto inicial (`/context`) | 37.900 tokens | 39.800 tokens (+1.900) | [R] |
| Memory files | 678 tokens, 1 archivo | 3.200 tokens, 2 archivos | [R] |
| Reglas activas | 0 | 7 en `.claude/rules/` (6,5 KB), condicionadas por ruta; 0 siempre cargadas | [M]; carga condicional probada solo en `prisma-db.md` [R] |
| Skills específicas del proyecto | 0 | 0 (17 globales sin variación) | [R] |
| Agentes específicos | 0 | 0 | [M] |
| Plugins habilitados del proyecto | 0 | 1 (`typescript-lsp`) | [R] |
| MCP | 10 herramientas | 10, sin variación | [R] |

Lectura honesta: el volumen total de documentación **no bajó** (se priorizó conservar); el beneficio es menos lectura obligatoria, fuentes de verdad únicas y 0 enlaces rotos. El contexto inicial **subió** 1.900 tokens por el perfil; el ahorro se espera en tareas (no se midió).

## 5. Validaciones técnicas

- **[M, esta etapa]:** enlaces Markdown (0 rotos); coincidencia real de los 7 `paths:` de rules con 37–1154 archivos versionados; 4 `lint` (shared/api/scanner PASS, web FAIL preexistente); `shared build` PASS; 6 tests puros PASS; comprobación de alcance de diff.
- **[R]:** 11 reglas `allow` reconocidas; ejecución sin prompt de lint y test de auth; rechazo de `--watch`; LSP (`goToDefinition`, `findReferences`, `hover`, resolución API→Shared y Web→Shared PASS); Status Line `profesional 0.0/80pp`; modo Manual; auto-memory off.
- **[NV]/[P]:** LSP en Scanner, diagnósticos y versión efectiva de `tsserver`; reglas `ask` sobre `Edit(...)`; notificaciones; carga de las otras 6 rules; builds api/web/scanner y `prisma validate`; ~129 scripts de test no revisados.
- No se ejecutaron suites completas ni nada contra DB, producción o remotos.

## 6. Checklist de validación operativa con el usuario

Automatizado/medido: ver §5. Comprobaciones manuales **pendientes** (sesión nueva en el workspace):
- [ ] Inicio sin avisos de configuración (`claude doctor`); `CLAUDE.md` global y de proyecto en `/memory` — ya reportado OK.
- [ ] Skills globales visibles (17) — reportado.
- [ ] Editar (y denegar) un cambio en `apps/api/prisma/schema.prisma`, `apps/api/src/auth/**` y `package.json`: debe pedir confirmación, también en Accept Edits.
- [ ] `/permissions` muestra `allow/ask/deny` con origen `.claude/settings.json`.
- [ ] LSP: consulta de tipos en Scanner y diagnóstico del error de `subcategoryRailThreshold.test.ts`; `claude plugin details typescript-lsp@claude-plugins-official` (coste `Always-on`).
- [ ] Notificaciones de escritorio (permiso y fin de respuesta).
- [ ] Continuidad: abrir sesión nueva con un prompt breve que cite `docs/context/NEXT_CHAT_HANDOFF.md` y verificar que recupera estado y reglas sin el chat anterior.

## 7. Riesgos y limitaciones

- Windows nativo sin sandbox; las reglas no aíslan. Los ficheros de settings no son editables por el agente (protección del entorno): cambios de permisos los aplica el usuario.
- Estado de producción y pasarela de pagos **no verificados**/contradictorios (`STATUS.md` §2, §5).
- Información de acceso al VPS permanece en documentos antiguos (decisión del usuario: no depurar; `BACKLOG` E8) y no debe incorporarse al contexto.
- `nx test`/`pnpm test` son no-op; `web:lint` falla de forma preexistente.
- Cambios sin commitear del usuario en `packages/shared/…assert.ts` y `.cursorignore`.
- Rama `chore/claude-code-workspace` sin merge ni push.

## 8. Pendientes operativos (resumen; detalle en `BACKLOG.md` §K)

Integrar la rama en la del producto (decisión del operador); resolver los dos archivos del usuario; verificaciones LSP/permisos/notificaciones pendientes; reclasificar pendientes antiguos de `CONTEXT_PENDIENTES` y checklists de `docs/dev/`; confirmar estado real de producción y pasarela.

## 9. Handoff final

`docs/context/NEXT_CHAT_HANDOFF.md` (activo): estado, rama/commit de referencia, stack, comandos y su fiabilidad, reglas por etapa (V3.4), producción no verificada, riesgos, QA pendiente y enlaces a `STATUS`, `BACKLOG` (A–K), `DECISIONS`, `audits/INDEX`. El próximo trabajo funcional **no está decidido**: opciones en `BACKLOG` §A, §B y §D (deploy E3.1/E3.2 con migración 116, QA acumulada, habilitar Eventos, definir pasarela). No se inició ninguna.
