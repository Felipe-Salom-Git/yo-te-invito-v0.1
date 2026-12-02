# M2.1 Consentimientos — Checklist de QA de integración (VPS staging)

Estado: **PENDIENTE — NO EJECUTADO**. Lo ejecuta el operador sobre una base **desechable de staging** (nunca producción), no el agente. Ninguna prueba de M2.1 se ejecutó contra PostgreSQL: la migración `20261202150000_commercial_consent_ledger` **no está aplicada** a ninguna base y los `CHECK`, triggers y FK compuestas solo se verificaron de forma estática y re-implementados en un doble en memoria (que **no es PostgreSQL**). Requiere antes las migraciones de M1/M2 (`…120000`, `…130000`, `…140000`) y el QA de [`M2_QA_STAGING_CHECKLIST.md`](./M2_QA_STAGING_CHECKLIST.md). Nunca `migrate dev`, `db push` ni `reset`.

## A. Bloqueantes de la migración
- [ ] **A1 — Aplicación.** Con snapshot previo: `npx prisma migrate deploy`. Debe aplicar `20261202150000_commercial_consent_ledger` sin error. Anotar la versión de PostgreSQL: el `CHECK` del hash usa `sha256(bytea)` (integrado desde PostgreSQL 11); en una versión anterior fallaría.
- [ ] **A2 — Estructura.** Existen `ConsentTextVersion`, `CommercialConsentEvent`, los 3 enums, el índice único `ContactIdentity_id_contactId_tenantId_type_key`, las 6 FK y los índices; las funciones `consent_text_version_immutable`, `commercial_consent_event_guard`, `commercial_consent_event_before_insert` y sus 3 triggers.
- [ ] **A3 — `CHECK` (inserciones directas en SQL que deben FALLAR).** Texto vacío / > 4000 / hash incorrecto; evento con `purpose`/`sourceChannel` mal formados, `requestKey` < 8, `payloadHash` no hex-64, `streamSeq` < 1; canal EMAIL con identidad PHONE (y viceversa); `GRANTED` con `actorType` ADMIN/SYSTEM; `GRANTED` sin `subjectProof`; `subjectProof` en un evento que no es `GRANTED`; `ACCOUNT_SESSION` con `userId` ≠ `actorUserId`; `REQUESTED`/`GRANTED` sin `textVersionId` y otras acciones con él; `SUPPRESSED`/`SUPPRESSION_LIFTED` sin `reasonCode`; `SUPPRESSION_LIFTED` por SUBJECT/SYSTEM; `REVOKED` por SYSTEM; SYSTEM con `actorUserId`; `anonymizedAt` con `userId`/`actorUserId` no nulos.
- [ ] **A4 — FK compuestas.** Evento con `tenantId` distinto del de su contacto; con una identidad de **otro contacto** o de otro tenant; con un `identityType` distinto del real; con una versión de texto de otro tenant/canal/finalidad → todos fallan. Borrar un `Contact` o `ContactIdentity` con eventos → falla (Restrict). Una FK compuesta con `textVersionId` NULL **no** se valida (MATCH SIMPLE): comprobar que `REVOKED`/`SUPPRESSED` sin texto insertan bien.
- [ ] **A5 — Triggers de inserción.** `userId`/`actorUserId` de otro tenant → falla; `actorType = ADMIN` con un usuario que no es ADMIN del tenant (p. ej. MARKETING) → falla; `ACCOUNT_SESSION` con un usuario MARKETING/SCANNER o ausente → falla; `streamSeq` ≤ al último del flujo → falla; `GRANTED` con una supresión en vigor → falla, y con `SUPPRESSION_LIFTED` posterior → inserta.
- [ ] **A6 — Append-only.** `UPDATE` de cualquier columna salvo `anonymizedAt`/`userId`/`actorUserId` → falla; `DELETE` → falla; poner `anonymizedAt` y anular `userId`/`actorUserId` → **funciona**; deshacer la anonimización o re-apuntar a otro usuario → falla. `ConsentTextVersion`: `UPDATE` y `DELETE` → fallan.
- [ ] **A7 — Borrado de usuario (compatibilidad con `admin-deep-delete`).** Con un `User` referenciado en `userId`/`actorUserId` de eventos (incluido un `GRANTED` con `ACCOUNT_SESSION`): borrar el `User` **debe poder hacerse**; los eventos quedan con las referencias en NULL y siguen pasando los `CHECK` y el trigger de guarda. Verificar que `Contact.linkedUserId` también queda NULL y que la elegibilidad lo trata como cuenta ausente.
- [ ] **A8 — Aditiva.** Ninguna fila ni tabla preexistente cambió (conteos antes/después); la única modificación a una tabla de M2 es el índice único de `ContactIdentity`; `UserMarketingPreference` y campañas intactas.

## B. Servicios contra PostgreSQL real (script de operador o prueba de integración)
- [ ] **B1 — Texto versionado.** `register` crea v1, v2, …; las altas concurrentes obtienen versiones distintas; solo ADMIN del tenant.
- [ ] **B2 — Solicitud / otorgamiento / revocación / supresión / levantamiento** con los resultados de `consent.md` y los códigos de error esperados; el estado efectivo coincide con el del doble en memoria.
- [ ] **B3 — Concurrencia real.** 20 `grantConsent` paralelos de la misma cuenta → como máximo 1 evento `GRANTED` por versión de texto, `streamSeq` consecutivo sin duplicados; `grantConsent` vs `suppress` paralelos → nunca un `GRANTED` posterior a una supresión sin levantar; misma `requestKey` en paralelo → 1 evento.
- [ ] **B4 — Atomicidad.** Forzar un fallo en el segundo evento de una re-solicitud (invalidación + solicitud) → no queda ninguno.
- [ ] **B5 — Elegibilidad.** Contactos de cada caso del test `test:consent-eligibility` (edad exacta de 18, 29-feb, menor, sin fecha, cuenta suspendida/eliminada, MARKETING, SCANNER, staff, contacto eliminado, otro tenant, baja heredada posterior al otorgamiento) devuelven los mismos motivos. `birthDate` leída desde un servidor con zona horaria ≠ UTC/Buenos Aires: sin desplazamientos de día.
- [ ] **B6 — No se activó nada.** Una campaña de prueba (sin envío real) sigue construyendo su audiencia solo desde `UserMarketingPreference`; `PATCH /me` y la baja por token (`/baja-promos`) funcionan como antes; la audiencia nueva (libro) es 0.

## C. Consultas de integridad (solo lectura; deben devolver 0 filas)
```sql
-- C1 usuario de otro tenant
SELECT e."id" FROM "CommercialConsentEvent" e JOIN "User" u ON u."id" IN (e."userId", e."actorUserId") WHERE u."tenantId" <> e."tenantId";
-- C2 otorgamiento sin prueba o con actor distinto del titular
SELECT "id" FROM "CommercialConsentEvent" WHERE "action" = 'GRANTED' AND ("subjectProof" IS NULL OR "actorType" <> 'SUBJECT');
-- C3 ADMIN que no es ADMIN del tenant
SELECT e."id" FROM "CommercialConsentEvent" e LEFT JOIN "User" u ON u."id" = e."actorUserId" WHERE e."actorType" = 'ADMIN' AND e."anonymizedAt" IS NULL AND (u."id" IS NULL OR u."role" <> 'ADMIN' OR u."tenantId" <> e."tenantId");
-- C4 huecos o duplicados en el flujo
SELECT "tenantId", "contactId", "channel" FROM "CommercialConsentEvent" GROUP BY 1,2,3 HAVING MAX("streamSeq") <> COUNT(*) OR COUNT(DISTINCT "streamSeq") <> COUNT(*);
-- C5 GRANTED posterior a una supresión sin levantar
SELECT g."id" FROM "CommercialConsentEvent" g WHERE g."action" = 'GRANTED' AND EXISTS (SELECT 1 FROM "CommercialConsentEvent" s WHERE s."tenantId" = g."tenantId" AND s."contactId" = g."contactId" AND s."channel" = g."channel" AND s."action" = 'SUPPRESSED' AND s."streamSeq" < g."streamSeq" AND NOT EXISTS (SELECT 1 FROM "CommercialConsentEvent" l WHERE l."tenantId" = s."tenantId" AND l."contactId" = s."contactId" AND l."channel" = s."channel" AND l."action" = 'SUPPRESSION_LIFTED' AND l."streamSeq" > s."streamSeq"));
-- C6 hash del texto distinto del texto
SELECT "id" FROM "ConsentTextVersion" WHERE "contentHash" <> encode(sha256(convert_to("text", 'UTF8')), 'hex');
-- C7 eventos de WhatsApp con GRANTED (no debe haber: sin proveedor ni verificación de teléfono)
SELECT "id" FROM "CommercialConsentEvent" WHERE "channel" = 'WHATSAPP' AND "action" IN ('REQUESTED', 'GRANTED');
```

## D. Pendientes heredados (sin cambios)
Checklists [`M1_QA_STAGING_CHECKLIST.md`](./M1_QA_STAGING_CHECKLIST.md) §B y [`M2_QA_STAGING_CHECKLIST.md`](./M2_QA_STAGING_CHECKLIST.md); `web:lint` falla de forma preexistente por `vitest`.
