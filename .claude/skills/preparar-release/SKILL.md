---
name: preparar-release
description: Publica en deploy, por fast-forward y por SHA, un commit aprobado y validado de origin/main, tras analizar migraciones, entorno, dependencias, compatibilidad y rollback, y prepara el resumen para el operador. No despliega. Solo se invoca manualmente.
disable-model-invocation: true
argument-hint: "[sha-de-main]"
---

# preparar-release

Alcance: hacer que `origin/deploy` apunte, por fast-forward, a un commit aprobado de `origin/main`, y preparar un resumen para el operador. Mecanismo único: `git push origin <SHA>:refs/heads/deploy`.

**Publicar en `deploy` y desplegar en producción son actos separados.** Esta skill solo hace lo primero. El despliegue lo realiza manualmente el operador.

Prohibido:
- SSH, migraciones, reinicios y cualquier comando contra el VPS o las bases de datos de producción;
- modificar `main` o `staging` y cambiar la rama local;
- crear o fusionar PR;
- crear tags o hacer cualquier otra operación no listada.

La invocación autoriza **analizar y preparar**. Publicar requiere un «sí» explícito sobre el SHA completo (paso 5).

## Detenerse y pedir instrucciones si

- La rama activa no es `staging`, HEAD está separado o hay una operación de Git en curso.
- `origin/deploy` no existe (la primera release la decide el usuario).
- El candidato no está contenido en `origin/main`, o `origin/deploy` no es ancestro del candidato.
- No hay evidencia de validación del SHA exacto del candidato, o es negativa.
- Existe o podría existir automatización que despliegue al publicar en `deploy` y el usuario no la ha aprobado.
- Hay migraciones irreversibles o incompatibles con el código anterior y el usuario no las ha revisado.
- GitHub exige PR u otro mecanismo, o el push es rechazado.
- `origin/main` u `origin/deploy` cambian entre la confirmación y el push.
- La verificación final no cuadra.

## Procedimiento

Un comando por llamada.

### 1. Estado y candidato `R`

```
git rev-parse --abbrev-ref HEAD
git status --porcelain=v1 -b
git fetch origin main deploy
```

- `R` = `$ARGUMENTS` si se indicó; si no, `origin/main`. `git rev-parse --verify "R^{commit}"` → SHA completo.
- `git merge-base --is-ancestor <R> origin/main` → debe devolver 0.
- `git merge-base --is-ancestor origin/deploy <R>` → debe devolver 0; si no, mostrar `git log --oneline <R>..origin/deploy` y detenerse.
- Tres versiones distintas (`docs/dev/EVIDENCIA_VALIDACION.md` §3): `P` = `git rev-parse origin/deploy` (publicado), `vps_repo` (en el repo del VPS) y `D` = `deployed_verified.sha` de `.validation/production.json` (desplegado y verificado). Los dos últimos solo los aporta el operador.
- `D` es el punto de rollback y la base del análisis `D..R`. Si el registro no existe o `D` es `null`: **no asumir `P`**; preguntar al operador qué versión corre y qué hay en el VPS. Hasta entonces el rollback queda **NO VERIFICADO** (se puede analizar `P..R` indicándolo). Si `D` no es ancestro de `R`, detenerse.
- El registro de producción solo se actualiza tras confirmación expresa del operador; esta skill no lo infiere del push a `deploy`.

### 2. Automatización remota (antes de nada más)

- `git ls-tree -r --name-only <R> -- .github/workflows`, y leer cada fichero con `git show <R>:<ruta>`. Buscar disparadores `push` o `create` que alcancen `deploy` (incluidos `**` o la ausencia de filtro de ramas) y `workflow_run` encadenados.
- Buscar otros indicios en `R`: `vercel.json`, `netlify.toml`, `render.yaml`, `.gitlab-ci.yml`, scripts de despliegue.
- Los webhooks y los procesos del VPS (cron, pull automático) no son visibles desde el repo: preguntar al usuario.
- Si hay indicios, detenerse hasta que el usuario conozca y apruebe el comportamiento.

### 3. Análisis `D..R`

```
git log --oneline <D>..<R>
git diff --stat <D> <R>
git diff --name-status <D> <R> -- '*prisma/migrations/*' '*schema.prisma'
git diff <D> <R> -- '*.env.example' '*.env.sample'
git diff --name-only -G "process\.env|ConfigService|registerAs" <D> <R>
git diff --stat <D> <R> -- '*package.json' pnpm-lock.yaml pnpm-workspace.yaml nx.json '*Dockerfile*' '*docker-compose*'
```

- **Migraciones**: leer cada `migration.sql` nuevo y clasificarlo:
  - *aditiva y compatible*: el código de `D` sigue funcionando con el esquema nuevo;
  - *con bloqueo o lenta*: índices o cambios en tablas grandes;
  - *destructiva o irreversible*: `DROP`, `RENAME`, cambio de tipo, `NOT NULL` sin valor por defecto, borrado de datos.

  Prisma no genera migraciones de reversión: indicar para cada una si existe una vía de vuelta y cuál.
- **Entorno**: variables nuevas, renombradas o eliminadas (solo nombres, nunca valores), y si el código de `D` toleraría la configuración nueva.
- **Dependencias y runtime**: versiones relevantes, `engines`/`packageManager`, imágenes.
- **Compatibilidad**: contrato Next↔Nest si no se despliegan a la vez, orden migración/código, claves y formatos en Redis, jobs en cola, sesiones o caché.
- **Rollback**: si basta con volver a desplegar `D` o si las migraciones o los datos lo impiden; qué copia de seguridad debe existir antes de migrar.
- **Evidencia de validación de `R` exacto**: registro `.validation/<R>.json` con los criterios de `docs/dev/EVIDENCIA_VALIDACION.md` (`sha`, `tree`, identidad coincidente, comandos en `PASS`/`PREEXISTENTE`, `pending` vacío y sin omisiones obligatorias; un `FAIL`, pendiente u omisión obligatoria lo rechaza), o checks de CI sobre ese SHA (`gh api repos/{owner}/{repo}/commits/<R>/check-runs`), completados y en éxito. Sin evidencia → detenerse. Informar del `env` (`local` o `vps-staging`), lo omitido o pendiente y que `nx test` no cuenta.
- **Protecciones**, si se pueden leer: `gh api repos/{owner}/{repo}/rules/branches/deploy`. Si exigen PR → detenerse.

### 4. Borrador para el operador

```
Release <R completo> (<fecha>) — PENDIENTE DE PUBLICACIÓN en deploy · NO desplegado
Versiones: publicado en deploy <P> · en repo del VPS <sha | NO VERIFICADO> · desplegado y verificado <D | NO VERIFICADO>
Rango: <D o P>..<R> · <n> commits
Validación: <checks sobre R y resultado>
Migraciones: <lista con clasificación | ninguna>
Variables de entorno: <nuevas/cambiadas/eliminadas | ninguna>
Dependencias/runtime: <cambios | ninguno>
Compatibilidad: <riesgos>
Rollback: punto de código <D verificado | NO VERIFICADO: confirmar con el operador>; <viable / limitado por …>; copia de seguridad previa: <sí/no requerida>
Operaciones del operador (orden sugerido): <lista>
Automatización detectada: <ninguna | detalle> · externa confirmada por el usuario: <sí/no>
```

### 5. Confirmación

Presentar el borrador y esperar un «sí» explícito referido al SHA completo. Justo antes del push: `git fetch origin main deploy` y comprobar que nada ha cambiado.

### 6. Publicación

```
git push origin <R>:refs/heads/deploy
```

Sin force. Si se rechaza: detenerse con el mensaje literal. No probar alternativas.

### 7. Verificación y cierre

```
git fetch origin deploy
git rev-parse origin/deploy
git rev-parse --abbrev-ref HEAD
```

- `origin/deploy` debe ser == `R`. `R` es el **commit de release**.
- La rama activa sigue siendo `staging`.

Entregar el resumen final:
- cambiar la cabecera a «PUBLICADO en deploy · NO desplegado»;
- incluir el commit de release;
- repetir que el despliegue y las operaciones listadas corresponden al operador;
- indicar que `production.json` no se ha modificado: solo se actualizará cuando el operador confirme qué hay en el VPS y qué se desplegó y verificó.
