# M8‑S1 — Entorno, referencia de producción y plan definitivo

Fecha: 2026‑12‑03 · Rama `staging` (local; **sin push, deploy, producción ni comunicaciones reales**) · HEAD de partida `75a892a`. Etiquetas: **PASS** · **FAIL** · **NO EJECUTADO** · **NV** (no verificado). Complementa [`M8_HANDOFF`](../context/M8_HANDOFF.md) y [`M7_CIERRE`](./M7_CIERRE.md).

## 1. Estado de partida verificado
| Ítem | Resultado |
|---|---|
| Rama / HEAD | `staging` / `75a892a` (PASS) |
| `origin/staging` | `a248548`; 4 commits de M7 sin publicar (`8f23011`, `67d3425`, `7921c89`, `75a892a`) (PASS) |
| `origin/main` = `origin/deploy` | `5c854f9` (2026‑11‑30) — no se tocan |
| Ajenos preservados | `.claude/settings.json.20261130_180329.bak`, `.cursorignore`, stashes `crlf-email-queue-local` y `admin-gastro-locations-wip` (PASS) |
| Migraciones | 124 en HEAD; **8** de Marketing sin aplicar, nombres exactos confirmados contra el repositorio |
| Docker | 29.2.0 operativo. Existía el contenedor de desarrollo `yo-te-invito-postgres` (:5433, volumen `yo-te-invito-v01_postgres_data`): **no se usa ni se toca** |
| Validaciones de partida | `shared` build, `prisma validate`, `api build`, `nx run api:lint`: **PASS**. 48 scripts unitarios: ver §5 |

## 2. Referencia de producción (PROVISIONAL)
No existe confirmación fechada del operador de la versión efectiva del VPS. Mejor referencia local: **`5c854f9`** (cabeza común de `origin/main` y `origin/deploy`, 2026‑11‑30).
| Elemento | Valor | Fuente |
|---|---|---|
| Commit de referencia | `5c854f9` (**provisional**) | `git for-each-ref` |
| Migraciones previas a Marketing | **116**; última `20261128150000_auth_refresh_sessions` | `git ls-tree 5c854f9` (0 de Marketing; HEAD = 116 + 8 = 124) |
| PostgreSQL | 16+ (runbook DonWeb §8.5); M8 usa **16.13** | `DONWEB_PRODUCTION_RUNBOOK.md` |
| Redis | 7+ con `requirepass` (runbook §8.6/§10); M8 usa **7.4.12** | ídem |
| Node | **Contradicción documental**: el runbook instala Node 20 LTS; `CLAUDE.md` y el entorno local usan Node 22 (`v22.20.0`). Se audita con 22; el operador debe confirmar la versión del VPS | runbook §8.1 vs `CLAUDE.md` |
| Prisma | `^5.22.0` (`@prisma/client` y CLI) | `apps/api/package.json` |
| Dependencias de cola/correo | `bullmq ^5.70.4`, `ioredis ^5.10.0`, `nodemailer ^7.0.3` | ídem |
| Nota | La checklist M1 menciona «117 migraciones»: está desactualizada (la cuenta real es 116 + 8). Gana el código | — |

**Comandos de solo lectura para el operador** (confirmar la referencia; no ejecutados por el agente): `git -C <repo> rev-parse HEAD`; `npx prisma migrate status` (solo lectura); `psql -c "select count(*), max(migration_name) from _prisma_migrations where finished_at is not null"`; `psql -c "show server_version"`; `redis-server --version`; `node -v`; `pnpm -v`. Se ampliarán en el checklist de producción (S5).

## 3. Entorno Docker aislado (S1)
Definido en `docker/m8/` (versiones fijadas; todo ficticio; solo `127.0.0.1`).
| Recurso | Nombre | Detalle |
|---|---|---|
| Proyecto Compose / red / volumen | `yti-m8` / `yti-m8-net` / `yti-m8-pgdata` | propios, no compartidos con desarrollo |
| PostgreSQL | `yti-m8-postgres` · `postgres:16-alpine` (16.13) | `127.0.0.1:55432`; bases `yti_m8_test_*` por escenario |
| Redis | `yti-m8-redis` · `redis:7.4-alpine` (7.4.12) | `127.0.0.1:56379`, `requirepass`, sin persistencia, `cap_drop ALL`, sin root, solo lectura |
| SMTP | `yti-m8-mailpit` · `axllent/mailpit:v1.27.0` | SMTP `127.0.0.1:51025`, UI `127.0.0.1:58025`; sin relé configurado ⇒ no sale al exterior |
| Puertos de apps M8 | API 3101 · web 3100 · scanner 3102 | distintos de desarrollo (3001/3000/3002) |
| Guardia | `docker/m8/m8-guard.sh` | falla si `DATABASE_URL`, `REDIS_URL` o SMTP no son los de M8, si hay credenciales de integraciones (Getnet, Google, GCS) o si los contenedores no están sanos. Probado: 1 positivo y 3 negativos (BD de desarrollo :5433, SMTP ajeno, credencial de Getnet) |
| Limpieza | `docker/m8/m8-down.sh` | solo `compose -p yti-m8 down -v`; **nunca** `prune` |

Reglas operativas de M8: (1) siempre `set -a; . docker/m8/m8.env; set +a; bash docker/m8/m8-guard.sh` antes de cualquier proceso con efectos; (2) no se lee ni se carga `apps/api/.env` ni `apps/web/.env` (reales): los procesos reciben el entorno de `m8.env` y las integraciones se anulan explícitamente; (3) imágenes: solo oficiales y fijadas; (4) los interruptores comerciales se abren únicamente durante pruebas SMTP y se vuelven a cerrar; no se modifican los valores por defecto del repositorio.

## 4. Plan por slices
| Slice | Objetivo | Validación / evidencia | Commit |
|---|---|---|---|
| **S1** (este) | Contexto, referencia, Docker, guardia, matriz y plan | guardia positiva/negativa; validaciones de partida | `docs/infra(m8): S1 …` |
| **S2** Migraciones e integridad | Escenario A (base nueva, `migrate deploy` ×2, `migrate status`, diff de schema); Escenario B (116 migraciones de la referencia + datos ficticios generados **con el schema anterior**, inventario y huellas, backup, 8 migraciones con tiempos y bloqueos, comparación, CHECK/triggers, restauración en base independiente, compatibilidad del código anterior) | informe de integridad, informe de backup/restauración, `M8_QA_MATRIX` | `…(m8): S2 …` |
| **S3** Integración y seguridad | Arranque real de API/web/scanner; HTTP por rol y tenant; regresiones (registro, login, refresh, recuperación, portales, scanner, referidos); CRM, importaciones, consentimientos, doble opt‑in; **H‑12** y el requisito de nueva baja tras un consentimiento posterior | matriz con PASS/FAIL, hallazgos | `…(m8): S3 …` |
| **S4** Campañas, métricas y rendimiento | Redis/limitador/BullMQ reales; SMTP local (fallos temporales/permanentes/inciertos, `List-Unsubscribe`); concurrencia; métricas M7 contra SQL; `EXPLAIN (ANALYZE)` H‑17/H‑18 con volumen; navegador si hay herramienta disponible | informe de rendimiento | `…(m8): S4 …` |
| **S5** Auditoría y cierre | Correcciones P0/P1, regresión, builds, hallazgos, `M8_CIERRE`, dictámenes A y B, checklist de producción, `M9_HANDOFF` | todos los entregables del prompt §28 | `…(m8): S5 …` |

## 5. Riesgos y puntos de detención previstos
- **Escenario B exige el schema de `5c854f9`**: se reconstruye aplicando solo sus 116 migraciones (copia temporal de la carpeta sin las 8) y se genera un cliente Prisma desde el `schema.prisma` de esa revisión en un directorio de trabajo, para sembrar sin usar el schema nuevo.
- **No hay migraciones ni dependencias nuevas autorizadas**: un defecto de migración o un índice propuesto (H‑17/H‑18) se documenta y se detiene para decisión.
- **Navegador**: pendiente de confirmar qué herramienta hay disponible; si no hay, se registra NO EJECUTADO (sin simulación estática).
- **Riesgo de contaminación por `.env` reales**: mitigado con el guardia y el entorno explícito; ningún `.env` real se lee.
- Detención inmediata ante: posible acceso a datos reales, destino incierto, defecto que requiera migración/dependencia/cambio de política de consentimiento.

## 6. Criterios de aceptación de M8
Dictamen A (técnico) y B (comunicaciones) independientes, con todos los casos en PASS/FAIL/NO EJECUTADO; cero P0/P1 abiertos para un dictamen favorable; evidencia reproducible con comandos y versiones; Git final sin push; recursos Docker de M8 identificables y eliminables por nombre.
