# Trabajar con Claude Code en Yo Te Invito

Guía breve. Las fuentes de verdad son `CLAUDE.md` (raíz), `.claude/rules/`, `.claude/settings.json` y `docs/`; esta guía solo orienta.

| Tema | Cómo |
|---|---|
| Iniciar una etapa | Abrir `claude` en la terminal de VS Code en la raíz. Pegar el prompt maestro (1 por etapa) y lanzar `/iniciar-etapa`. Para continuar una etapa previa, un prompt breve que cite `docs/context/NEXT_CHAT_HANDOFF.md`. |
| Encontrar documentación | Tabla «Dónde está cada cosa» de `CLAUDE.md`: estado `docs/roadmap/STATUS.md`, pendientes `BACKLOG.md`, decisiones `docs/decisions/DECISIONS.md`, informes `docs/audits/INDEX.md`. No leerlos por defecto; solo según la tarea. |
| Skills globales (manuales) | `/iniciar-etapa`, `/cerrar-slice`, `/cerrar-etapa`, `/handoff`, `/auditar-etapa`. El agente no puede invocarlas: las lanza el usuario. |
| Contexto | `/context` para medir; `/clear` o handoff cuando el contexto deje de aportar. Una conversación por etapa (≈5 slices máx.). Línea base con el perfil: 39.800 tokens al inicio (medido). |
| Cerrar un slice | `/cerrar-slice`; luego commit solo con autorización y staging por rutas explícitas (nunca `git add -A` global). Los cambios ajenos del working tree no entran. |
| Handoff | `/handoff` y actualizar `docs/context/NEXT_CHAT_HANDOFF.md`, `STATUS.md` y `BACKLOG.md`; decisiones nuevas en `DECISIONS.md`. |
| Consumo | Status Line (`profesional x/80pp`); el controlador es global y la atribución es una estimación local. Alta de un proyecto nuevo en el controlador: manual, fuera de este repo. |
| Permisos | Modo Manual. `allow`: comandos exactos revisados (lint, `shared build`, 6 tests puros). `ask`: builds, instalaciones, Prisma/DB, `smoke:*`, y ediciones de Prisma/auth/legal/`package.json`/`project.json`/`nx.json`/lockfiles. `deny`: reset/cleanup de DB, `migrate deploy/reset`, `db push`, lectura de `.env`. Ver con `/permissions`. Volver a revisar un comando autorizado si cambia su script. |
| Cuándo pedir autorización | Instalar dependencias/plugins, tocar Prisma/migraciones/auth, ejecutar scripts no revisados o con DB, commits, cualquier acción fuera del alcance de la tarea. |
| Prohibido para el agente | `git push`, merge no autorizado, SSH/SCP/SFTP/rsync, acceso a producción o al VPS, deploys, migraciones de producción, leer `.env`/credenciales, Auto Mode, Bypass Permissions, PowerShell como herramienta. |
| Actualizar el perfil | Editar `CLAUDE.md` (≤200 líneas, solo lo esencial), `.claude/rules/*.md` (frontmatter `paths:`) o `.claude/settings.json`. Los ficheros de settings los modifica el usuario (el entorno bloquea al agente). No duplicar `docs/rules/`. Preferencias personales: `.claude/settings.local.json` o `CLAUDE.local.md` (ignorados por Git). |
| LSP en un clon nuevo | `npm install -g typescript-language-server typescript` y `claude plugin install typescript-lsp@claude-plugins-official --scope project` (con autorización). Reversión: `claude plugin uninstall …` y `npm uninstall -g …`. |

Windows nativo no ofrece sandbox: los permisos reducen errores y prompts pero no aíslan el sistema.
