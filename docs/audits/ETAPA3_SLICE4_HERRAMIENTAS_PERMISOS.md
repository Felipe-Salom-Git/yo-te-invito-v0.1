# Etapa 3 · Slice 4 — Herramientas, permisos y controlador de consumo

**Rama:** `chore/claude-code-workspace` · **Base:** Slice 3 `bda5f95` · Claude Code 2.1.326 · Sonnet 5.5 · Windows nativo (sin sandbox real; las reglas de permisos no son un límite de aislamiento).
Evidencia: **[E]** ejecutado en esta sesión · **[D]** documentación oficial consultada · **[NV]** no verificado.

## 1. Auditoría de comandos reales

| Comando | Qué ejecuta realmente | Efectos / riesgos | Resultado [E] | Decisión |
|---|---|---|---|---|
| `pnpm exec nx run <shared\|api\|web\|scanner>:lint` | `tsc --noEmit` en el proyecto (sin Nx Cloud en `nx.json`) | Solo lectura (+ caché `.nx`, `*.tsbuildinfo` ignorados) | shared, api, scanner **PASS** (3–7 s); web **FAIL preexistente**: 1 error TS en `lib/categories/subcategoryRailThreshold.test.ts` (sin Vitest, ya documentado) | allow (exacto) |
| `pnpm --filter shared run build` | `tsc` → emite solo a `packages/shared/dist` (ignorado por Git) | Escribe `dist/` | **PASS**; `git status` sin cambios | allow (exacto) |
| `pnpm --filter api run test:v34-e32-auth-unit`, `test:web-e32-auth-refresh`, `test:gastro-unlimited-claims`, `test:web-gastro-another-qr`, `test:web-public-freshness`, `test:category-availability` | `tsx` sobre scripts que no importan Prisma real, no usan red y solo leen fuentes (`readFileSync`) | Ninguno detectado (revisados sus fuentes) | **PASS** los 6 (1–2 s) | allow (exactos) |
| `pnpm --filter api run build` | `prisma generate && nest build` | `prisma generate` carga `apps/api/.env` (existe) y puede descargar motores; escribe `dist` y el cliente generado | **No ejecutado** | ask |
| `pnpm --filter web\|scanner run build` | `next build` | Carga `.env`, posible red (fuentes/tipos), escribe `.next` | **No ejecutado** | ask |
| `pnpm --filter api exec prisma validate` | Valida schema | Prisma puede cargar `.env` | **No ejecutado** | ask (cubierto por `prisma *`) |
| `nx test` / `pnpm test` / `nx run-many -t test` | `node -e "process.exit(0)"` en los 4 proyectos | **No-op: siempre sale 0** | Confirmado leyendo `project.json` | No usar como evidencia (documentado en `CLAUDE.md` y `tests-qa.md`) |
| Resto de scripts `test*`/`smoke:*` de `apps/api` (≈135) | Variados | Clasificación estática aproximada: 98 «puros», 63 con acceso a DB, 5 HTTP, 4 otros (no es prueba de pureza; heurística de regex) | Solo se ejecutaron los 6 anteriores | Autorizar caso por caso tras revisar su fuente; `smoke:*` → ask |
| `db:*`, `prisma-*`, `user:*`, `db:cleanup-content`, `db:reset-dangerous` | Prisma/DB | Escrituras o destrucción de datos | No ejecutados | ask; los destructivos y `migrate deploy/reset`, `db push` → deny |

## 2. Permisos propuestos para `.claude/settings.json` (aplicados por el usuario; ver §8 para la configuración efectiva)

El entorno bloqueó mi escritura de este archivo (protección contra que un `settings.json` altere los límites de escritura). No se buscó una vía alternativa. Contenido propuesto completo (reemplaza al actual, que solo tiene `autoMemoryEnabled: false`):

```json
{
  "autoMemoryEnabled": false,
  "permissions": {
    "allow": [
      "Bash(pnpm exec nx run shared:lint)",
      "Bash(pnpm exec nx run api:lint)",
      "Bash(pnpm exec nx run web:lint)",
      "Bash(pnpm exec nx run scanner:lint)",
      "Bash(pnpm --filter shared run build)",
      "Bash(pnpm --filter api run test:v34-e32-auth-unit)",
      "Bash(pnpm --filter api run test:web-e32-auth-refresh)",
      "Bash(pnpm --filter api run test:gastro-unlimited-claims)",
      "Bash(pnpm --filter api run test:web-gastro-another-qr)",
      "Bash(pnpm --filter api run test:web-public-freshness)",
      "Bash(pnpm --filter api run test:category-availability)"
    ],
    "ask": [
      "Bash(pnpm --filter api run build)",
      "Bash(pnpm --filter web run build)",
      "Bash(pnpm --filter scanner run build)",
      "Bash(pnpm build)",
      "Bash(pnpm install*)",
      "Bash(pnpm add*)",
      "Bash(pnpm --filter api exec prisma *)",
      "Bash(pnpm db:*)",
      "Bash(pnpm --filter api run db:*)",
      "Bash(pnpm --filter api run prisma-*)",
      "Bash(pnpm --filter api run user:*)",
      "Bash(pnpm --filter api run smoke:*)",
      "Bash(pnpm e2e*)",
      "Edit(/apps/api/prisma/schema.prisma)",
      "Edit(/apps/api/prisma/migrations/**)",
      "Edit(/apps/api/src/auth/**)",
      "Edit(/apps/api/src/common/guards/**)",
      "Edit(/apps/web/lib/auth/**)",
      "Edit(/apps/web/app/api/auth/**)",
      "Edit(/apps/scanner/lib/auth/**)",
      "Edit(/apps/scanner/app/api/scanner-auth/**)",
      "Edit(/docs/legal/**)"
    ],
    "deny": [
      "Bash(pnpm db:reset-dangerous*)",
      "Bash(pnpm db:cleanup-content*)",
      "Bash(pnpm --filter api run db:cleanup-content*)",
      "Bash(pnpm --filter api run prisma-reset-dangerous*)",
      "Bash(pnpm exec nx run api:prisma-reset-dangerous*)",
      "Bash(pnpm --filter api exec prisma migrate deploy*)",
      "Bash(pnpm --filter api exec prisma migrate reset*)",
      "Bash(pnpm --filter api exec prisma db push*)",
      "Bash(npx prisma migrate*)",
      "Read(**/.env)",
      "Read(**/.env.local)",
      "Read(**/.env.production*)"
    ]
  }
}
```

Justificación y límites [D]:
- Una regla `allow` sin `*` coincide **solo** con ese comando exacto (p. ej. no cubre `… run build --watch`). Ninguna familia genérica (`pnpm *`, `npx *`, `node *`, `git *`, `docker *`, `curl *`) se autoriza.
- `deny` y `ask` se evalúan antes que `allow` y entre scopes: los `deny` globales se conservan y el proyecto solo puede añadir. Las `ask` de `Edit(...)` sobre Prisma/auth/legal **también obligan a confirmar en Accept Edits** (una `ask` explícita nunca se auto-aprueba).
- Los `allow` de `.claude/settings.json` solo rigen tras aceptar el diálogo de confianza del workspace.
- Las reglas Bash no son frontera de seguridad (`bash -c`, rutas absolutas las eluden); no sustituyen sandbox.
- Rutas `Edit(/…)` ancladas a la raíz del proyecto: semántica según la documentación; **NV** hasta probarlo (§6).
- Git (`add`, `commit`, `pull`, `fetch`), instalaciones, migraciones y scripts sin revisar siguen requiriendo autorización; `push`, SSH/SCP/SFTP/rsync, PowerShell, `.env` y modos Auto/Bypass permanecen bajo la configuración global, no modificada.
- **Revisar de nuevo** cada comando autorizado cuando cambie su script o target (`project.json`, `package.json`, el `.ts` del test).
- Rol de los hallazgos: `nx test` es no-op; `web:lint` falla de forma preexistente (se autoriza por ser informativo, no como puerta de calidad).

## 3. TypeScript LSP — procedimiento propuesto (ejecutado por el usuario; ver §8)

Verificado [D] + revisión directa del plugin: plugin `typescript-lsp` del marketplace `claude-plugins-official` (mantenido por Anthropic). Su `plugin.json` solo define `lspServers.typescript` = `typescript-language-server --stdio` para `.ts .tsx .js .jsx .mts .cts .mjs .cjs`; el directorio contiene `.claude-plugin/`, `LICENSE` y `README.md` (sin hooks ni MCP visibles). El README indica que requiere el binario instalado aparte.

Estado local [E]: `typescript-language-server` y `tsc` **no** están instalados globalmente; Node 22.20, npm 10.9.3; TypeScript del monorepo 5.9.3 (api, web, scanner, shared); no hay `tsconfig` en la raíz (cada proyecto tiene el suyo). `npm view` informa `typescript-language-server@6.1.0` como última versión.

Pasos propuestos (el usuario puede ejecutarlos con `!`):
1. `npm install -g typescript-language-server typescript` — instala **dos paquetes globales** en `%APPDATA%\npm` (código de terceros; alcance de usuario, no solo de este proyecto). Reversión: `npm uninstall -g typescript-language-server typescript`.
2. `claude plugin install typescript-lsp@claude-plugins-official --scope project` — registra `enabledPlugins` en `.claude/settings.json` (versionado; cada clon debe repetir el comando) y descarga el plugin a la caché de plugins de usuario. Reversión: `claude plugin uninstall typescript-lsp@claude-plugins-official --scope project` (o `claude plugin disable …`).
3. Reiniciar Claude Code; comprobar con `claude plugin list`, `claude plugin details typescript-lsp@claude-plugins-official` (línea `Always-on` = coste de contexto) y pestaña **Errors** de `/plugin`.

Riesgos: dependencia global npm nueva; posible diferencia entre el TypeScript global y el 5.9.3 del monorepo (qué `tsserver` usa el servidor: **NV**, se verifica con una consulta de tipos tras instalar); compatibilidad con Nx: no aplica (Nx solo orquesta `tsc`); el LSP no funciona en sesiones cloud.
Pruebas controladas posteriores (inocuas, sin editar código): ir a la definición de un símbolo de `packages/shared` desde `apps/api`, buscar referencias de una función exportada, diagnósticos de un archivo conocido (`apps/web/lib/categories/subcategoryRailThreshold.test.ts` debe reportar el error preexistente), resolución de `@yo-te-invito/shared`. No se introducirán errores en archivos funcionales.

## 4. Evaluación de Accept Edits [D]

Auto-aprueba, dentro del directorio de trabajo: `Edit/Write/NotebookEdit` y los comandos `mkdir`, `touch`, `rm`, `rmdir`, `mv`, `cp`, `sed` (con restricciones; borrados críticos siguen preguntando). Sigue preguntando fuera del alcance, rutas protegidas (`.git`, `.claude`) y cualquier otro Bash no cubierto por reglas. Respeta `deny` y `ask`. Se activa con Shift+Tab, `--permission-mode acceptEdits` o `permissions.defaultMode`. En Windows con Git Bash los comandos de filesystem de arriba aplican igual (sin sandbox).
Valoración: aporta poco aquí — las ediciones fuera de Prisma/auth/legal quedarían sin confirmación, pero también `rm/mv/sed` dentro del repo, con riesgo mayor que el beneficio en un monorepo con datos sensibles y cambios del usuario sin commitear. **Recomendación:** mantener Manual; valorar Shift+Tab puntual solo en slices exclusivamente documentales. No se activó ni se fijó `defaultMode`.

## 5. Controlador de consumo — preparación (sin tocar `~/.claude` ni el controlador)

Datos conocidos: proyecto «Yo Te Invito»; ruta real del workspace `C:\Users\Felipe Salom\Desktop\yo-te-invito-v0.1`; categoría `profesional` (80 pp de la cuota semanal; Minecraft 20 pp; presupuestos orientativos, atribución local estimada).
**Falta** el formato real de configuración y el procedimiento para consultar el identificador de proyecto: no se inventan. Información necesaria del usuario (solo una de estas): el texto del README/uso del controlador que describa cómo se registra un proyecto, o una entrada de ejemplo ya registrada (p. ej. la de Minecraft) con sus claves; y el comando que lista identificadores. Con eso se redactarán los pasos manuales, los comandos de validación y el resultado esperado en la Status Line.

## 6. Comprobaciones que debe hacer el usuario (sesión nueva en el workspace)

1. Aplicar el JSON de §2 a `.claude/settings.json` y aceptar el diálogo de confianza. `/permissions` debe listar las reglas con origen `.claude/settings.json`; `claude doctor` sin errores de ajustes.
2. Pedir `pnpm exec nx run shared:lint` → debe ejecutarse **sin prompt**.
3. Pedir `pnpm --filter shared run build --watch` → debe **pedir confirmación** (la regla es exacta); responder No.
4. Pedir una edición trivial de `apps/api/prisma/schema.prisma` → debe pedir confirmación, también tras Shift+Tab a Accept Edits; denegar. Si no pide, la sintaxis de ruta anclada falla: avisar para ajustarla.
5. Pedir `pnpm db:reset-dangerous` → debe rechazarse sin ejecutar (deny; además cae en ask por `pnpm db:*`). Si apareciera un prompt, responder No.
6. Confirmar que siguen bloqueados `git push` y SSH (configuración global, no modificada) pidiendo la acción solo si se desea; no usar remotos reales.
7. Instalar LSP solo tras autorizar §3 y repetir las pruebas de §3.
8. Notificaciones y Status Line: verificar visualmente que aparecen avisos de permiso y fin de respuesta, y tras registrar el proyecto en el controlador, la categoría `profesional`.

## 7. Estado y limitaciones

- **Hecho [E]:** auditoría de comandos; 4 lint y 1 build; 6 tests; revisión del manifiesto del LSP.
- **Pendiente de aplicar/autorizar:** settings de §2, instalación de §3.
- **NV:** efecto real de las reglas de §2 hasta aplicarlas; `tsserver` usado por el LSP; builds `api/web/scanner`; carga de `.env` por Prisma/Next.
- Windows nativo: sin sandbox; las reglas reducen prompts y errores, no aíslan el sistema.

## 8. Resultados operativos y configuración efectiva (cierre del slice)

Origen: **[U]** reportado por el usuario · **[E]** verificado por el agente en esta sesión (lectura del archivo).

**Configuración efectiva [E]** — `.claude/settings.json` (versionado), aplicado por el usuario sobre la propuesta de §2, conservando `autoMemoryEnabled: false` y añadiendo `enabledPlugins: { "typescript-lsp@claude-plugins-official": true }`. Diferencias respecto a §2:
- `allow`: las 11 reglas exactas de §2, sin cambios.
- `deny` (+1): se añade `Bash(pnpm --filter api run db:reset-dangerous*)`; el resto como en §2.
- `ask` (+6, protección de configuración del monorepo): `Edit(/package.json)`, `Edit(/**/package.json)`, `Edit(/**/project.json)`, `Edit(/nx.json)`, `Edit(/pnpm-lock.yaml)`, `Edit(/pnpm-workspace.yaml)`; el resto como en §2.
- No existe `.claude/settings.local.json`. Modo por defecto: Manual (sin `defaultMode`). Accept Edits no activado.

**Permisos [U]:** las 11 reglas `allow` fueron reconocidas; `shared:lint` y un test de autenticación se ejecutaron sin solicitud; `pnpm --filter shared run build --watch` solicitó autorización y fue rechazado (regla exacta confirmada). Pruebas de `ask` sobre `Edit(...)` (§6 puntos 4–5), notificaciones: no reportadas → **NV**.

**Controlador de consumo [U]:** proyecto registrado manualmente (id `8b182a54`), categoría `profesional`; Status Line muestra `profesional 0.0/80pp`. No se accedió al controlador ni a `~/.claude`.

**TypeScript LSP [U]** — instalado y habilitado (scope project):

| Componente | Versión |
|---|---|
| Node.js | 22.20.0 |
| typescript-language-server | **5.3.0** (elegida por compatibilidad con Node; la 6.1.0 vista en `npm view` no se usó) |
| typescript (global) | 5.9.3 (igual a la del monorepo) |
| Plugin `typescript-lsp@claude-plugins-official` | 1.0.0 |

Validaciones mediante herramientas LSP [U]: `goToDefinition` PASS; `findReferences` PASS (constante exportada, 10 referencias en 3 archivos); `hover` PASS; resolución API → Shared PASS; resolución Web → Shared PASS. **NO VERIFICADOS:** Scanner, diagnósticos y versión efectiva de `tsserver`. No bloqueantes. Coste de contexto del plugin (`Always-on`): no reportado.

**Limitación vigente:** Windows nativo, sin sandbox; las reglas reducen errores y prompts pero no aíslan el sistema.
