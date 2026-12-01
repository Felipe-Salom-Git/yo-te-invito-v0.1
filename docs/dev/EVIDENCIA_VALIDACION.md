# Evidencia de validación y registro de producción

Fuente única del formato que usan las skills `publicar-staging`, `promover-main` y `preparar-release`. Los registros viven en `.validation/` (ignorado por Git, local a la máquina del operador): **no generan commits**, así que registrar la validación de un SHA nunca crea otro SHA sin validar.

Limitación: son ficheros locales, no firmados. No sustituyen a un CI; sirven para que una conversación posterior compruebe qué se validó y sobre qué contenido. Si `.validation/` falta, la evidencia es «no disponible» (nunca se presume).

## 1. Identidad del contenido validado

Un `git status` limpio tras el commit **no** prueba que se validó el contenido del commit. Protocolo (lo aplica `publicar-staging`):

1. Commit local `V` (sin push). `T = git rev-parse V^{tree}`.
2. Antes de validar: `E0 = git status --porcelain=v1 -uall`, `H0 = git diff --binary V | git hash-object --stdin` y `U0 = git ls-files -o --exclude-standard | git hash-object --stdin-paths` (contenido de los ficheros sin seguimiento). `E0` debe contener solo las entradas ajenas inventariadas y `HEAD` debe ser `V`.
3. Ejecutar las validaciones.
4. Después: `E1`, `H1` y `U1` con los mismos comandos y `HEAD` sigue siendo `V`. Debe cumplirse `E1 == E0`, `H1 == H0` y `U1 == U0`. Si no (cambio concurrente, fichero generado sin ignorar, modificación ajena), la validación **no** corresponde a `V` → no registrar como válida ni publicar.
5. Una corrección posterior se hace con un commit nuevo `V2` y se vuelve a validar desde el paso 1; el registro de `V` no se transfiere a `V2`.

Límites: `H` cubre ficheros versionados y `U` los sin seguimiento no ignorados; los ignorados (`node_modules`, `dist`, `.env`) quedan fuera por diseño. La detección de cambios de contenido en untracked (`U`) está implementada y **verificada en S4.5** (la edición del contenido de un untracked existente se detecta). Una validación en un checkout limpio sería más fuerte, pero exige instalar dependencias, que requiere autorización explícita.

## 2. Registro de validación `.validation/<SHA completo>.json`

`git-guard.mjs push-staging` valida este esquema completo antes de publicar (campos, tipos, fecha ISO-8601, listas obligatorias, `nx test` no-op) y rechaza lo incompleto.

```json
{
  "sha": "<40 hex>",
  "tree": "<40 hex>",
  "runs": [
    {
      "env": "local | vps-staging",
      "date": "YYYY-MM-DDTHH:MM:SS±hh:mm",
      "platform": "win32 · node <v> · pnpm <v>",
      "identity": { "status_before": "<hash o líneas>", "diff_hash_before": "<hash>", "diff_hash_after": "<hash>", "match": true },
      "commands": [
        { "cmd": "pnpm exec nx run api:lint", "result": "PASS | FAIL | PREEXISTENTE", "note": "" }
      ],
      "preexisting_errors": ["<mensaje literal y ubicación>"],
      "skipped": [{ "what": "<validación>", "why": "<motivo>", "required": false }],
      "pending": ["<validación pendiente>"]
    }
  ]
}
```

Reglas:
- `env: "local"` solo para ejecuciones en la máquina de desarrollo. `env: "vps-staging"` **solo** si el operador confirma que se ejecutó en el VPS de staging (hoy: pendiente de configuración); no se infiere.
- `nx test` y `pnpm test` son no-op: nunca cuentan como `PASS` ni se listan como prueba. Las pruebas reales son los scripts `test:*`/`smoke:*` de `apps/api/package.json`; si usan Prisma falso o necesitan PostgreSQL, indicarlo en `note`.
- Un `PREEXISTENTE` exige mensaje y ubicación idénticos a un error documentado.
- `required: true` marca una validación obligatoria según la tabla mínima de `publicar-staging` (o por riesgo del cambio) que no se ejecutó. `pending` lista lo que falta por hacer.
- Consumidores: aceptan un registro solo si `sha == C`, `tree == git rev-parse C^{tree}`, existe una ejecución con `identity.match == true`, todos los `commands` son `PASS` o `PREEXISTENTE`, `pending` está vacío y ningún `skipped` tiene `required: true`. **Cualquier `FAIL`, `pending` no vacío o `skipped` obligatorio rechaza el registro**: detenerse y mostrarlo; no decide el consumidor ni lo «compensa» con otra evidencia sin que el usuario lo indique. Informan qué `env` respalda y qué otras omisiones (`required: false`) hay.

## 3. Registro de producción `.validation/production.json`

Solo lo actualiza Claude **tras confirmación expresa del operador** (ninguna skill despliega ni accede al VPS). No se rellena por deducción.

```json
{
  "published_deploy": { "sha": "<40 hex | null>", "date": "", "confirmed_by": "operador" },
  "deployed_verified": { "sha": "<40 hex | null>", "date": "", "confirmed_by": "operador", "how_verified": "<p. ej. versión visible, health, logs>" },
  "vps_repo": { "sha": "<40 hex | null>", "branch": "<rama del checkout | null>", "date": "", "confirmed_by": "operador" },
  "previous_deployed_verified": { "sha": "<40 hex | null>", "date": "" }
}
```

Tres conceptos distintos:

| Concepto | Fuente | Significado |
|---|---|---|
| Publicado en `deploy` | `git rev-parse origin/deploy` | Lo que Git ofrece; no implica despliegue |
| Presente en el repo del VPS | `vps_repo.sha` (operador) | Código bajado, quizá sin construir/migrar |
| Desplegado y verificado | `deployed_verified.sha` (operador) | Versión efectivamente en producción |

`published_deploy` es el SHA de `origin/deploy` que el operador confirmó (no sustituye a `git rev-parse origin/deploy`, que manda al publicar). `vps_repo.branch` es informativo: la rama de seguimiento del checkout del VPS. Ninguno de los dos implica despliegue.

El punto de rollback es `deployed_verified.sha`. Si es `null` o el registro no existe, el rollback es **NO VERIFICADO**: se pregunta al operador, nunca se asume `origin/deploy`. Al confirmar un despliegue nuevo, el anterior `deployed_verified` pasa a `previous_deployed_verified`.
