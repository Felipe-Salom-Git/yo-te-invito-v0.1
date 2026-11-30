# Etapa 3 · Slice 1 — Auditoría del repositorio e inventario documental

**Fecha:** 2026-11-30 · **Rama:** `feat/v1-s03-api-foundation` · **Commit de referencia (restauración):** `52033cd1ee7921138509d9a33e2a21c3fc011e75` (`test(v3.4): add pre-deploy adversarial auth security tests…`, 583 commits en la rama).

Alcance: solo lectura del repositorio + este informe. No se movió, borró ni modificó nada más. No se leyeron `.env` ni credenciales.

Convención de evidencia: **[M]** medido, **[E]** estimado/inferido, **[NV]** no verificado.

---

## 1. Estado de Git al inicio

| Elemento | Estado |
|---|---|
| Cambio previo del usuario (tracked) | `M packages/shared/src/benefit-settlement-operations.assert.ts` (aviso CRLF→LF). **No tocado, no se incluirá en commits.** |
| Archivo previo del usuario (untracked) | `?? .cursorignore` (ignora node_modules, builds, `.nx`, etc.). **No tocado.** |
| Ramas locales | `feat/v1-s03-api-foundation` (actual), `main`. Remotas `origin/*` equivalentes. |
| Rama de trabajo propuesta | `chore/claude-code-workspace` — **pendiente de autorización** (ver §9). |

Último trabajo funcional: V3.4 E1–E3.2 (QR gastro sin límite, mapa gastro, caché/PWA, sesión segura con refresh) y revisión de seguridad pre-deploy, todo de 2026-11-28.

## 2. Configuración existente de herramientas [M]

- **Claude Code (proyecto):** no existe `CLAUDE.md`, `.claude/` ni `AGENTS.md`. Instrucciones permanentes del proyecto cargadas hoy por Claude Code: **0**. Solo se carga el `CLAUDE.md` global.
- **Cursor:** no hay `.cursor/` ni `.cursorrules`/`.mdc` versionados. Solo `.cursorignore` (untracked, del usuario). La "dependencia de Cursor" vive **dentro de documentos**, no en configuración.
- Otras: `.gitignore` (no cubre `.claude/settings.local.json`, `playwright-report/`, `test-results/`), `.gitattributes`, `nx.json`, `playwright.config.ts`, `docker-compose.yml`.
- Contexto inicial real (`/context`): **NV** — requiere intervención del usuario (ver §8).

## 3. Inventario técnico del monorepo [M]

- Nx 20 + pnpm 9.14.2 (workspace); Node 22.20 local. `package.json` raíz: `dev`, `build`, `lint`, `test`, `db:*`, `e2e*`.
- `apps/api` (NestJS + Prisma 5.22, `prisma/schema.prisma`, `prisma/migrations` con 117 entradas — el handoff declara 116 migraciones; la diferencia probablemente es `migration_lock.toml`, **NV**), `apps/web` (Next.js), `apps/scanner` (Next.js PWA), `packages/shared` (contratos/zod/enums).
- Targets Nx `lint` y `test` existen en api, web, scanner y shared; `apps/api/package.json` tiene **200 scripts** (tests/smokes por feature) — requiere auditoría fina en Slice 4 (no es un `test` único).
- Scripts DB peligrosos presentes: `db:migrate`, `db:seed`, `db:reset-dangerous`, `db:cleanup-content` → **no deben autorizarse** en permisos.

## 4. Documentación — medición [M]

| Métrica | Valor |
|---|---|
| Archivos `.md` versionados | 444 (443 bajo `docs/` + `README.md`) |
| Tamaño de `docs/` versionado | 3 090 477 B (≈3,0 MB) |
| `docs/audits/` | 188 archivos, ≈1 404 KB (45 % del total); 163 son `V3_*` |
| `docs/context/` | 10 archivos, ≈405 KB — `CONTEXT_PENDIENTES.md` 124 KB, `BACKEND_CONTEXT.md` 82 KB, `FRONTEND_CONTEXT.md` 62 KB, `NEXT_CHAT_HANDOFF.md` 50 KB, `AI_ENTRYPOINT.md` 41 KB |
| `docs/dev/` 9 · `docs/emails/` 50 · `docs/legacy/` 29 · `docs/guides/` 26 · `docs/payments/` 14 · `docs/legal/` 13 · `docs/onboarding/` 15 · `docs/components/` 13 | (ver tabla por directorio en el inventario) |
| Docs que mencionan Cursor/Antigravity | 25 `.md` (11 son cierres de auditoría históricos que solo lo citan de pasada) |
| Enlaces markdown relativos | 648 revisados, **5 rotos** (1 en `docs/api/ENDPOINTS.md`, 4 en `docs/legacy/`) |
| Referencias en texto plano rotas | **NV** (no medidas; ya se detectó al menos una, ver §6) |
| Duplicados exactos por contenido | **NV** (no se hasheó; ver duplicados nominales en §6) |

## 5. Inventario y clasificación (por grupo; no archivo a archivo)

Clasificación basada en nombres, índices, cabeceras y fechas de actualización; **no se leyó el contenido completo** de los 444 archivos. Los grupos marcados [E] requieren lectura puntual antes de ejecutar acción en Slice 2.

| # | Grupo | Archivos | Clase | Acción propuesta | Destino | Notas / qué preservar |
|---|---|---|---|---|---|---|
| 1 | `docs/rules/*` (PROJECT_RULES, AI_WORKFLOW_RULES, AI_CODE_REVIEW_RULES) | 3 | A + E | **Actualizar** (quitar encuadre "Antigravity & Cursor", conservar reglas) | `docs/rules/` (sin mover) | Mantener como fuente de reglas (decisión de la etapa). Reglas útiles: impacto mínimo, plan previo, sin dependencias nuevas, Prisma restringido. |
| 2 | `docs/context/AI_ENTRYPOINT.md` | 1 | A + F | **Actualizar/dividir**: separar "reglas no negociables" de crónicas de jornadas y hotfixes | reglas → `docs/rules/` o CLAUDE.md; crónica → handoff/archivo | Mezcla reglas permanentes (pago demo sí, usuario maestro, no secretos, rama) con historia por fecha. Preservar tabla §0 y §7 "Boundaries". |
| 3 | `docs/context/NEXT_CHAT_HANDOFF.md` | 1 | A (vigente, actualizado 2026-11-28) | **Conservar** como estado vigente; recortar/migrar histórico V3.3 | `docs/handoffs/` o conservar | Es la mejor fuente de estado V3.4 y reglas por etapa (E1–E3.2). |
| 4 | `docs/context/CONTEXT_PENDIENTES.md` | 1 (124 KB) | A + B | **Consolidar**: backlog vigente vs. checklist histórico ya cerrado | `docs/roadmap/` | Crece por acumulación (secciones 2026-05 a 2026-11). Separar abierto/cerrado. |
| 5 | `BACKEND_CONTEXT.md`, `FRONTEND_CONTEXT.md`, `PROJECT_CONTEXT.md` | 3 (170 KB) | A + B [E] | **Conservar/actualizar** como referencia bajo demanda; verificar contra código | `docs/architecture/` o in situ | No cargar en CLAUDE.md. |
| 6 | `NEXT_CHAT_GETNET_WEBCHECKOUT_HANDOFF.md`, `V3_3_G8_G9_ROADMAP.md`, `FRONTEND_DEMO_NOTES.md`, `Yo_Te_Invito_Checklist_V3_1…` (stub 163 B) | 4 | C / D [E] | Archivar o eliminar tras confirmar duplicación con `payments/` y `audits/` | `docs/archive/` | El stub de 163 B está duplicado nominalmente en `docs/dev/`. |
| 7 | `docs/architecture/*` | 8 | A / B | **Conservar**; `V1_ROADMAP`/`V1.2_ROADMAP` → histórico | in situ / archive | Guardrails y dominio son esenciales. |
| 8 | `docs/project/*` | 3 | **F** (PROJECT_STATUS) | **Actualizar o reemplazar** | `docs/roadmap/` (estado actual) | Ver §6-C1. `ROLES_OBJECTIVES_SPEC.md` [E] A. |
| 9 | `docs/backend`, `docs/frontend`, `docs/api`, `docs/modules`, `docs/components` | 5+6+2+7+13 | A / B / C [E] | **Conservar**; `ROADMAP_V2…V5_FRONTEND` y `ROADMAP_FRONTEND_MAQUETA` probable histórico | in situ / archive | `components/` = referencia por componente, útil bajo demanda. |
| 10 | `docs/payments/*` (Getnet) | 14 | A (+ C: auditorías cerradas) | **Conservar**; consolidar redirect (3–4 docs de un mismo hito) | `docs/operations/` o in situ | Estado de pagos Getnet es conocimiento crítico. |
| 11 | `docs/deploy/*` + `docs/runbooks/*` + `docs/dev/yo_te_invito_comandos_deploy.md` | 5+1+1 | A | **Conservar** (infra DonWeb/GCS/SEO). Reubicar si se crea `operations/` | `docs/operations/` | Contienen procedimientos de producción: no ejecutar. |
| 12 | `docs/dev/` checklists (V2_Produccion, V2_2, V3_1, V3_2, V3_3, Unificada_Depurada) | 6 | B / C / D [E] | **Consolidar** en un único estado/roadmap; archivar los cerrados | `docs/roadmap/` + archive | Riesgo: pendientes de QA que solo existan aquí. Leer antes. |
| 13 | `docs/dev/SCRIPTS.md`, `LEGAL_ADMIN_QA_SMOKE.md`; `docs/guides/*` vigentes (DEVELOPER_*, SMOKE_TESTS, E2E_*, USER_PORTAL_*) | ~2+14 | A / B | **Conservar**; unificar `DEVELOPER_SCRIPTS_GUIDE` / `SCRIPTS.md` | `docs/guides/` | Fuente de comandos; hay solapamiento entre ambos. |
| 14 | `docs/guides/templates/*` (PROMPT_HEADER, TASK_PROMPT_TEMPLATE, TEMPLATES_GUIDE_ES) | 3 | **E** | **Eliminar/migrar** (tras revisar que no contengan reglas únicas) | — | Declaradas para "Cursor o Antigravity". |
| 15 | `docs/guides/templates/*` restantes (ENDPOINT, SERVICE, HOOK, REPOSITORY, COMPONENT, ERROR_HANDLING, DOCS) | 7 | A / E parcial [E] | Conservar si siguen reflejando patrones del código; si no, contrastar con código | `docs/guides/templates/` | Verificar contra `apps/api/src`. |
| 16 | `docs/legacy/guides/*` | 29 | C / D | **Archivar** (ya marcado "no usar para implementar"); corregir/ignorar 4 enlaces rotos | `docs/archive/` | Smoke tests Slice 05–20, execution plans, comparativas. Eliminar solo si se acuerda. |
| 17 | `docs/audits/V3_3_*` y `V3_4_*` (cierres, discovery, QA) | ~150 | C (con valor) + algunos A | **Conservar** cierres de etapa; **consolidar** discovery/audit/regresión redundantes en un índice | `docs/reports/` (+ índice) | Contienen las decisiones cerradas y reglas por etapa. No borrar sin matriz de decisiones (Slice 2.5). |
| 18 | `docs/audits/` no V3 (GEO, GASTRO, NAVBAR, PUBLIC, ADMIN, PRODUCTION, PREPRODUCTION, SEO, MAPS, LEGAL, AUTH, GETNET) | ~25 | C / A | Conservar; `PRODUCTION_SECURITY_HARDENING_AUDIT`, `PREPRODUCTION_DEPLOY_AUDIT` son esenciales | `docs/reports/` | |
| 19 | `docs/legal/*` | 13 | A | **Conservar** (textos legales y módulo admin) | in situ | No tocar contenido legal. |
| 20 | `docs/emails/*` (incl. directorios con tildes) | 50 | A / B [E] | **Conservar** (catálogo de plantillas); revisar si es duplicado de templates en código | in situ | Directorios con acentos pueden dar problemas en Windows/Git; no renombrar sin aprobación. |
| 21 | `docs/onboarding/*` | 15 | A / C [E] | Conservar; varios `REGISTER_*` son parches puntuales → consolidar | in situ | |
| 22 | `docs/tickets`, `user`, `gastro`, `hotel`, `referrals`, `reviews` | 4+4+2+1+1+1 | A | Conservar | in situ | |
| 23 | `README.md` (raíz) y `docs/README.md` | 2 | **E / F** | **Actualizar** | — | Ver §6-C2. |
| 24 | `docs/README.md`/README: "AI Bootstrap" de 9 docs en orden fijo | — | **E** | **Reemplazar** por puntero a `CLAUDE.md` | — | La carga forzosa de ≈9 documentos es contraria a la optimización de contexto. |

Cobertura honesta: grupos 1–5, 8, 14, 23–24 revisados por cabecera/lectura parcial; el resto clasificado por nombre, fecha e índices. **Clase G (sin clasificación suficiente):** `docs/dev/` checklists y `docs/onboarding/REGISTER_*` hasta lectura puntual.

## 6. Contradicciones y hallazgos

**Documentación**
- **C1 (F):** `docs/project/PROJECT_STATUS.md` describe el proyecto como "slices 01–13, siguiente fase Backend V1.2, pagos futuros" y remite a `ROADMAP_BACKEND_V1.2.md` (no existe). El handoff vigente indica V3.4 desplegado parcialmente y Getnet integrado. Contradicción directa → actualizar.
- **C2:** `README.md` y `docs/README.md` ordenan leer `docs/rules/ARCHITECTURE_GUARDRAILS.md`; el archivo real está en `docs/architecture/ARCHITECTURE_GUARDRAILS.md`. Referencia en texto plano rota.
- **C3:** `AI_ENTRYPOINT.md` presenta como "reglas no negociables" datos puntuales (p. ej. "Rama Getnet activa: `feat/v1-s03-api-foundation`", "V3.2 QA pendiente") que se solapan con el handoff y pueden estar desfasados; el handoff indica E1–E3.2 sin push ni deploy parcial, mientras que otra celda dice E1–E3 desplegados en `b6e67ff`. Requiere lectura cuidadosa en Slice 2.
- **C4:** el handoff declara migración **#116** (no desplegada) y 115 en prod; conviene verificar contra `prisma/migrations` (117 entradas) — NV.
- **C5:** documentos duplicados nominales: `Yo_Te_Invito_Checklist_V3_1_Mejoras_Cliente.md` en `docs/context/` y `docs/dev/`; `DEVELOPER_SCRIPTS_GUIDE.md` vs `dev/SCRIPTS.md`; varios hitos Getnet con documento de implementación + cierre + auditoría.

**Hallazgos del repositorio fuera de alcance (solo se documentan, no se corrigen)**
- H1: `apps/web/ts_errors.txt`, `ts_val.txt`, `ts_validation.txt`, `playwright-report/index.html` y `test-results/.last-run.json` están **versionados** (artefactos de ejecución).
- H2: `.gitignore` no excluye `playwright-report/`, `test-results/` ni `.claude/settings.local.json`.
- H3: `apps/api` tiene 200 scripts; `db:reset-dangerous` y `db:cleanup-content` son operaciones de datos a excluir de permisos.
- H4: seguimiento del cambio previo del usuario en `packages/shared/...assert.ts` (¿intencional? ¿CRLF?).

## 7. Conocimiento crítico a preservar (mapa de fuentes actuales)

| Dominio | Fuente actual (principal) |
|---|---|
| Reglas permanentes de IA/proyecto | `docs/rules/*`, `AI_ENTRYPOINT.md` §0 y §7 |
| Estado vigente V3.4 y reglas por etapa | `docs/context/NEXT_CHAT_HANDOFF.md` §0 |
| Auth/sesión/refresh | `docs/audits/V3_4_E3_2_*` |
| Multi-local gastro, descuentos, QR Studio, Scanner, cortesías, actividades, campañas | `docs/audits/V3_3_STAGE_*`, `V3_3_G8_*`, `V3_3_SCANNER_USERNAME_AUTH.md` |
| Acuerdos comerciales / contabilidad / settlements | `docs/audits/V3_3_G10_*`, `docs/modules/producer-payouts.md` |
| Getnet | `docs/payments/*`, `docs/modules/getnet-payment-integration.md`, `docs/audits/GETNET_*` |
| Producción/infra | `docs/deploy/*`, `docs/runbooks/*`, `docs/audits/PRODUCTION_*`, `PREPRODUCTION_*` |
| Legales | `docs/legal/*` |
| Prisma/DB | `docs/backend/PRISMA_SCHEMA_GENERATION_GUIDE.md`, `apps/api/prisma/*` |
| QA pendiente | `CONTEXT_PENDIENTES.md`, `V3_3_G10_MANUAL_QA_CHECKLIST.md`, cierres §9 de E2/E3/E3.1 |

Rentals y marketing: sin documento dedicado evidente en esta pasada [NV] → buscar en `CONTEXT_PENDIENTES.md`/`PROJECT_CONTEXT.md` en Slice 2.

## 8. Contexto inicial: línea base

- Instrucciones del proyecto cargadas automáticamente hoy: **0 B** (no hay `CLAUDE.md`/rules/skills de proyecto) [M].
- Instrucciones globales: `~/.claude/CLAUDE.md` — no medido aquí [NV].
- Medición nativa: **el usuario debe ejecutar `/context` en una sesión nueva recién abierta en este directorio** (sin otros prompts), con Sonnet 5.5 Medium, y pegar la salida. Se repetirá igual en Slice 3 para comparar.

## 9. Propuesta de estructura (adaptada a la existente)

Mantener la actual y solo introducir lo que falte:

- `docs/rules/` — reglas (se conserva; limpiar encuadre Cursor).
- `docs/architecture/` — se conserva; absorbe CONTEXT de backend/frontend si se aprueba.
- `docs/roadmap/` — **nuevo**: estado actual (reemplaza `project/PROJECT_STATUS.md`) + backlog abierto (de `CONTEXT_PENDIENTES.md`).
- `docs/decisions/` — **nuevo**: registro único de decisiones cerradas (extraídas de handoff y cierres; sin inventar fechas).
- `docs/handoffs/` — **nuevo** o conservar `docs/context/NEXT_CHAT_HANDOFF.md`.
- `docs/operations/` — opcional: agrupar `deploy/`, `runbooks/`, `payments/` runbooks (o dejar in situ para no romper enlaces).
- `docs/reports/` — `audits/` con índice (no mover 188 archivos salvo que se apruebe; alternativa: solo crear `audits/INDEX.md`).
- `docs/archive/` — legacy + checklists cerrados con valor histórico.

Principio: **mínimo movimiento**; preferir índice + actualización de punteros sobre renombrados masivos (cada movimiento rompe referencias cruzadas y historial legible).

## 10. Plan de limpieza propuesto (para Slice 2, pendiente de aprobación)

1. Crear `docs/decisions/` y `docs/roadmap/STATUS.md` extrayendo de handoff + cierres (preserva antes de borrar).
2. Reescribir `docs/project/PROJECT_STATUS.md` (o reemplazar por `roadmap/STATUS.md`), corregir C2 y los 5 enlaces rotos.
3. Limpiar `docs/rules/*`, `README.md`, `docs/README.md` del encuadre Cursor/Antigravity y del bootstrap de 9 documentos → puntero a `CLAUDE.md`.
4. Dividir `AI_ENTRYPOINT.md`: reglas permanentes (a `docs/rules/` o CLAUDE.md) vs. crónica (handoff/archivo).
5. Eliminar `docs/guides/templates/{PROMPT_HEADER,TASK_PROMPT_TEMPLATE,TEMPLATES_GUIDE_ES}.md` tras confirmar que no contienen reglas únicas.
6. Archivar `docs/legacy/` y checklists `docs/dev/*` cerrados (tras leer pendientes).
7. Consolidar `CONTEXT_PENDIENTES.md` en abierto/cerrado; no borrar contenido sin destino.
8. Índice de `docs/audits/` por etapa (sin mover archivos).

## 11. Decisiones que requieren aprobación

1. **Autorizar la creación de la rama** `chore/claude-code-workspace` desde `52033cd`. Los cambios previos (`M` assert.ts, `?? .cursorignore`) viajarían con el working tree sin perderse; propongo no incluirlos en commits. ¿Confirmas o prefieres commitear/guardar antes esos cambios?
2. **Medición `/context`** en sesión limpia (ver §8).
3. Plan de limpieza §10: aprobar íntegro o por puntos (especialmente 5, 6 y 7).
4. **Mover vs. indexar** `docs/audits/` (188 archivos): recomiendo indexar sin mover.
5. **Dónde viven las reglas permanentes** extraídas de `AI_ENTRYPOINT.md` (¿`docs/rules/` nuevo archivo o directamente en CLAUDE.md/.claude/rules?). Recomiendo `docs/rules/` como fuente + resumen crítico en CLAUDE.md.
6. **Artefactos versionados (H1/H2):** sacarlos del índice y ampliar `.gitignore` queda fuera de alcance funcional; ¿se incluye en esta etapa como cambio de configuración o solo se reporta?
7. **Directorios con tildes** en `docs/emails/`: ¿conservar nombres? (Recomiendo sí.)
8. **Cambio previo en `packages/shared/…assert.ts`**: confirmar que es tuyo y qué hacer con él.
