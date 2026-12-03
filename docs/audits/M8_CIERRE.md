# M8 — Auditoría integral con Docker local: informe de cierre consolidado

Fecha: 2026‑12‑03 · Rama `staging` (**local; sin push, deploy, producción, comunicaciones ni datos reales**). Etiquetas: **PASS · FAIL · PARCIAL · NO EJECUTADO**. Estado: **M8 CERRADA A LA ESPERA DE LA APROBACIÓN EXPRESA DEL USUARIO**; **M9 no se inició** (requiere aprobación del cierre y autorización independiente para preparar el despliegue).

Documentos: [`M8_S1_PLAN`](./M8_S1_PLAN.md) · [`M8_QA_MATRIX`](./M8_QA_MATRIX.md) · [`M8_INFORME_MIGRACIONES`](./M8_INFORME_MIGRACIONES.md) · [`M8_INFORME_RESPALDO`](./M8_INFORME_RESPALDO.md) · [`M8_INFORME_RENDIMIENTO`](./M8_INFORME_RENDIMIENTO.md) · [`M8_HALLAZGOS`](./M8_HALLAZGOS.md) (hallazgos y registro de correcciones) · [`M8_CHECKLIST_PRODUCCION`](./M8_CHECKLIST_PRODUCCION.md) · [`M9_HANDOFF`](../context/M9_HANDOFF.md) · [`M8_CHECKPOINT`](../context/M8_CHECKPOINT.md).

---
## DICTAMEN A — Integridad y despliegue técnico: **APTO CON CONDICIONES**
Fundamento (evidencia ejecutada, no inferida):
- **Migraciones:** base nueva (124/124) y actualización de la referencia `5c854f9` con 546 filas ficticias: huellas de las **86 tablas** y 95 sumas numéricas idénticas antes/después; esquema **idéntico** por ambos caminos (2.533 elementos); 8 migraciones en 10–108 ms sin advertencias; sin columnas nuevas en tablas existentes. **PASS.**
- **Restricciones:** 63 casos SQL de CHECK/trigger/FK/append‑only, todos por el motivo previsto. **PASS.**
- **Respaldo/restauración** (solo Docker): restauración en base independiente con huellas idénticas; `migrate deploy` posterior correcto. **PASS.**
- **Arranque real** de API (DI, Prisma, Redis, BullMQ), web y scanner. **PASS.**
- **Seguridad/roles/tenants:** 200 comprobaciones HTTP (12 rutas × 10 perfiles, sesiones, staff suspendido/revocado/eliminado, aislamiento) **200/200**; barrido de **1.650 GET sin 5xx**; MARKETING sin capacidades de consumidor; ADMIN sin envío; motor heredado 410. **PASS.**
- **Regresión:** 48/48 scripts unitarios, builds `shared`/`api`/`web`, `lint` api/shared/scanner (web: solo el error `vitest` preexistente). **PASS.**
- **Rendimiento:** todas las consultas medidas < 25 ms con ~74 mil eventos y 100 mil filas por tabla de actividad. **PASS.**
- **Resiliencia:** reinicio de la API a mitad de envío (120/120, 0 duplicados), reinicio de Redis, Redis caído (falla cerrado), dos instancias, cancelación, reenvío, presupuesto. **PASS** tras las correcciones.

Defectos encontrados y **corregidos en esta etapa** (commits locales, sin publicar): **H‑24 (P1)** borrado de usuarios con consentimiento; **H‑35 (P1)** destinatarios que nunca se enviaban (reenvíos y diferidos por presupuesto); **H‑32 (P2)** campañas detenidas tras perder Redis su estado; **H‑31 (P2)** login de MARKETING sin redirección.

**Condiciones que el operador debe verificar/cumplir sobre producción (no verificables localmente):**
1. **Referencia efectiva:** confirmar commit, migraciones (esperadas 116 + 8), PostgreSQL, Redis y Node reales (la referencia `5c854f9` es **provisional**; Node 20 vs 22, H‑27).
2. **H‑25 (deriva preexistente de schema):** ejecutar los comandos de solo lectura del checklist y decidir. Si faltan en producción `PUSH` (`NotificationChannel`) o los 4 valores de `NotificationKind`, fallarán en ejecución las notificaciones push, ofertas de transferencia, valoraciones pendientes (tarea programada) y alertas de seguimiento. **No es un riesgo de arranque ni de Marketing**, pero **no se asume inexistente**.
3. Respaldo previo verificado en base aparte, ventana de mantenimiento y escrituras detenidas; solo `prisma migrate deploy`; verificación de conteos posterior.
4. Redis **con persistencia**; configuración comercial **cerrada** al desplegar (ver checklist §4).
5. Las correcciones C‑1…C‑4 están en commits locales de `staging`: el SHA a desplegar debe **incluirlas**; publicarlas exige autorización expresa (no se hizo push).
6. **Casos NO EJECUTADOS** (ver riesgos residuales): compra/pago DEMO y scanner PWA funcionales, XLSX, ZIP bomb, kill durante importación, campaña de 5.000, arranque de la aplicación anterior completa, concurrencia/atomicidad M1‑B3/B5, accesibilidad con lector de pantalla/teclado → QA manual del operador (M9.1).
No se garantiza riesgo cero.

---
## DICTAMEN B — Habilitación de comunicaciones comerciales: **NO APTO — mantener todos los envíos deshabilitados**
Un dictamen técnico favorable no autoriza ningún envío real. Motivos:
1. **H‑34 (BLOQUEANTE, confirmado por HTTP+SQL):** un contacto externo que se dio de baja, volvió a consentir por doble opt‑in y quiere bajarse otra vez **no tiene mecanismo**: el enlace del correo anterior ya usado no revoca y no existe baja pública por correo. Hay que **diseñar y aprobar** una baja permanente accesible (p. ej. enlace permanente por contacto o página pública de baja por correo con respuesta uniforme) antes de enviar a externos.
2. **R‑17:** revisión jurídica pendiente (texto de consentimiento, retención D‑MKT‑19, qué ve Marketing de contactos sin consentimiento, correo de confirmación).
3. **Entregabilidad no demostrable localmente:** Mailpit/relé prueban formato, cabeceras (`List-Unsubscribe`, `List-Unsubscribe-Post`), reintentos y baja, **no** SPF/DKIM/DMARC, reputación del dominio ni límites reales del proveedor (el operador debe fijar presupuesto y ritmo por debajo de ellos).
4. **Configuración:** `API_PUBLIC_URL` https público obligatoria (sin ella el motor no abre), `MARKETING_UNSUBSCRIBE_SECRET` ≥ 32, remitentes autorizados; interruptores y presupuestos en cero hasta decidir.
5. **Comportamientos a comunicar al operador:** resultado SMTP incierto ⇒ reintento ⇒ **correo duplicado posible** (H‑33, aceptado D‑MKT‑42); destinatarios diferidos por presupuesto esperan hasta ~24 h aunque se amplíe el presupuesto (H‑36).
Verificado a favor: consentimiento explícito y versionado; doble opt‑in con token solo en el fragmento y sin confirmación al abrir; baja del titular sin usuario aceptada por CHECK/trigger (H‑12) e idempotente; baja válida registrada con Redis caído; exclusión coherente en CRM, estimación y campañas; auth‑fail SMTP sin supresiones; rechazo permanente ⇒ supresión `HARD_BOUNCE`.

---
## 1. Referencia, entorno y versiones
Commit de referencia **provisional** `5c854f9` (116 migraciones); HEAD de partida `75a892a`; commits de M8: `20ddae5` (S1), `41797e0` (S2), `0ba5cdb` (checkpoint), `c30dd37` (S3/S4) y el de cierre (S5). Docker aislado `docker/m8/` (proyecto `yti-m8`, red `yti-m8-net`, volumen `yti-m8-pgdata`, solo `127.0.0.1`): PostgreSQL **16.13**, Redis **7.4.12**, Mailpit **v1.27.0**, relé SMTP con fallos propio (reenvía solo a Mailpit), Node 22.20.0, pnpm 9.14.2, Prisma 5.22.0, Chromium del Playwright del repositorio (build 1208). Guardia `m8-guard.sh` (1 positivo y 3 negativos), `m8.env`/`m8-mail.env` ficticios, `.env` reales nunca leídos, interruptores comerciales abiertos solo en el entorno M8 y vueltos a cerrar.

## 2. Resultados por área (detalle en la matriz)
| Área | Resultado |
|---|---|
| Migraciones/integridad/backup | PASS (informes S2) |
| Auth/roles/tenants/staff | `s3-auth` 200/200; barrido 1.650 GET sin 5xx |
| CRM/importaciones/segmentos/concurrencia | `s3-crm` 67/67; `s3-concurrency` 5/5; evidencia→DOI `s3-evidence` 14/14 |
| Consentimientos/DOI/H‑12 | `s3-consent` 46/46 (con `CON-7.4` confirmando la brecha H‑34) |
| H‑24 por HTTP | `s3-delete` 21/21 |
| Campañas/SMTP/Redis/BullMQ | `s4-campaign` (40 ok, 3 permanentes, 3 temporales, 2 inciertos), `s4-restart` 5/5, `s4-multi` 5/5, `s4-lifecycle` 18/18, `s4-budget`, `s4-baja-redis` 6/6, `s4-redis-down` 8/9 (+6/6) |
| Métricas M7 | `s4-metrics` 28/28 |
| Rendimiento | informe: < 25 ms; índice del libro propuesto (no aplicado) |
| Navegador real | `ui-flows` 27/28 (+ login corregido), `ui-pass`: portal 14 rutas × 2 anchos sin desborde a 360 px; **sin peticiones a hosts externos**; iframe de vista previa con `sandbox` sin scripts/same‑origin y CSP, texto escapado |
| Matriz consolidada | **41 PASS · 24 PARCIAL · 10 NO EJECUTADO · 1 FAIL** (de 76 casos de agente) + 3 del operador |

## 3. Hallazgos (resumen; ver `M8_HALLAZGOS`)
Corregidos y verificados: H‑24, H‑32, H‑35, H‑31 (C‑1…C‑4). **Bloqueante B:** H‑34. Abiertos: H‑25 (operador), H‑29, H‑30, H‑36; menores aceptados: H‑26, H‑27, H‑28, H‑33, I‑1. a11y: 0 `<h1>` y 2 `<main>` por pantalla del portal (H‑31, P3, ya diferido desde M1).

## 4. Limitaciones y riesgos residuales
Un solo equipo, volumen sintético y datos ficticios; el rendimiento y los tiempos de migración **no** se extrapolan al VPS; Mailpit no valida entregabilidad; las pruebas de `FLUSHALL` con la conexión viva requieren reiniciar la API (documentado); el cliente Prisma anterior pasó 86/86 modelos pero **no** se arrancó la aplicación anterior; los smokes heredados están obsoletos (H‑30) y no se usaron como evidencia; en el repositorio persisten el error `vitest` de `web:lint` y los procesos de prueba deben detenerse al terminar (ver estado final).

## 5. Comandos y evidencias
Scripts reproducibles en `docker/m8/` (`http/*.mjs`, `browser/*.cjs`, `sql/*.sql`, `seed/*.cjs`, `smtp-fault-proxy.cjs`, `api-supervisor.cjs`, `web-supervisor.cjs`, `start-api.sh`, `m8-guard.sh`, `clear-limits.sh`, `m8-down.sh`). Resultados JSON/registro en el directorio temporal de la sesión (no versionados; sin credenciales ni datos personales).

## 6. Estado final de Git y de los recursos de prueba
Rama `staging`, **sin push**. Ajenos preservados: `.claude/settings.json.20261130_180329.bak`, `.cursorignore` y los 2 stashes. `main` y `deploy` intactas. Ficheros de control locales `docker/m8/.*-control` sin versionar. Contenedores `yti-m8-*` activos (no eliminados; `docker/m8/m8-down.sh` los retira por nombre). Procesos de prueba activos al cierre: ver `M9_HANDOFF` §2.
