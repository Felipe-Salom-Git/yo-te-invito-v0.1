# M8 — Checkpoint de interrupción (2026-12-03, mediodía)

Para retomar **exactamente desde S4**. Rama `staging` (local; **sin push ni deploy**). Etiquetas: PASS · FAIL · PARCIAL · NO EJECUTADO.

## 1. Estado de Git
- Commits de M8: `20ddae5` (S1) y `41797e0` (S2). Commits de M7 siguen sin publicar. `main`/`deploy` intactas; stashes `crlf-email-queue-local` y `admin-gastro-locations-wip` preservados; `.claude/settings.json.20261130_180329.bak` y `.cursorignore` ajenos sin tocar.
- **Cambios sin commitear antes de este checkpoint:** `apps/api/src/modules/marketing-campaigns/marketing-campaign-engine.service.ts` (**C‑2 / H‑32, sin verificar**), `docker/m8/m8-guard.sh` (permite SMTP 51026) y herramientas nuevas: `docker/m8/{start-api.sh,api-supervisor.cjs,smtp-fault-proxy.cjs,m8-mail.env,clear-limits.sh,routes-snapshot.txt}`, `docker/m8/http/`, `docker/m8/browser/`. Se guardan en un commit de checkpoint (ver `git log -1`).
- Cambio de producto ya comprometido en S2: C‑1 (H‑24) en `admin-users.service.ts` y `admin-deep-delete.service.ts`.

## 2. Qué sigue activo (no eliminado)
| Recurso | Estado |
|---|---|
| Contenedores `yti-m8-postgres` (:55432), `yti-m8-redis` (:56379), `yti-m8-mailpit` (:51025/:58025) | **activos** (no se eliminan; red `yti-m8-net`, volumen `yti-m8-pgdata`) |
| `yo-te-invito-postgres` (:5433, desarrollo) | ajeno, intacto |
| Bases M8 | `yti_m8_test_fresh`, `_upgrade` (la usan API y suites), `_restore`, `_perf` (vacía), `_scratch_test` |
| API de pruebas (`node dist/main.js`, **PID 17928**, :3101, modo `M8_MAIL=1`, SMTP 51026) | **sigue viva, huérfana**: `TaskStop` detuvo el envoltorio, no el hijo de Windows; `taskkill` está denegado. Corre con el código ANTERIOR a C‑2 |
| Web de pruebas (`next start`, **PID 22180**, :3100) | **sigue viva, huérfana** (mismo motivo) |
| Relé SMTP con fallos (:51026/:51027) | **detenido** (puertos libres) |
| Redis (estado) | contiene claves de BullMQ y limitadores de las pruebas; sin persistencia |
Para liberar: el operador ejecuta `! taskkill //PID 17928 //F` y `! taskkill //PID 22180 //F` (o cierra desde el Administrador de tareas). No hay riesgo de salida: no hay relé SMTP y todo apunta a `127.0.0.1`.

## 3. Pruebas ejecutadas y resultados (scripts en `docker/m8/`; evidencia detallada en `M8_QA_MATRIX`, `M8_INFORME_MIGRACIONES`, `M8_HALLAZGOS`)
| Bloque | Resultado |
|---|---|
| Validaciones de partida (`shared`/`api` build, `prisma validate`, `api:lint`, 48 scripts unitarios) | PASS |
| S2: base nueva, actualización de la referencia, 8 migraciones, huellas, 63 casos SQL, respaldo/restauración | PASS (ver informe) |
| `s3-auth.mjs` (login, refresh, logout, registro, cuentas MARKETING, matriz 12 rutas × 10 perfiles, tenants) | **200/200 PASS** |
| `s3-crm.mjs` (alta manual, dedupe, teléfono compartido, tenants, privacidad, segmentos, CSV, 2.000 filas, concurrencia, integridad C1–C5) | **67/67 PASS** tras ajustar mis tests (cuotas 5/h: el limitador funciona) |
| `s3-consent.mjs` (texto versionado, DOI, token, GRANTED único bajo concurrencia, campaña a externo, List‑Unsubscribe, H‑12, nueva baja) | **46/46 conforme** (la última pasada tenía 1 FAIL de mi test, ya corregido y **no reejecutado**); **`CON-7.4` confirma la brecha H‑34** |
| `s3-delete.mjs` (H‑24 por HTTP, libro, terceros, tenants, borrado profundo) | **21/21 PASS** |
| `s3-sweep.mjs` (1.650 GET sin parámetros × 10 perfiles) | **0 errores 5xx** |
| Smokes heredados (`smoke:*`) | `test:v34-e32-auth-http` y `smoke:referrals` PASS; 7 fallan por scripts obsoletos (H‑30) |
| `s4-campaign.mjs` (49 destinatarios; relé con 550/451/incierto/lento) | 40 ok sin duplicados; 3 permanentes sin correo + supresión `HARD_BOUNCE`; 3 temporales entregados al 3.er intento; 2 inciertos → 2 copias cada uno (H‑33); métricas coherentes (reintentos 8). Los chequeos finales del script no terminaron por un error SQL de mi script (resultados verificados a mano) |
| `s4-redis-down.mjs` | 503 en 8 rutas con Redis caído (falla cerrado); API se recupera sin reiniciar. «Baja válida sin Redis» **NO EJECUTADO** (faltó un token; Mailpit se vació) |
| `s4-mini.mjs` (tras reiniciar Redis sin persistencia) | **FAIL → H‑32** |
| Navegador real (Chromium del Playwright del repo): `ui-pass.cjs`, `ui-flows.cjs` | `ui-flows` 27/28: vista previa con `sandbox` sin scripts/same‑origin y CSP, texto escapado, doble opt‑in de punta a punta, hash del token borrado, `noindex`/`no-referrer`, 6 pestañas de métricas, 0 hosts externos. FAIL: redirección tras login (H‑31). `ui-pass`: portal carga en 14 rutas × 2 anchos y sin desborde a 360 px; 0 `<h1>` y 2 `<main>` (H‑31) |
| Web build con entorno M8 (`next build`) | PASS (sobrescribió `apps/web/.next`, artefacto regenerable) |

## 4. Hallazgos
Ver `docs/audits/M8_HALLAZGOS.md`. **Corregidos:** H‑24 (verificado SQL y HTTP). **Corrección sin verificar:** H‑32 (C‑2). **Bloqueante del Dictamen B:** H‑34 (nueva baja tras consentimiento posterior). **Abiertos:** H‑25 (deriva preexistente de schema; el operador debe correr `migrate diff` de solo lectura), H‑29, H‑30, H‑31; aceptados H‑26, H‑27, H‑28, H‑33, I‑1.

## 5. Para retomar (orden)
1. Operador: liberar PIDs 17928 y 22180 (§2).
2. Arrancar la API con el supervisor como tarea de la sesión: `node docker/m8/api-supervisor.cjs <log> mail=1` (reinicios/paradas por `docker/m8/.api-control`: `restart [KEY=VAL]` | `stop`; **solo gestiona su propio hijo**) y el relé: `node docker/m8/smtp-fault-proxy.cjs`. Web: `next start -p 3100` con el entorno M8 (ver comando del historial de `docker/m8/browser`/`M8_INFORME`).
3. Verificar **C‑2/H‑32**: reiniciar la API, repetir `s4-mini.mjs` tras detener/arrancar Redis; regresión `test:marketing-*` y `nx run api:lint`.
4. S4 pendiente: baja válida con Redis caído (capturar token antes); limitadores distribuidos con 2 instancias; reinicio del worker a mitad de envío; cancelación y detención; reenvío manual; presupuesto diario; modos `auth-fail`/`drop` del relé; jobs heredados `campaign-emails`; métricas M7 contra SQL; `EXPLAIN (ANALYZE)` H‑17/H‑18 con volumen (`yti_m8_test_perf`, vacía) y 2.000 filas/5.000 destinatarios.
5. S3 residual: XLSX, revisión de evidencia por ADMIN, solicitudes de confirmación desde importación, regresiones de compra/pago DEMO y scanner (PWA).
6. S5: correcciones, regresión completa (48 scripts, builds), `M8_CIERRE`, informe de rendimiento y de respaldo, checklist de producción (incluir comandos de solo lectura de H‑25 y evaluación de su impacto en `PUSH`/`NotificationKind`), `M9_HANDOFF`, dictámenes A y B (B: **no apto** mientras H‑34 siga abierto).

## 6. Restricciones vigentes
Sin push ni deploy; sin producción ni datos reales; interruptores comerciales solo en el entorno M8 (`m8-mail.env`, relé → Mailpit); no eliminar contenedores, volúmenes ni datos; no leer `.env` reales.
