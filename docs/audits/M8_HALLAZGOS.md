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
