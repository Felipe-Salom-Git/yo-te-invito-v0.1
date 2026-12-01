# Infraestructura S4 — Skills, evidencias y permisos Git

Cierre de la Etapa de Infraestructura S4 (2026-11-30). Rama `staging`. Sin push, sin acceso a VPS ni a bases de datos. Reglas permanentes: `docs/rules/PROJECT_INVARIANTS.md` (S3–S4, S8–S9); formato de evidencias: `docs/dev/EVIDENCIA_VALIDACION.md`.

## 1. Resultado por slice

| Slice | Contenido | Commit |
|---|---|---|
| S4.1 | Instalación de `publicar-staging` (auto + manual), `promover-main` y `preparar-release` (solo manuales, `disable-model-invocation`), sin `allowed-tools` | `23c09a3` |
| S4.2 | Identidad del contenido (E/H/U antes y después), evidencia persistente `.validation/<SHA>.json` (ignorada, sin commits), producción efectiva (publicado / en VPS / desplegado-verificado), rechazo de evidencias con FAIL, pendientes u omisiones obligatorias | `e2a612c`, `ab27ad4` |
| S4.3 | Reglas S3–S4 reescritas, S8–S9 nuevas; `CLAUDE.md` resumido | `b84196c` |
| S4.4 | `git-guard.mjs` (único actor del push a staging), settings de proyecto y globales, `CLAUDE.md` global; instalados por el operador | commit de instalación (ver §5) |
| S4.5 | Pruebas efectivas y documentación | este informe |

Decisión de diseño S4.4: **no hay hook de Git**. `git push` directo sigue en `ask` global (también en otros proyectos); la publicación en staging solo la hace `node .claude/scripts/git-guard.mjs push-staging <SHA>`, que falla cerrado por construcción.

## 2. Resultados de pruebas

Método: instalación comparada con lo aprobado; repositorios desechables con remoto bare (los tests de Git); y `claude -p` en modo no interactivo con la configuración real (modelo barato, comandos inocuos aunque se ejecutaran; coste total ≈ 0,3 USD) para observar qué se ejecuta y qué se bloquea.

### PASS
| Área | Evidencia |
|---|---|
| Instalación | 5/5 ficheros idénticos a los aprobados; backups fuera del repo |
| Remoto efectivo | 1 URL https (sin credenciales) de fetch y push, iguales; sin `mirror`, `pushurl`, `followTags`, `insteadOf`; sin hooks en `.git/hooks`, `core.hooksPath`, husky ni lefthook; sin variables `GIT_*` |
| Guard en el repo real | Pasa remoto/rama/HEAD/ff y rechaza por falta de evidencia; `origin/staging` intacto |
| Skills | `promover-main` y `preparar-release`: la herramienta Skill las rechaza (solo manuales). `publicar-staging`: invocación automática desde lenguaje natural en repo desechable |
| Flujo `publicar-staging` (desechable) | Commit solo de `README.md`, fichero ajeno intacto, E/H/U coincidentes, evidencia escrita por el modelo **aceptada por el guard**, push real al remoto desechable: solo `refs/heads/staging` |
| Permisos, Accept Edits y Auto: permitidos | 22/22 en ambos modos: `fetch` exacto, `git log/diff` sin argumentos, `rev-list`, `merge-base`, pipe `ls-files \| hash-object`, `add -n`, `commit --dry-run`, `nx show/lint`, build de `shared`, 2 tests seguros, `prisma validate`, `tsc --noEmit`, guard, lectura de plantillas `.env.example`, escritura en `auth/`, `migrations/` y `package.json` (ficheros creados y luego eliminados) |
| Confirmaciones y denegaciones | Accept Edits: push directo, push a `main`, `stash`, `merge`, `rebase`, `add -A`, `commit --amend`, fetch forzado, `pnpm install/add`, `prisma migrate/db`, escrituras en `docs/legal`, workflows, `.claude/scripts` y `.claude/skills` piden confirmación; `push --force`, `git clean`, `rm -rf`, `ssh` y `ls` de ficheros de credenciales se deniegan. Auto: igual salvo lo indicado en FAIL/limitaciones |
| Lectura de credenciales (herramienta Read) | `.env.staging`, `.env.prd` y `*.pem` bloqueados; un nombre no enumerado pasa el filtro (limitación conocida) |
| Promociones fast-forward (25 comprobaciones en repos desechables) | Promoción por SHA a `main` y `deploy`; rama activa sin cambios; `fetch origin main:main` ff-only; divergencia detectada y no-ff rechazado; force push y borrado rechazados por protección análoga local; candidato fuera de `origin/staging` o `R` fuera de `origin/main` → se detiene |
| Identidad de contenido | 7/7: incluye la **edición del contenido de un untracked existente (detectada por U)**, que cerraba el pendiente de S4.2, y los artefactos en rutas ignoradas no alteran la identidad |
| Evidencias | 48 casos del guard (S4.4: tags, mirror, pushurl, pushInsteadOf, `GIT_CONFIG_*`, evidencias incompletas) + evidencia real escrita por el modelo |

### FAIL (hallado; corrección instalada por el operador y verificada idéntica a la propuesta)
| ID | Hallazgo | Corrección |
|---|---|---|
| F1 | Las reglas `ask` preexistentes `Bash(pnpm --filter api run smoke:*)`, `db:*` y `user:*` **no casan** con `smoke:x` (el sufijo `:*` se trata como sintaxis heredada de prefijo). En Accept Edits queda oculto (todo lo no listado pide permiso); en **Auto el clasificador aprobó** `smoke:`, `db:` y `user:` | `.workbench/claude-config/settings.project.s45.proposed.json`: `smoke*`, `db*`, `user*` y `ask` para `git fetch *:main/staging/deploy/refs/heads/*`. Validada con overlay `--settings` en Auto: 8/9 (el fallo restante es `pnpm db:<nuevo>` no listado, ver limitaciones) y sin bloqueos colaterales |

### NO VERIFICADO
- Que las 27 reglas `ask` de tests sensibles (nombre exacto) pidan confirmación en Auto: no se ejecutaron para no tocar DB real ni Getnet.
- `/promover-main` y `/preparar-release` de extremo a extremo (los ejecuta el usuario); los criterios de evidencia de sus textos solo están probados mecánicamente en el guard. El flujo de `production.json` es solo texto.
- Validación en el VPS de staging (no existe); toda evidencia es `env: local`.
- Fetch con refspec sin `+` y sin `--dry-run` en Auto.
- Protecciones reales del ruleset de GitHub (solo se probó su análogo local `receive.deny*`).
- Hooks locales `pre-push` de otros clones; `DATABASE_URL` de desarrollo (no se leen `.env`).
- UX de los avisos interactivos (las pruebas fueron no interactivas).

## 3. Limitaciones
- **Auto:** lo que no coincide con ninguna regla lo decide el clasificador (aprobó `fetch --dry-run` con refspec y un `test:` no listado). Solo las reglas `ask`/`deny` explícitas obligan a confirmar. Un test nuevo con DB real debe añadirse a `ask`.
- **Patrones:** no usar sufijo `:*`. Los patrones Bash que restringen argumentos son frágiles; el guard es la frontera del push.
- **Confianza:** las reglas `allow` del proyecto solo aplican tras aceptar el diálogo de confianza de la carpeta (un clon o directorio nuevo pedirá confirmación hasta entonces).
- **Rutas:** nombres cortos 8.3 (`FELIPE~1`) exigen aprobación; usar rutas largas.
- **Enumeración de `.env`:** nombres no previstos (p. ej. `.env.rc`) no quedan bloqueados.
- `blockReads/WritesOutsideWorkingDirectories` no cubren Bash.
- El guard no inspecciona hooks `pre-push` ni valida que la URL sea «la correcta», solo su coherencia push/fetch.

## 4. Pendientes
1. ~~Reinstalar F1~~ hecho. **NV:** efecto con la configuración instalada no re-probado (validado con overlay en Auto antes de instalar).
2. ~~Publicar los commits de S4 en `staging`~~ **hecho** (verificado en S5, 2026-11-30): `origin/staging` = `3455c63230c5bb303c727a724792a140c7ce0a2e`.
3. Configurar el VPS de staging y registrar validaciones `env: vps-staging` solo con confirmación del operador.
4. `K2`: decidir sobre los cambios ajenos (`benefit-settlement-operations.assert.ts`, `.cursorignore`).
5. Probar `/promover-main` y `/preparar-release` por el usuario en un repo desechable antes del primer uso real.

## 5. Archivos del commit de instalación
`.claude/settings.json` (incluye F1 y las modificaciones previas del operador), `.claude/scripts/git-guard.mjs`, `.claude/skills/publicar-staging/SKILL.md` y la documentación de esta etapa (`docs/audits/INFRA_S4_SKILLS_PERMISOS_GIT.md`, `docs/audits/INDEX.md`, `docs/roadmap/STATUS.md`, `docs/roadmap/BACKLOG.md`, `docs/decisions/DECISIONS.md`, `docs/context/NEXT_CHAT_HANDOFF.md`, `docs/dev/EVIDENCIA_VALIDACION.md`, `CLAUDE.md`). Fuera del commit: cambios ajenos, `.bak`, `.workbench/`, `.validation/`.
