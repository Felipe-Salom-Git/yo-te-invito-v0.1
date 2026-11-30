---
name: publicar-staging
description: Commitea y publica en origin/staging el trabajo terminado en la rama staging de Yo Te Invito, tras separar cambios propios y ajenos, validar el estado exacto que se va a publicar y empujar solo ese SHA. No toca main ni deploy.
when_to_use: "Ejemplos: «sube esto a staging», «haz commit y push», «publica los cambios en staging». No usar para promover a main, preparar releases ni desplegar."
argument-hint: "[descripción breve del cambio]"
---

# publicar-staging

Alcance: rama local `staging` → `refs/heads/staging` en `origin`. Ni `main`, ni `deploy`, ni tags, ni otras ramas.
Dentro de este alcance, la publicación puede ser automática si se cumplen todas las condiciones. Esta skill no concede permisos: CLAUDE.md, los permisos de Claude Code y las protecciones de GitHub prevalecen.

## Detenerse (sin intentar corregirlo) si

- La rama activa no es `staging`, HEAD está separado o hay un merge, rebase, cherry-pick o revert en curso.
- `staging` no sigue a `origin/staging`, o está detrás o divergente tras el fetch.
- Hay ficheros ajenos en el índice (staged) o un fichero mezcla cambios propios y ajenos.
- Hay cambios ajenos dentro de los proyectos afectados o en la configuración raíz: la validación no representaría lo que se publica.
- Una validación falla y no es un error preexistente documentado con el mismo mensaje.
- Una validación necesitaría instalar dependencias.
- Hay secretos o ficheros sensibles en el diff.
- Hay commits pendientes de publicar que no se reconocen como parte de esta tarea.
- El árbol o HEAD cambian entre la validación y el push, el push es rechazado o la verificación no cuadra.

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

### 3. Validaciones sobre el estado exacto a publicar

Lista de ficheros cambiados respecto a `origin/staging` = ficheros de los commits pendientes (`git diff --name-only origin/staging...staging`) + ficheros propios staged, unstaged y untracked.

```
pnpm nx show projects --affected --files=<lista separada por comas>
```

Después, `pnpm nx run-many -t <target> -p <proyectos>` solo con targets que existan (`pnpm nx show project <p>`) o scripts del `package.json` raíz. No inventar comandos. `nx test` es no-op: no cuenta como prueba.

| Cambio | Validación mínima |
|---|---|
| Markdown aislado (README, notas) | Revisión del contenido; lint de docs si existe el script |
| Docs consumidas por el build (MDX, contenido de Next, OpenAPI, comentarios que generan tipos) | Build o typecheck del proyecto que las consume |
| Código o configuración TS | Lint y typecheck o build de los proyectos afectados |
| Configuración raíz (`nx.json`, `tsconfig.base.json`, `.eslintrc*`, workspace) | Los targets anteriores en todos los proyectos que dependen de ella |
| `schema.prisma` o migraciones | Lo anterior más la validación o generación de Prisma, si hay un script; señalar la migración |
| `package.json` o `pnpm-lock.yaml` | Comprobar que el lockfile refleja el cambio. No instalar sin autorización explícita |

Fallos:
- Solo es **preexistente** un error documentado (CLAUDE.md o un registro de incidencias) cuyo mensaje y ubicación coinciden. Hay que mencionarlo en el informe.
- Cualquier otro error es una **regresión** → detenerse.
- No desactivar reglas ni filtrar salida para que pase.

### 4. Commit

Según la metodología de CLAUDE.md.

```
git add -- <rutas propias>
git diff --cached --name-only
git commit -m "<mensaje>"
git rev-parse HEAD
```

`V` = SHA resultante. Después, `git status --porcelain=v1 -uall` debe mostrar exactamente las entradas ajenas inventariadas en el paso 2, sin cambios propios residuales. Si no, el estado validado no es `V` → detenerse.

### 5. Publicación de `V`

```
git log --oneline origin/staging..<V>
git push origin <V>:refs/heads/staging
```

Antes del push, `git rev-parse HEAD` debe seguir siendo `V`. Prohibido: `-f`, `--force`, `--force-with-lease`, `+` en el refspec, `--all`, `--mirror`, `--tags`, `--delete` y `push` sin refspec. Si el push se rechaza, detenerse y copiar el mensaje literal.

### 6. Verificación e informe

```
git fetch origin staging
git rev-parse origin/staging
git status -sb
```

`origin/staging` debe coincidir con `V`. Informar de:
- `V` y los commits publicados;
- las validaciones ejecutadas, omitidas y por qué;
- los errores preexistentes;
- los cambios ajenos que quedan sin commitear;
- los pendientes.
