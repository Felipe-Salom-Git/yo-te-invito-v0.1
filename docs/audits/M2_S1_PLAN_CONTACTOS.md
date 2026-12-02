# M2-S1 — Plan definitivo: base centralizada de contactos

Fecha: 2026-12-02 · Rama `staging` (local; sin push, sin deploy, **migraciones sin aplicar**). Aprobado por el usuario (arquitectura A1, D1–D8 y condiciones de integridad). Decisiones: `DECISIONS.md` D-MKT-13…D-MKT-18. Handoff de partida: [`../context/M2_HANDOFF_CONTACTOS.md`](../context/M2_HANDOFF_CONTACTOS.md).

## 1. Alcance
**Entra:** modelos `Contact`, `ContactIdentity`, `ContactInteraction` (+ migración aditiva `20261202140000_contact_base`, **sin aplicar**); utilidades compartidas (normalización de email y teléfono, edad); servicio interno de captura; servicio interno de vinculación `User↔Contact`; contratos Zod; pruebas unitarias; documentación.
**No entra:** endpoints (públicos o administrativos), formularios, registro, «Completá tu perfil», portal, segmentación, exportación, campañas, WhatsApp, consentimientos, backfill, política de retención, cambios en `auth/`, `UserMarketingPreference` o el worker de campañas. **Ningún flujo existente invoca los servicios nuevos.**

## 2. Modelo
Enums: `ContactDataTrust {CAPTURED, ACCOUNT}` · `ContactIdentityType {EMAIL, PHONE}` · `ContactVerificationMethod {ACCOUNT_EMAIL}`.

**`Contact`** — `id`, `tenantId` (FK `Tenant`, Restrict), `fullName?`, `city?`, `birthDate? @db.Date`, `fullNameTrust?`, `cityTrust?`, `birthDateTrust?`, `linkedUserId? @unique` (FK `User`, SetNull), `linkedAt?`, `linkMethod?`, `createdAt`, `updatedAt`, `deletedAt?`, `anonymizedAt?`. `@@unique([id, tenantId])`, `@@index([tenantId, createdAt])`. Sin email ni teléfono (viven solo en `ContactIdentity`) y **sin ningún campo de consentimiento**.

**`ContactIdentity`** — `id`, `tenantId`, `contactId` (FK compuesta `(contactId, tenantId) → Contact(id, tenantId)`, Restrict), `type`, `valueNormalized`, `emailUniqueKey?`, `primaryKey?`, `isPrimary`, `verifiedAt?`, `verifiedVia?`, `retiredAt?`, `anonymizedAt?`, `firstSeenAt`, `lastSeenAt`, timestamps.
Únicos: `(tenantId, emailUniqueKey)` · `(contactId, primaryKey)` · `(contactId, type, valueNormalized)`. Índices: `(tenantId, type, valueNormalized)`, `(contactId)`. **El teléfono no es único por tenant.**

**`ContactInteraction`** (append-only, **solo datos estructurados**) — `id`, `tenantId`, `contactId` (FK compuesta, Restrict), `kind`, `sourceChannel`, `sourceEntityType?`, `sourceEntityId?`, `outcome`, `appliedFields String[]`, `ignoredFields String[]`, `requestKey`, `payloadHash?`, `actorUserId?` (FK `User`, SetNull), `occurredAt`. Único `(tenantId, sourceChannel, requestKey)`; índices `(contactId, occurredAt)`, `(tenantId, occurredAt)`, `(actorUserId)`. **No hay `payload` libre, mensajes, IP, user agent, tokens ni credenciales.** Solo se guardan nombres de campos aplicados/ignorados, nunca sus valores.

`User` y `Tenant` solo ganan campos de relación inversa (sin DDL).

## 3. Restricciones en SQL (solo en la migración; Prisma no las modela)
- **Email activo único:** `emailUniqueKey IS NOT NULL ⇔ (type = EMAIL AND retiredAt IS NULL)` y `emailUniqueKey = valueNormalized` cuando existe. La clave auxiliar no puede usarse para eludir la deduplicación: no puede ser `NULL` en un email activo ni diferir del valor.
- **Una sola primaria activa por tipo y contacto:** `primaryKey IS NOT NULL ⇔ (isPrimary AND retiredAt IS NULL)`, `primaryKey = type::text`; una identidad retirada nunca es primaria.
- **Verificación:** `verifiedAt` y `verifiedVia` van juntos; `ACCOUNT_EMAIL` solo en identidades EMAIL.
- **Formato:** email en minúsculas, recortado, con `@`, ≤ 254; teléfono `^\+[1-9][0-9]{6,14}$` (E.164). Las identidades anonimizadas quedan exentas y deben estar retiradas.
- **Contacto:** `birthDate ≥ 1900-01-01`; cada `*Trust` es no nulo ⇔ su dato lo es; `linkedUserId`, `linkedAt` y `linkMethod` van juntos; un contacto anonimizado no tiene datos personales ni vínculo; longitudes máximas.
- **Interacción:** `requestKey` de 8 a 128 caracteres; `kind` y `sourceChannel` con patrón `^[A-Z][A-Z0-9_]{1,63}$`.
- **Límite conocido:** la coincidencia de tenant de `linkedUserId` y `actorUserId` con el del contacto **no** puede imponerse con una FK compuesta sin romper el borrado físico de usuarios (`admin-deep-delete`) ni con triggers sin poder probarlos aquí. Se exige dentro de la transacción del servicio, con pruebas, y se añade una consulta de integridad al checklist de QA.

## 4. Reglas de comportamiento
**Identidad.** El email normalizado (`trim` + minúsculas, como `auth.service`) deduplica dentro del tenant. El teléfono (E.164 con `libphonenumber-js`, país de referencia explícito) **nunca** fusiona: dos contactos pueden compartir número; un contacto sin email siempre crea un contacto nuevo salvo repetición de la misma `requestKey`. No existe fusión de contactos en M2. Un contacto `deletedAt`/`anonymizedAt` **no se reutiliza ni se duplica en silencio**: el email coincidente devuelve `BLOCKED_CONTACT_UNAVAILABLE` sin escrituras.
**Precedencia por campo.** `ACCOUNT` > `CAPTURED`. Una captura anónima solo rellena campos vacíos de un contacto no vinculado ni verificado; nunca sobrescribe. Si el contacto está vinculado o tiene una identidad verificada, la captura anónima **solo agrega una interacción**: no cambia campos ni agrega identidades (no se atribuye un teléfono o email nuevo al titular de una cuenta verificada). Los campos en conflicto se registran por nombre (`ignoredFields`).
**Idempotencia y concurrencia.** Una transacción por captura; `SELECT … FOR UPDATE` sobre el contacto; `P2002` de `requestKey` ⇒ replay del resultado original (misma `payloadHash`) o `IDEMPOTENCY_CONFLICT` (distinta); `P2002` de `emailUniqueKey` ⇒ reintento acotado (máx. 2). Interacciones solo se crean, nunca se actualizan ni borran (prueba estática).
**Vinculación `User↔Contact`** (servicio interno `syncFromAccount`): exige mismo tenant, `status ACTIVE`, `deletedAt` nulo, **`emailVerified` no nulo y email de la cuenta ≡ identidad del contacto** (evidencia de titularidad); excluye `MARKETING`, usuarios con `MarketingStaffAccount` y `SCANNER`; un usuario ↔ un contacto; conflicto si el contacto ya está vinculado a otro usuario o el email pertenece a otro contacto; sin fusiones; sin backfill. La identidad pasa a verificada (`ACCOUNT_EMAIL`) y los datos de cuenta entran con trust `ACCOUNT` (los nulos de la cuenta no borran datos). **No se invoca desde ningún flujo existente** (el registro lo hará en M3).
**Eliminación.** Todas las FK hijas son Restrict; eliminar un `User` solo deja `linkedUserId`/`actorUserId` en `NULL`. La anonimización futura (D5, política sin aprobar) pondrá a `NULL` los datos de `Contact`, sustituirá `valueNormalized` por un marcador (`anonymizedAt`) y retirará la identidad, y anulará `payloadHash`/`actorUserId`/`sourceEntityId` de las interacciones, sin borrar el historial. El esquema ya la permite; **no se implementa**.
**Consentimiento.** Los contactos no son elegibles para campañas (`campaign-audience.service` solo consulta `User`; prueba de regresión). El libro de consentimientos (M2.1) referenciará `contactId`.

## 5. Edad y fechas
`packages/shared`: fechas de calendario `YYYY-MM-DD` (nunca `Date` local); `calculateAge(birthDate, referenceDate?)` devuelve años cumplidos o `null` si la fecha no es válida (inexistente, futura o anterior a 1900). **Convención del 29 de febrero:** en años no bisiestos el cumpleaños se cumple el **1 de marzo** (conservadora: nadie figura como mayor antes de tiempo). Zona de referencia por defecto `America/Argentina/Buenos_Aires`. La edad no se persiste. La obligatoriedad de la fecha en el registro es de M3.

## 6. Migración `20261202140000_contact_base`
Generada con `prisma migrate diff` sin DB (desde el schema de `HEAD` al nuevo) más las restricciones de §3 añadidas a mano. Contenido: 3 enums, 3 tablas, índices, FK y `CHECK`. 100 % aditiva: no modifica tablas ni datos existentes, sin backfill, sin bloqueos. Reversión: eliminar 3 tablas y 3 enums (nada depende de ellos). **No se aplica.** El SQL no se ha ejecutado contra ninguna base: la verificación real es el checklist de QA de integración (M2).

## 7. Dependencia
`libphonenumber-js` en `packages/shared` (versión estable exacta, instalación offline primero; descarga autorizada solo de esa dependencia). Ver D-MKT-18.

## 8. Pruebas previstas (unitarias, Prisma en memoria; la integración queda NO EJECUTADA)
Normalización de email y teléfono (AR e internacionales, país explícito, sin inferencias silenciosas) · edad (bisiestos, 29-feb, futuras, inexistentes, referencia) · resolución de identidad · teléfonos compartidos sin fusión · contactos sin email · precedencia y capturas contradictorias · idempotencia, replay y conflicto de payload · concurrencia (intercalados) · contactos eliminados/anonimizados · exclusión MARKETING/staff/SCANNER · tenant cruzado (contacto, vínculo, actor) · historial append-only (prueba estática) · SQL de la migración (CHECK, índices, FK, ausencia de DML) · regresión de campañas y de `UserMarketingPreference`.

## 9. Validaciones de partida (2026-12-02, antes de tocar código)
`shared build` PASS · `prisma validate` PASS · `test:marketing-preferences` PASS · `test:admin-campaign-domain` PASS · `test:marketing-access` PASS. Checklist de QA de staging leído (`M1_QA_STAGING_CHECKLIST.md`; sección B bloqueante sigue pendiente). Diagnósticos del editor sobre `marketingStaffAccount`: cliente Prisma obsoleto, conocido.
