# Infraestructura S5 — Migración del repositorio del VPS de producción a `deploy`

Cierre de la etapa S5 (2026-11-30). Rama `staging`. Las operaciones en el VPS las ejecutó **solo el operador** (usuario `deploy`) y las auditó ChatGPT; Claude preparó los comandos de solo lectura y registra lo que el operador confirmó. Claude no accedió al VPS. Reglas: `docs/rules/PROJECT_INVARIANTS.md` (S3, S8–S9); registro: `docs/dev/EVIDENCIA_VALIDACION.md` §3.

**Alcance:** cambiar la rama de seguimiento de `/opt/yoteinvito` de `feat/v1-s03-api-foundation` a `deploy` conservando el mismo commit. **No** fue un despliegue: sin builds, instalaciones, migraciones, reinicios, cambios en base de datos, Nginx, systemd, DNS ni certificados.

## 1. Referencias Git (verificadas desde el clon local el 2026-11-30)

| Referencia | SHA |
|---|---|
| `origin/staging` (S4 publicada) | `3455c63230c5bb303c727a724792a140c7ce0a2e` |
| `origin/main` | `5c854f928fbc5a363d9427e7e65fab5f1849d9d9` |
| `origin/deploy` (publicado) | `5c854f928fbc5a363d9427e7e65fab5f1849d9d9` |

## 2. Resultado por slice

| Slice | Contenido | Resultado |
|---|---|---|
| S5.1 | Auditoría previa de solo lectura (bloque preparado por Claude, ejecutado por el operador) | PASS según el operador |
| S5.2 | Migración de la rama del VPS | PASS según el operador |
| S5.3 | Verificación posterior y comparación antes/después | PASS según el operador |
| S5.4 | Documentación y registro local de producción | Este informe; commit pendiente de autorización |

## 3. Evidencias confirmadas por el operador (2026-11-30)

VPS: Ubuntu 24.04.5 LTS, host `vps-6014705-x`, usuario `deploy`, repositorio `/opt/yoteinvito`.

| Dato | Antes | Después |
|---|---|---|
| Rama activa | `feat/v1-s03-api-foundation` | `deploy` (upstream `origin/deploy`) |
| HEAD | `5c854f928fbc5a363d9427e7e65fab5f1849d9d9` | idéntico |
| Árbol | `0699e203fe1b104ceb5b9be067694f3e2dce791d` | idéntico |
| Working tree | limpio | limpio |
| Rama histórica | existe | conservada |
| Operaciones Git en curso, hooks personalizados o activos | ninguno detectado | — |

Operaciones ejecutadas por el operador, en este orden:

1. `git fetch origin refs/heads/deploy:refs/remotes/origin/deploy`
2. Verificación de igualdad de SHA y de árbol entre `HEAD` y `origin/deploy`.
3. Verificación de working tree limpio y de que no existía rama `deploy` local.
4. `git switch -c deploy --track origin/deploy`

Servicios (valores idénticos antes y después):

| Servicio | Estado | MainPID | NRestarts | ActiveEnterTimestamp |
|---|---|---|---|---|
| `yti-api` | active/running | 41127 | 0 | 2026-11-30 16:38:47 -03 |
| `yti-web` | active/running | 41128 | 0 | 2026-11-30 16:38:47 -03 |
| `yti-scanner` | active/running | 26932 | 0 | 2026-11-28 08:14:47 -03 |

Endpoints, HTTP 200 antes y después: `http://127.0.0.1:3001/health`, `http://127.0.0.1:3000/`, `http://127.0.0.1:3002/`, `https://yoteinvito.club/`, `https://api.yoteinvito.club/health`, `https://scanner.yoteinvito.club/`.

## 4. Tres versiones distintas (no confundir)

| Concepto | SHA | Estado |
|---|---|---|
| Publicado en `deploy` | `5c854f928fbc5a363d9427e7e65fab5f1849d9d9` | Verificado (`git rev-parse origin/deploy`) |
| Presente en el checkout del VPS | `5c854f928fbc5a363d9427e7e65fab5f1849d9d9` | Confirmado por el operador (2026-11-30) |
| **Efectivamente ejecutado por los servicios** | — | **NO VERIFICADO.** No se infiere del checkout: no hay evidencia de qué build está en `dist/` ni `.next/` |

Consecuencia: `deployed_verified` queda en `null` y el rollback de **aplicación** sigue siendo NO VERIFICADO (se pregunta al operador, nunca se asume `origin/deploy`).

## 5. Registro local `.validation/production.json`

Fichero local e ignorado (`/.validation/`), no entra en commits. Creado con lo confirmado por el operador: `published_deploy.sha` y `vps_repo.sha` = `5c854f928fbc5a363d9427e7e65fab5f1849d9d9` (2026-11-30) y `deployed_verified = null`. Los campos `published_deploy` y `vps_repo.branch` se documentan en `EVIDENCIA_VALIDACION.md` §3. Se añade `docs/dev/EVIDENCIA_VALIDACION.md` a los documentos modificados.

## 6. Reversión de la rama (solo Git, sin efecto en servicios)

Si hubiera que volver al estado anterior, el operador (con el working tree limpio y sin tocar servicios, porque el commit es el mismo):

```bash
cd /opt/yoteinvito
git status --porcelain          # debe estar vacío
git rev-parse HEAD refs/heads/feat/v1-s03-api-foundation   # los dos SHA deben ser idénticos; si difieren, NO cambiar de rama
git switch feat/v1-s03-api-foundation
git rev-parse HEAD              # debe ser 5c854f928fbc5a363d9427e7e65fab5f1849d9d9
```

La rama `deploy` local no se elimina. Esto revierte **solo la rama de seguimiento**, no una versión de la aplicación (ver §4).

## 7. Limitaciones y NO VERIFICADO

- SHA efectivamente ejecutado por los servicios: **NV**.
- Automatizaciones externas (webhooks, runners, paneles del proveedor): **NV**; solo se comprobaron las locales del VPS.
- Los HTTP 200 son smoke checks de disponibilidad, no QA funcional.
- No se detectaron reinicios durante la migración (`NRestarts` y `ActiveEnterTimestamp` iguales); no se afirma disponibilidad continua absoluta.
- Los resultados provienen de salidas que pegó el operador; Claude no los reprodujo.

## 8. Documentos modificados en S5.4

`docs/deploy/DONWEB_PRODUCTION_RUNBOOK.md` (rama `deploy`, dominio `.club`, §26), este informe, `docs/audits/INDEX.md`, `docs/audits/INFRA_S4_SKILLS_PERMISOS_GIT.md` (estado de publicación de S4), `docs/roadmap/STATUS.md`, `docs/roadmap/BACKLOG.md`, `docs/decisions/DECISIONS.md` (D-PRD-5), `docs/context/NEXT_CHAT_HANDOFF.md`.
