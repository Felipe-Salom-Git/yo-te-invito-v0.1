# M2 Contactos — Checklist de QA de integración (VPS staging)

Estado: **PENDIENTE — NO EJECUTADO**. Lo ejecuta el operador sobre una base **desechable de staging** (nunca producción), no el agente. Ninguna prueba de M2 se ejecutó contra PostgreSQL: la migración `20261202140000_contact_base` **no se ha aplicado a ninguna base** y su SQL (incluidos los `CHECK`) solo se revisó estáticamente. Registrar cada ítem como PASS / FAIL / NO EJECUTADO con fecha, SHA y operador. Convenciones y sección bloqueante de M1: [`M1_QA_STAGING_CHECKLIST.md`](./M1_QA_STAGING_CHECKLIST.md) (siguen vigentes).

## A. Bloqueantes de la migración
- [ ] **A1 — Aplicación.** Con snapshot previo: `npx prisma migrate deploy` (nunca `migrate dev`, `db push` ni `reset`). Debe aplicar `20261202140000_contact_base` (tras las migraciones de Marketing). `migrate status` → al día. **Cualquier error de SQL (sintaxis de `CHECK`, tipos) es FAIL bloqueante**: no se ha ejecutado nunca.
- [ ] **A2 — Estructura.** Existen las tablas `Contact`, `ContactIdentity`, `ContactInteraction`, los 3 enums y los índices únicos `Contact_linkedUserId_key`, `Contact_id_tenantId_key`, `ContactIdentity_tenantId_emailUniqueKey_key`, `ContactIdentity_contactId_primaryKey_key`, `ContactIdentity_contactId_type_valueNormalized_key`, `ContactInteraction_tenantId_sourceChannel_requestKey_key`. **No** existe un único sobre `(tenantId, type, valueNormalized)` (teléfonos compartibles).
- [ ] **A3 — `CHECK` (inserciones directas en SQL que deben FALLAR).** Email activo sin `emailUniqueKey`; `emailUniqueKey` ≠ `valueNormalized`; `emailUniqueKey` en un teléfono o en un email retirado; dos identidades primarias activas del mismo tipo en un contacto; primaria retirada; `verifiedAt` sin `verifiedVia`; `verifiedVia` en un teléfono; teléfono sin `+` o con menos de 7 dígitos; email con mayúsculas o espacios; `birthDate` < 1900-01-01; `fullName` vacío o de 201 caracteres; `*Trust` nulo con dato no nulo; `linkedUserId` sin `linkedAt`/`linkMethod`; contacto con `anonymizedAt` y datos; `requestKey` de 7 caracteres; `kind` en minúsculas. Y deben **pasar**: el mismo teléfono en dos contactos del mismo tenant; el mismo email en dos tenants.
- [ ] **A4 — FK compuestas.** Insertar una identidad/interacción con `tenantId` distinto del de su `Contact` → falla. Borrar un `Contact` con hijos → falla (Restrict). Borrar un `Tenant` con contactos → falla.
- [ ] **A5 — Borrado de usuario (compatibilidad con `admin-deep-delete`).** Con un `User` vinculado y una interacción con `actorUserId`: borrar el `User` **debe poder hacerse** y deja `Contact.linkedUserId` y `ContactInteraction.actorUserId` en `NULL` sin violar ningún `CHECK` (`linkedAt`/`linkMethod` permanecen: significa «estuvo vinculado»).
- [ ] **A6 — Aditiva.** Ninguna fila ni tabla preexistente cambió (comparar conteos antes/después); `User`/`Tenant` sin columnas nuevas.

## B. Servicios contra PostgreSQL real (script de operador o prueba de integración)
- [ ] **B1 — Captura básica y dedupe.** Misma persona por email en distinto formato → un único contacto; mismo email en otro tenant → otro contacto.
- [ ] **B2 — Concurrencia real.** 20 capturas paralelas del mismo email y claves distintas → 1 contacto, 1 identidad de email, 20 interacciones, 1 creador; mismas con la misma `requestKey` → 1 escritura y réplicas; misma clave con payloads distintos → 1 ganador y el resto `IDEMPOTENCY_CONFLICT`. Verificar que `P2002` real se reintenta y que `FOR UPDATE` serializa el merge.
- [ ] **B3 — Teléfonos compartidos y sin email.** Dos contactos con el mismo número no se fusionan; capturas sin email con el mismo teléfono crean contactos distintos.
- [ ] **B4 — Atomicidad.** Forzar un fallo en el insert de la interacción (trigger temporal de prueba) → no queda contacto ni identidad huérfanos.
- [ ] **B5 — Vinculación.** Cuenta con email verificado → contacto vinculado, identidad verificada, datos con trust `ACCOUNT`; sin verificar, `MARKETING`, `SCANNER`, con `MarketingStaffAccount` o de otro tenant → sin escrituras. Conflictos (contacto de otro usuario / email de otro contacto) → sin cambios.
- [ ] **B6 — Protección de datos verificados.** Captura anónima sobre un contacto vinculado → solo se añade una interacción; ni datos ni identidades cambian.
- [ ] **B7 — Cambio de email verificado.** La identidad anterior queda retirada (`emailUniqueKey` NULL) y otra captura de ese email crea un contacto nuevo (comportamiento esperado, documentar).
- [ ] **B8 — `@db.Date`.** `birthDate` guardada y leída desde un servidor con zona horaria distinta de UTC y de Buenos Aires: sin desplazamientos de día.

## C. Consultas de integridad (solo lectura; deben devolver 0 filas)
```sql
-- C1 vínculo entre tenants distintos
SELECT c."id" FROM "Contact" c JOIN "User" u ON u."id" = c."linkedUserId" WHERE u."tenantId" <> c."tenantId";
-- C2 actor de otro tenant
SELECT i."id" FROM "ContactInteraction" i JOIN "User" u ON u."id" = i."actorUserId" WHERE u."tenantId" <> i."tenantId";
-- C3 contacto vinculado sin email verificado activo
SELECT c."id" FROM "Contact" c WHERE c."linkedUserId" IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM "ContactIdentity" i WHERE i."contactId" = c."id" AND i."type" = 'EMAIL' AND i."verifiedAt" IS NOT NULL AND i."retiredAt" IS NULL);
-- C4 contactos vinculados a cuentas excluidas
SELECT c."id" FROM "Contact" c JOIN "User" u ON u."id" = c."linkedUserId"
WHERE u."role" IN ('MARKETING','SCANNER') OR EXISTS (SELECT 1 FROM "MarketingStaffAccount" m WHERE m."userId" = u."id");
-- C5 emails activos duplicados por tenant (no deberían existir por el índice)
SELECT "tenantId", "valueNormalized", count(*) FROM "ContactIdentity" WHERE "type" = 'EMAIL' AND "retiredAt" IS NULL GROUP BY 1, 2 HAVING count(*) > 1;
```
- [ ] C1–C5 devuelven 0 filas tras ejecutar todo lo anterior.

## D. No regresión
- [ ] Las campañas (`/admin/campaigns`, audiencias, worker) se comportan igual y ningún contacto aparece como destinatario; `UserMarketingPreference` sin cambios.
- [ ] Login, refresh y registro sin cambios (M2 no toca `auth/` ni el registro).
- [ ] El bundle web no incluye `libphonenumber-js` (la subruta `@yo-te-invito/shared/phone` solo se importa desde la API).
