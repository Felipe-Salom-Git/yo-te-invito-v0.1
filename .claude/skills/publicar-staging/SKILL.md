---
name: publicar-staging
description: Commitea y publica en origin/staging el trabajo terminado en la rama staging de Yo Te Invito, tras separar cambios propios y ajenos, validar el contenido exacto del commit candidato y empujar solo ese SHA. No toca main ni deploy.
when_to_use: "Ejemplos: «sube esto a staging», «haz commit y push», «publica los cambios en staging». No usar para promover a main, preparar releases ni desplegar."
argument-hint: "[descripción breve del cambio]"
---

# publicar-staging

Alcance: rama local `staging` → `refs/heads/staging` en `origin`. Ni `main`, ni `deploy`, ni tags, ni otras ramas.
Dentro de este alcance, la publicación puede ser automática si se cumplen todas las condiciones. Esta skill no concede permisos: CLAUDE.md, los permisos de Claude Code y las protecciones de GitHub prevalecen.
Formato de evidencias e identidad del contenido: `docs/dev/EVIDENCIA_VALIDACION.md` (no se repite aquí).

## Detenerse (sin intentar corregirlo) si

- La rama activa no es `staging`, HEAD está separado o hay un merge, rebase, cherry-pick o revert en curso.
- `staging` no sigue a `origin/staging`, o está detrás o divergente tras el fetch.
- Hay ficheros ajenos en el índice (staged) o un fichero mezcla cambios propios y ajenos.
- Hay cambios ajenos dentro de los proyectos afectados o en la configuración raíz: la validación no representaría lo que se publica.
- Una validación falla y no es un error preexistente documentado con el mismo mensaje.
- Una validación necesitaría instalar dependencias.
- Hay secretos o ficheros sensibles en el diff.
- Hay commits pendientes de publicar que no se reconocen como parte de esta tarea.
- La comprobación de identidad (paso 4) no coincide, `git-guard.mjs` rechaza la publicación o la verificación no cuadra.

Al detenerse: informar del estado, la causa y el procedimiento recomendado. No ejecutar `pull`, `rebase`, `merge`, `stash`, `reset`, `restore`, `checkout`/`switch`, `git rm --cached` ni `git add -p` por iniciativa propia.

## Procedimiento

Un comando por llamada (sin `&&` ni `;`). En PowerShell, entrecomillar `'staging@{u}'`.

### 1. Estado

```
git rev-parse --abbrev-ref HEAD
git rev-parse --abbrev-ref --symbolic-full-name staging@{u}
git fetch origin staging
git rev-list --left-right --count staging...origin/staging
git status --porcelain=v1 -uall
```

La cuarta salida es `<adelante> <detrás>`. Si `detrás > 0`, detenerse:
- solo detrás y árbol limpio → proponer `git merge --ff-only origin/staging`;
- divergente → mostrar `git log --oneline --graph staging...origin/staging`.

### 2. Inventario de cambios

- Clasificar cada entrada de `git status` como **staged**, **unstaged** o **untracked**, y como **propia** (modificada por Claude en esta sesión para esta tarea) o **ajena** (todo lo demás).
- `git diff --cached --name-only` debe contener solo ficheros propios.
- **Fichero mixto**: si estaba modificado antes de la primera edición de Claude, o su diff contiene cambios que Claude no hizo, es mixto. Ante la duda, también. No separar fragmentos automáticamente.
- Commits pendientes: `git log --oneline origin/staging..staging`. Cada uno debe reconocerse como publicable.

### 3. Commit local (aún sin publicar)

Según la metodología de CLAUDE.md.

```
git add -- <rutas propias>
git diff --cached --name-only
git commit -m "<mensaje>"
git rev-parse HEAD
git rev-parse HEAD^{tree}
```

`V` = SHA y `T` = árbol resultantes. Se valida el commit, no el estado previo a él. Si falla una validación, la corrección es un commit nuevo `V2` (sin `--amend` ni `reset`) y se repite desde el paso 4; el registro de `V` no se hereda.

### 4. Identidad y validaciones

**Antes** de validar:

```
git status --porcelain=v1 -uall
git diff --binary V | git hash-object --stdin
git ls-files -o --exclude-standard | git hash-object --stdin-paths
```

La primera salida (`E0`) debe contener exactamente las entradas ajenas del paso 2, sin cambios propios residuales; `HEAD` debe ser `V`. La segunda es `H0` y la tercera `U0` (contenido de los untracked). Si no cuadra, el contenido del disco no es `V` → detenerse.

**Validaciones.** Lista de ficheros = los de `git diff --name-only origin/staging...V` (commits pendientes incluidos).

```
pnpm exec nx show projects --affected --files=<lista separada por comas>
```

Después, `pnpm exec nx run-many -t <target> -p <proyectos>` solo con targets que existan (`pnpm exec nx show project <p>`) o scripts del `package.json` raíz. No inventar comandos. `nx test` y `pnpm test` son no-op: no cuentan como prueba (véase el documento de evidencias).

| Cambio | Validación mínima |
|---|---|
| Markdown aislado (README, notas) | Revisión del contenido; lint de docs si existe el script |
| Docs consumidas por el build (MDX, contenido de Next, OpenAPI, comentarios que generan tipos) | Build o typecheck del proyecto que las consume |
| Código o configuración TS | Lint y typecheck o build de los proyectos afectados |
| Configuración raíz (`nx.json`, `tsconfig.base.json`, `.eslintrc*`, workspace) | Los targets anteriores en todos los proyectos que dependen de ella |
| `schema.prisma` o migraciones | Lo anterior más la validación o generación de Prisma, si hay un script; señalar la migración |
| `package.json` o `pnpm-lock.yaml` | Comprobar que el lockfile refleja el cambio. No instalar sin autorización explícita |
| Skills, settings o docs de `.claude/` | Revisión de contenido y de frontmatter; no hay build |

Fallos:
- Solo es **preexistente** un error documentado (CLAUDE.md o un registro de incidencias) cuyo mensaje y ubicación coinciden. Hay que mencionarlo en el informe.
- Cualquier otro error es una **regresión** → detenerse.
- No desactivar reglas ni filtrar salida para que pase.

**Después** de validar, repetir los tres comandos (`E1`, `H1`, `U1`) y `git rev-parse HEAD`. Debe cumplirse `E1 == E0`, `H1 == H0`, `U1 == U0` y `HEAD == V`. Cualquier diferencia (cambio concurrente, fichero generado sin ignorar, modificación ajena) significa que lo validado no es `V`: no registrar ni publicar, e informar.

### 5. Registro de evidencia

Escribir `.validation/<V completo>.json` con el formato de `docs/dev/EVIDENCIA_VALIDACION.md` (`env: "local"`, comandos, resultados, preexistentes, omitidas y pendientes). Es un fichero ignorado por Git: **no se hace commit** para registrarlo. Nunca marcar `vps-staging` sin confirmación del operador. Marcar `required: true` en toda validación obligatoria de la tabla que se omita y listar en `pending` lo que falte: un registro así no es promovible (y, si algo obligatorio quedó sin ejecutar, no se publica sin que el usuario lo decida).

### 6. Publicación de `V`

```
git log --oneline origin/staging..V
node .claude/scripts/git-guard.mjs push-staging V
```

`git-guard.mjs` es el único actor que publica en `staging`. Solo acepta el SHA completo `V` y comprueba: rama `staging`, HEAD == `V`, sin operación de Git en curso, entorno sin `GIT_CONFIG_*`, destino efectivo de `origin` (una única URL de push, igual a la de fetch; sin `pushurl` ni `pushInsteadOf` distintos ni `mirror`), fast-forward sobre `origin/staging` y evidencia `.validation/<V>.json` completa (criterios de `docs/dev/EVIDENCIA_VALIDACION.md`). Antes del push real simula `--dry-run --porcelain` y exige que la única referencia afectada sea `refs/heads/staging` (ningún tag ni otra rama, aunque `push.followTags` esté activo). Si rechaza o falla, detenerse y copiar el mensaje literal: no sustituirlo por un `git push` directo (está sujeto a confirmación y a las denegaciones globales). `--dry-run` solo simula; no modifica la configuración de Git.

### 7. Verificación e informe

```
git fetch origin staging
git rev-parse origin/staging
git status -sb
```

`origin/staging` debe coincidir con `V`. Informar de:
- `V`, `T` y los commits publicados;
- las validaciones ejecutadas, omitidas y por qué (entorno: local; VPS staging no verificado);
- los errores preexistentes;
- los cambios ajenos que quedan sin commitear;
- los pendientes.
