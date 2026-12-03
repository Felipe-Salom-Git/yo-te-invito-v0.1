# Handoff autosuficiente — M9 (preparación del despliegue en producción)

Para abrir una conversación nueva. **M9 NO se inició.** Requiere (1) aprobación expresa del cierre de M8 y (2) autorización independiente para preparar el despliegue. Etiquetas: **[código]** verificado · **[NV]** no verificado · **[M8]** evidencia de la auditoría local.

## 1. Orden del roadmap
M8 (cerrada, pendiente de aprobación) → **M9** preparación de producción → **M9.1** QA manual del operador y validación con el cliente → **M6** WhatsApp (postergada). Lee primero: `CLAUDE.md`, `docs/rules/PROJECT_INVARIANTS.md`, [`M8_CIERRE`](../audits/M8_CIERRE.md) (dictámenes A y B), [`M8_HALLAZGOS`](../audits/M8_HALLAZGOS.md), [`M8_QA_MATRIX`](../audits/M8_QA_MATRIX.md), [`M8_CHECKLIST_PRODUCCION`](../audits/M8_CHECKLIST_PRODUCCION.md), [`M8_INFORME_MIGRACIONES`](../audits/M8_INFORME_MIGRACIONES.md), [`M8_INFORME_RESPALDO`](../audits/M8_INFORME_RESPALDO.md), [`M8_INFORME_RENDIMIENTO`](../audits/M8_INFORME_RENDIMIENTO.md).

## 2. Dónde estás
- Rama `staging` local, **sin push ni deploy**; `origin/staging` en `a248548`. **Commits sin publicar:** 4 de M7 (`8f23011`, `67d3425`, `7921c89`, `75a892a`) + M8 (`20ddae5`, `41797e0`, `0ba5cdb`, `c30dd37` y el de cierre). Ajenos a preservar: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes (`crlf-email-queue-local`, `admin-gastro-locations-wip`). `main` y `deploy` en `5c854f9`: no tocar.
- **Cambios de producto de M8 (en el SHA a desplegar):** C‑1 (borrado de usuarios con consentimiento `ACCOUNT_SESSION`), C‑2 (tick de campañas tras reiniciar Redis, por eventos), C‑3 (`jobId` por «ranura de trabajo»: reenvíos y diferidos por presupuesto), C‑4 (login MARKETING con navegación completa).
- **Migraciones:** 8 de Marketing sin aplicar en producción (`20261202120000_marketing_role` … `20261203100000_marketing_external_contacts`); **M8 no añadió ninguna**. Referencia de producción **provisional** `5c854f9` (116 migraciones).
- **Entorno de pruebas M8** (no eliminado): contenedores `yti-m8-postgres` (:55432), `yti-m8-redis` (:56379), `yti-m8-mailpit` (:51025/:58025), red `yti-m8-net`, volumen `yti-m8-pgdata`; bases `yti_m8_test_{fresh,upgrade,restore,perf}`. Retirada por nombre: `bash docker/m8/m8-down.sh` (nunca `prune`). **Procesos de prueba**: la API y el web/scanner se lanzan por supervisor (`api-supervisor.cjs`, `web-supervisor.cjs`: órdenes `stop` por fichero de control); los `next start` lanzados antes como tareas sueltas pueden quedar huérfanos (el agente no puede usar `taskkill`): revisar `netstat -ano | findstr :3100 :3101 :3102`.

## 3. Qué debe hacer M9 (propuesta, a aprobar)
1. **Cerrar H‑25 con el operador:** ejecutar los comandos de solo lectura de `M8_CHECKLIST_PRODUCCION` §1 sobre producción y devolver la salida; si faltan `PUSH`/`NotificationKind`, decidir una migración aditiva (requiere autorización; no se creó ninguna).
2. **Decidir H‑34** (baja permanente accesible tras un consentimiento posterior): diseño + aprobación + implementación + QA; hasta entonces el Dictamen B sigue en **NO APTO**.
3. Runbook de despliegue: ventana, respaldo verificado en base aparte, `prisma migrate deploy` (solo), orden de arranque (API → web → scanner), verificación, **configuración cerrada** (ver checklist §4), plan de recuperación (código / restauración / hacia adelante) y criterios de aborto.
4. Documentar para el operador: H‑33 (duplicados ante resultado SMTP incierto), H‑36 (diferidos esperan hasta ~24 h), `FLUSHALL` con la conexión viva exige reiniciar la API, Redis con persistencia.
5. Decidir sobre el índice `(tenantId, occurredAt)` del libro (opcional; migración aparte, `CREATE INDEX CONCURRENTLY` fuera de transacción de Prisma si hay volumen) y los pendientes P3 (H‑29 mensaje con el campo; h1/main en el portal; smokes obsoletos H‑30).
6. Publicación: `publicar-staging` solo con autorización expresa sobre el SHA; `main`/`deploy` solo con autorización sobre el SHA completo (S3–S4, S8–S9).

## 4. NO verificado en M8 (pasa a M9.1 / operador)
Compra/pago `DEMO` y tickets, scanner PWA funcional (solo sirve 200), importación XLSX, ZIP bomb real y kill durante importación, campaña de 5.000 destinatarios por la API, arranque de la aplicación anterior completa sobre el schema nuevo, concurrencia/atomicidad M1‑B3/B5, carreras baja↔confirmación↔envío y fallo del libro, accesibilidad con lector de pantalla y teclado, SPF/DKIM/DMARC y límites reales del proveedor SMTP, R‑17 (jurídico), rendimiento sobre el hardware de producción.

## 5. Entorno y cuidados
Windows + Git Bash, sin Python. `docker/m8/m8.env` y `m8-mail.env` son ficticios; **nunca** cargar `apps/*/.env` reales (la CLI de Prisma los carga automáticamente: el destino lo fijan las variables explícitas y `m8-guard.sh`). En la herramienta de shell se alteran barras invertidas y comillas invertidas: escribir ficheros con las herramientas de edición. `prisma generate` falla (EPERM) si hay una API en marcha que usa el motor: parar la API antes. `pnpm test` y `nx test` son no-ops: la evidencia son los scripts `test:*` y las suites de `docker/m8/`.

## 6. Prompt de arranque sugerido
> Repo de Yo Te Invito, rama `staging` (local; sin push ni deploy). Lee `CLAUDE.md`, `PROJECT_INVARIANTS.md`, `docs/context/M9_HANDOFF.md` y `docs/audits/M8_CIERRE.md`. Apruebo el cierre de M8 y autorizo iniciar **M9** con este alcance: […]. Ejecuta `/iniciar-etapa` y propón un plan por slices sin migraciones ni dependencias nuevas salvo que las justifiques y yo las apruebe.
