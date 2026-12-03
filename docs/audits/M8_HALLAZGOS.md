# M8 — Inventario de hallazgos y registro de correcciones

Severidad según el prompt de M8 (P0 crítico · P1 alto · P2 medio · P3 bajo). Estado: ABIERTO · CORREGIDO · ACEPTADO · BLOQUEANTE‑B (impide el Dictamen B) · OPERADOR. Se actualiza por slice.

| ID | Sev. | Hallazgo | Evidencia | Estado |
|---|---|---|---|---|
| H‑24 | **P1** | Borrar físicamente un `User` que otorgó consentimiento con prueba `ACCOUNT_SESSION` fallaba (500): el `ON DELETE SET NULL` anula `userId` antes que `actorUserId` y viola `CommercialConsentEvent_actor_rules_check`. Afectaba a `deleteUser` y al borrado profundo (`executeUser`). Ninguna prueba con Prisma en memoria podía detectarlo | `docker/m8/sql/h24-user-delete-with-ledger.sql` (error reproducido en la base migrada antes del arreglo) | **CORREGIDO** (C‑1) |
| H‑25 | P2 | Deriva preexistente entre `schema.prisma` y las migraciones, **idéntica antes y después de Marketing** (84 líneas de `migrate diff`): p. ej. `NotificationChannel` no tiene `PUSH` en una base creada solo con migraciones (insertar `NotificationDeliveryLog` con ese canal falla `22P02`), `TicketStatus` conserva `RESALE_PENDING`, faltan valores de `NotificationKind`, índices con nombre truncado distinto, `updatedAt` con `DEFAULT` en BD y no en el schema. No la introduce Marketing; **producción podría o no tenerla** | `docs/audits/M8_INFORME_MIGRACIONES.md` §1; pruebas del sembrador | ABIERTO → OPERADOR: `prisma migrate diff --from-url <prod> --to-schema-datamodel` (solo lectura) y decidir si se corrige con una migración aditiva (no autorizada en M8) |
| H‑26 | P3 | La CLI de Prisma carga `apps/api/.env` (real) aunque se defina `DATABASE_URL`; el resto de variables no se sobrescribe. En M8 el destino lo fija el entorno explícito y el guardia | salida «Environment variables loaded from .env» | ACEPTADO (mitigado con el guardia y sin leer el fichero) |
| H‑27 | P3 | Contradicción documental de Node: runbook de producción (Node 20) vs `CLAUDE.md`/entorno (Node 22) | `DONWEB_PRODUCTION_RUNBOOK.md` §8.1 | OPERADOR: confirmar la versión del VPS |
| H‑28 | P3 | El checklist M1 cita «117 migraciones» (la cuenta real es 116 + 8 = 124) | `ls apps/api/prisma/migrations` | ACEPTADO (documental) |

## Registro de correcciones
| ID | Hallazgo | Cambio | Verificación |
|---|---|---|---|
| C‑1 | H‑24 | `AdminUsersService.anonymizeConsentLedgerForUserDelete` (UPDATE único: `anonymizedAt` + `userId`/`actorUserId` a NULL, única modificación que admite el trigger append‑only) invocado antes de `tx.user.delete` en `deleteUser` y en `AdminDeepDeleteService.executeUser` (rama de borrado físico). Sin migración ni dependencias; el evento se conserva anonimizado | SQL real: usuario borrado y evento conservado y anonimizado (`h24-…sql`); `nx run api:lint` y `tsc` PASS; `test:marketing-access`, `test:marketing-staff-admin` PASS. **Pendiente en S3:** repetir por HTTP (`DELETE /admin/users/:id`) |

## Hallazgos de S3/S4 (checkpoint 2026-12-03; detalle de pruebas en `docs/context/M8_CHECKPOINT.md`)
| ID | Sev. | Hallazgo | Evidencia | Estado |
|---|---|---|---|---|
| H‑29 | P3 | El borrador acepta un asunto con `{{firstName}}`, pero la confirmación lo rechaza (`INVALID_CONTENT`, `details: null`: no indica el campo). Diseño: asunto sin variables | `assertSubjectHasNoVariables` | ABIERTO (UX; mensaje con el campo) |
| H‑30 | P3 | Varios `smoke:*` están obsoletos y fallan sin relación con Marketing (`smokeApiUrl is not defined`, `userId` inexistente en `ProducerProfile`, error de sintaxis en `smoke-user-portal.ts`); sin cambios desde `5c854f9` | `git diff 5c854f9 HEAD` vacío para esos scripts | ABIERTO (herramientas) |
| H‑31 | P2 | Tras iniciar sesión como MARKETING en `/marketing/login` la redirección cliente **no ocurre** (≥ 20 s; con recargar entra). Con `/login` de consumidor sí funciona. El servidor responde bien (RSC 200). Causa no determinada (sospecha: `router.push` + `router.refresh()` consecutivos). Además: todas las pantallas del portal tienen 0 `<h1>` y 2 `<main>` (el segundo ya figuraba como diferido en M1) | `docker/m8/browser/ui-flows.cjs`, `dbg-login*.cjs` | ABIERTO — confirmar en navegador manual (M9.1) y corregir |
| H‑32 | **P1/P2** | Si Redis pierde su estado (reinicio sin persistencia o `FLUSH`), la programación repetible del *tick* desaparece y las campañas quedan `SCHEDULED` indefinidamente hasta reiniciar la API. El checklist M5‑F2 esperaba «el siguiente tick reencola». Reproducido: tras `docker stop/start` de Redis una campaña de 3 destinatarios no se envió en 60 s | `docker/m8/http/s4-mini.mjs` (FAIL) | **CORRECCIÓN EN EL ÁRBOL DE TRABAJO, SIN COMMIT NI VERIFICAR** (C‑2): `registerTick()` idempotente cada 30 s en `marketing-campaign-engine.service.ts`. Pendiente: reiniciar la API, repetir `s4-mini`, regresión |
| H‑33 | P3 | Resultado SMTP incierto (conexión cortada tras aceptar el mensaje) ⇒ reintento ⇒ **correo duplicado** (2 destinatarios inciertos recibieron 2 copias cada uno). Es el riesgo aceptado en D‑MKT‑42 | `s4-campaign.mjs` | ACEPTADO (documentar para el operador) |
| H‑34 | **BLOQUEANTE‑B** | **Nueva baja tras consentimiento posterior (M5.3 §G):** un externo que se dio de baja, volvió a consentir por doble opt‑in y quiere bajarse otra vez **no tiene mecanismo**: el enlace del correo anterior ya usado no revoca (idempotente por destinatario) y no existe baja pública por correo. Brecha confirmada por HTTP+SQL (`CON-7.4`) | `docker/m8/http/s3-consent.mjs` | ABIERTO — bloquea habilitar envíos a externos; diseño y aprobación pendientes (S5/M9) |
| I‑1 | info | Una dirección de **cuenta registrada sin contacto vinculado** recibe la solicitud de doble opt‑in igual que cualquiera (respuesta uniforme, vínculo perezoso) | `DOI-2.2` | ACEPTADO |

### C‑2 (corrección pendiente de verificar)
`MarketingCampaignEngine.registerTick()` + `setInterval` de 30 s (con `unref` y limpieza en `onModuleDestroy`). Sin migración ni dependencias. **No verificada**: la API en ejecución sigue con el código anterior.
