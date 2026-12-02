# M2.1-S1 — Plan definitivo: libro centralizado de consentimientos comerciales

Fecha: 2026-12-02 · Rama `staging` (local; sin push, sin deploy, **migraciones sin aplicar**). Aprobado por el usuario (arquitectura, D-A…D-D, schema y ejecución autónoma S2–S5). Decisiones: `DECISIONS.md` D-MKT-19…24. Contexto: [`../context/M2_1_HANDOFF.md`](../context/M2_1_HANDOFF.md), [`M2_CIERRE.md`](./M2_CIERRE.md).

## 1. Validaciones de partida (2026-12-02, antes de tocar código)
`shared build` PASS · `prisma validate` PASS · `prisma generate` PASS · `test:contact-schema` · `contact-normalization` · `contacts-capture` · `contacts-link` · `marketing-preferences` · `admin-campaign-domain` · `admin-campaign-delivery`: PASS. Integración PostgreSQL/HTTP: **NO EJECUTADA**.

## 2. Inventario (hallazgos)
- Única fuente actual: `UserMarketingPreference` (1 fila por `userId`, sobrescrita; sin historial ni evidencia). Consumidores: `PATCH /me` y baja por token (`marketing-preferences.service.ts`), audiencia (`campaign-audience.service.ts`) y worker (`campaign-email-queue.service.ts`). **Ninguno se modifica en M2.1.**
- La baja por token existe solo para cuentas. Un contacto sin cuenta no tiene baja.
- La edad no se evalúa en campañas; `User` no tiene fecha de nacimiento (sí `Contact.birthDate`).
- `UserLegalAcceptance` guarda IP y user agent: **no es el patrón** a seguir (D-MKT-21).

## 3. Arquitectura
**Una sola fuente efectiva: el libro `CommercialConsentEvent` (append-only).** El estado efectivo se deriva de sus eventos; no existe tabla de estado mutable. `ConsentService` es el único escritor. `CommercialEligibilityService` (solo lectura) decide la elegibilidad por canal.

### 3.1 Modelo (migración `20261202150000_commercial_consent_ledger`, aditiva, sin aplicar)
- Enums: `ConsentChannel {EMAIL, WHATSAPP}` · `ConsentAction {REQUESTED, GRANTED, REVOKED, SUPPRESSED, SUPPRESSION_LIFTED, REQUEST_INVALIDATED}` · `ConsentActorType {SUBJECT, ADMIN, SYSTEM}`.
- **`ConsentTextVersion`** (inmutable): `tenantId`, `channel`, `purpose`, `version`, `text` exacto, `contentHash` (sha-256 del texto, verificado por `CHECK`), `activeFrom`. Único `(tenantId, channel, purpose, version)`. Triggers: sin `UPDATE` ni `DELETE`.
- **`CommercialConsentEvent`**: `tenantId`, `contactId`, `identityId` + `identityType`, `channel`, `purpose`, `action`, `actorType`, `actorUserId?`, `userId?`, `subjectProof?` (`ACCOUNT_SESSION` | `DOUBLE_OPT_IN`), `reasonCode?` (código estructurado), `sourceChannel`, `sourceEntityType?/Id?`, `textVersionId?`, `requestKey`, `payloadHash`, `streamSeq`, `occurredAt`, `anonymizedAt?`. **Sin IP, hash de IP, user agent, tokens ni payloads libres.**
- Integridad: FK compuesta `(contactId, tenantId) → Contact`; FK compuesta `(identityId, contactId, tenantId, identityType) → ContactIdentity` (identidad del mismo contacto y tenant; se añade solo el índice único `ContactIdentity(id, contactId, tenantId, type)`, sin tocar columnas); FK compuesta a `ConsentTextVersion(id, tenantId, channel, purpose)`; coherencia canal↔tipo de identidad por `CHECK`; tenant de `userId`/`actorUserId` verificado por trigger de inserción (sin FK compuesta, por el borrado físico de usuarios, igual que M2).
- Idempotencia: único `(tenantId, sourceChannel, requestKey)`. Orden determinista: `streamSeq` por `(tenantId, contactId, channel)` asignado bajo bloqueo de la fila `Contact`, con único `(tenantId, contactId, channel, streamSeq)`.
- Append-only con anonimización posible: trigger que prohíbe `DELETE` y todo `UPDATE` salvo **poner `anonymizedAt` y anular `userId`/`actorUserId`** (también lo que dispara `ON DELETE SET NULL`). Los `CHECK` que exigen esas columnas se relajan cuando `anonymizedAt` no es nulo.
- `CHECK` de reglas de actor: `GRANTED` ⇒ actor `SUBJECT` + `subjectProof`; `ACCOUNT_SESSION` ⇒ `userId = actorUserId`; `SUPPRESSION_LIFTED` ⇒ actor `ADMIN` con `actorUserId`; `ADMIN` ⇒ `actorUserId`; `REQUESTED`/`GRANTED` ⇒ `textVersionId`. Trigger: un `GRANTED` no puede insertarse con una supresión vigente en el flujo.

### 3.2 Semántica de estados
- **Solicitud (`REQUESTED`) ≠ consentimiento:** nunca habilita comunicaciones. `GRANTED` solo con prueba del titular: `ACCOUNT_SESSION` (cuenta vinculada con email verificado) o `DOUBLE_OPT_IN` (**contrato preparado, no implementado**: el servicio lo rechaza hasta existir el componente de tokens).
- **Revocación (`REVOKED`)** es voluntaria; puede seguir un nuevo `GRANTED` explícito. **Supresión (`SUPPRESSED`)** es administrativa/operativa (rebote, queja, «no contactar»); por contacto y canal; ningún `GRANTED` la levanta. **`SUPPRESSION_LIFTED`**: solo ADMIN del tenant; **no otorga consentimiento** y todo `GRANTED` anterior a la supresión **no revive** (el consentimiento efectivo exige un `GRANTED` posterior a la última supresión).
- ADMIN, MARKETING y SYSTEM **no pueden otorgar** consentimiento. MARKETING no puede escribir en el libro.
- WhatsApp: no hay verificación de teléfono ni proveedor → el servicio no registra `GRANTED` de WhatsApp (`CHANNEL_UNAVAILABLE`) y la elegibilidad lo excluye.

### 3.3 Elegibilidad (S4, lectura interna)
Motivos de exclusión (se devuelven todos): contacto eliminado/anonimizado, supresión vigente, sin consentimiento / pendiente / revocado / `LEGACY_UNVERIFIED`, identidad primaria no verificada, edad desconocida o < 18 (`MIN_COMMERCIAL_AGE`), cuenta vinculada inactiva/eliminada, rol `MARKETING`/`SCANNER`, cuenta de staff, canal no disponible. La edad se calcula con `calculateAge` y no se persiste. **Defensa de transición:** una baja legada posterior al `GRANTED` (`UserMarketingPreference.emailOptOutAt`) anula el consentimiento; una preferencia legada `emailOptIn = true` jamás lo activa.

## 4. Estrategia de transición (solo documentada; M3/M5 la ejecutan)
1. **M2.1:** libro y evaluador independientes; `PATCH /me`, baja por token, `UserMarketingPreference`, audiencias y worker **intactos**. La audiencia nueva es **cero** (D-MKT-22).
2. **M3:** «Completá tu perfil» pide un consentimiento nuevo y explícito (`ACCOUNT_SESSION`) → primer `GRANTED` real. Sin backfill ni importación de opt-ins heredados.
3. **Bajas heredadas:** antes de que el libro sea la fuente única, toda fila con baja (`emailOptOutAt`, `source = 'UNSUBSCRIBE'`) se traduce a un evento `REVOKED`/`SUPPRESSED` (decisión de M5), y mientras tanto el evaluador la respeta (§3.3).
4. **M5 (campañas):** el escritor de preferencias y la baja por token pasan a escribir en el libro (escritura doble breve con el libro como verdad); el worker y la audiencia leen `CommercialEligibilityService`. **Ninguna campaña nueva sin esa evaluación.** Requiere aprobación expresa de un plan aparte.
5. Garantías: ninguna preferencia heredada activa el nuevo consentimiento; los suprimidos no se reactivan (solo ADMIN levanta, sin consentimiento implícito); el libro es la única fuente efectiva cuando se habilite.

## 5. Contrato de doble opt-in (preparado, no operativo)
Tipos y constantes en `packages/shared/src/consent/` (`DoubleOptInTokenRequirements`): token CSPRNG ≥ 256 bits, **solo su hash** almacenado, expiración, uso único, atado a tenant+contacto+identidad+canal+finalidad+versión del texto, idempotente, respuesta uniforme (anti-enumeración), rate limit y abuso, invalidación de solicitudes previas (`REQUEST_INVALIDATED`). Sin endpoints, sin emails, sin tabla de tokens (se añadirá con su migración propia).

## 6. Retención y anonimización (D-MKT-19; contratos sin ejecución)
Función pura `classifyContactRetention` (12 meses sin cuenta ni consentimiento; revisión a 24 con consentimiento; solicitud de eliminación; obligaciones económicas aparte). **No se conecta a ningún proceso**; sin eliminaciones automáticas. Requiere revisión jurídica antes de datos reales. Pendiente de definir al implementarla: cómo conservar la «información mínima para respetar la baja» tras anonimizar (p. ej. huella del email); no se resuelve en M2.1.

## 7. Slices
S2 modelo y migración · S3 `ConsentService` · S4 elegibilidad, retención y transición · S5 auditoría, QA y cierre. Un commit por slice. **Fuera de alcance:** endpoints, formularios, backfill, envíos, tracking, WhatsApp operativo, aplicar migraciones.
