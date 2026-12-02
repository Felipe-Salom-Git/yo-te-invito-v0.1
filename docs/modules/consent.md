# Módulo `consent` — libro centralizado de consentimientos comerciales (M2.1)

Estado: **implementado; integrado en M3 con sus primeros consumidores** (D-MKT-21…24 y D-MKT-26…31; ver [`consumer-profile.md`](./consumer-profile.md)). Migraciones `20261202150000_commercial_consent_ledger` y `20261202160000_m3_consumer_onboarding` **sin aplicar**. La elegibilidad, el worker y las audiencias **siguen sin usar el libro** (M5). Plan: [`../audits/M2_1_S1_PLAN_CONSENTIMIENTOS.md`](../audits/M2_1_S1_PLAN_CONSENTIMIENTOS.md) · cierre: [`../audits/M2_1_CIERRE.md`](../audits/M2_1_CIERRE.md) · contactos: [`contacts.md`](./contacts.md).

## 1. Piezas
| Pieza | Ubicación | Función |
|---|---|---|
| Modelos | `apps/api/prisma/schema.prisma` | `CommercialConsentEvent` (libro append-only), `ConsentTextVersion` (texto inmutable), enums `ConsentChannel`, `ConsentAction`, `ConsentActorType` |
| Contratos | `packages/shared/src/consent/` | Zod de entrada, `deriveEffectiveConsent`, `evaluateCommercialEligibility`, `classifyContactRetention`, `DOUBLE_OPT_IN_TOKEN_REQUIREMENTS`, `MIN_COMMERCIAL_AGE = 18` |
| `ConsentService` | `apps/api/src/modules/consent/` | **Único escritor** del libro: `requestConsent`, `grantConsent`, `revokeConsent`, `suppress`, `liftSuppression`, `getEffectiveState` |
| `ConsentTextService` | ídem | Registra versiones nuevas e inmutables del texto (solo ADMIN) |
| `CommercialEligibilityService` | ídem | **Solo lectura**: `evaluate` / `evaluateMany` por canal; devuelve todos los motivos de exclusión |
| `ContactRetentionService` | ídem | **Solo lectura**: recomienda (`executes: false`) según la política D-MKT-19 |
| `ConsentOptOutService` | ídem | **M3:** baja → libro + `emailOptIn=false` + intenciones en una transacción; la baja se cumple aunque el libro no pueda registrarla |
| `ConsentTextAdminController` | ídem | **M3:** ADMIN lista / consulta la versión vigente / publica textos (`/admin/consent/text-versions`) |
| `ConsentModule` | ídem | **M3:** registrado en `AppModule`; lo usan `consumer-profile` y `marketing-preferences` |

## 2. Reglas del libro
- **Fuente única efectiva.** El estado se *deriva* de los eventos; no hay tabla de estado mutable. `UserMarketingPreference` sigue existiendo pero **no** es fuente del sistema nuevo.
- **Evidencia mínima:** fecha, contacto, identidad, canal, finalidad, origen, acción, actor, versión del texto (+ `subjectProof`, `reasonCode` estructurado). **Sin IP, hash de IP, user agent, tokens, credenciales ni payloads libres.** El texto exacto vive en `ConsentTextVersion` (con su sha-256 verificado por la base).
- **Estados:** no otorgado · otorgado · revocado · solicitud pendiente (nunca habilita) · supresión (por contacto y canal) · contacto no disponible. Elegibilidad por edad, identidad y cuenta se evalúan aparte.
- **Quién puede qué:** solo el **titular** otorga (`ACCOUNT_SESSION`: cuenta activa vinculada al contacto, identidad verificada, rol no MARKETING/SCANNER, sin cuenta de staff). ADMIN, MARKETING y SYSTEM **no** otorgan. La revocación la hace el titular (o la registra un ADMIN a pedido); la supresión la hacen ADMIN/SYSTEM (el titular solo por `DATA_ERASURE_REQUEST`); **solo ADMIN levanta una supresión**. MARKETING no escribe nada en el libro (ni existe como tipo de actor).
- **Precedencia:** supresión vigente > último `GRANTED`/`REVOKED` de la identidad. Un `GRANTED` es efectivo solo si es **posterior a la última supresión**: levantarla **no** revive un consentimiento anterior ni otorga uno nuevo. Un `GRANTED` nunca levanta una supresión (el servicio y un trigger lo rechazan).
- **Revocación ≠ supresión:** la baja voluntaria puede ir seguida de un nuevo consentimiento explícito; la supresión administrativa/operativa no.
- **Consentimiento por identidad:** el dado a un email no pasa al email nuevo tras un cambio de cuenta.
- **Idempotencia y orden:** `(tenantId, sourceChannel, requestKey)` único con huella de la petición (repetición exacta = replay; otra petición = conflicto); `streamSeq` por `(tenant, contacto, canal)` asignado bajo el bloqueo de la fila `Contact`.
- **Append-only con anonimización posible:** el trigger solo admite poner `anonymizedAt` y anular `userId`/`actorUserId` (lo mismo que hace `ON DELETE SET NULL`); no hay `DELETE`. Los textos aceptados no se modifican nunca.
- **Texto vigente:** solo se puede solicitar/aceptar la **última** versión del texto (`TEXT_VERSION_SUPERSEDED` si existe una más nueva).
- **WhatsApp:** sin proveedor ni verificación de teléfono, no se puede solicitar ni otorgar y la elegibilidad lo excluye (D-MKT-3).

## 2.1 Cambios de M3 en `ConsentService` (D-MKT-28, D-MKT-30)
`ConsentCallOptions`: `afterWrite(tx, outcome)` se ejecuta **dentro de la misma transacción**, bajo el bloqueo del contacto y se reintenta con ella (un `throw` revierte todo); `tolerateNothingToRevoke` convierte `NOTHING_TO_REVOKE` en no-op. No es un bypass: autorización, pruebas y reglas se evalúan igual. Las acciones **ADMIN** (`suppress`, `liftSuppression`, `revokeConsent` con `actorType=ADMIN`) escriben su `AuditLog` (`CONSENT_SUPPRESSED`, `CONSENT_SUPPRESSION_LIFTED`, `CONSENT_REVOCATION_RECORDED`) en la misma transacción; solo referencias, sin datos personales. `ConsentTextService.register` audita `CONSENT_TEXT_PUBLISHED` (con el hash, no el texto) y `list` permite a ADMIN consultar versiones.

## 3. Elegibilidad (`CommercialEligibilityService`)
Motivos: `CONTACT_NOT_FOUND`, `CONTACT_UNAVAILABLE`, `CHANNEL_UNAVAILABLE`, `IDENTITY_MISSING`, `IDENTITY_NOT_VERIFIED`, `SUPPRESSED`, `CONSENT_VOIDED_BY_SUPPRESSION`, `NO_CONSENT`, `CONSENT_PENDING`, `CONSENT_REVOKED`, `LEGACY_UNVERIFIED`, `LEGACY_OPT_OUT_AFTER_GRANT`, `AGE_UNKNOWN`, `UNDER_MIN_AGE`, `ACCOUNT_INACTIVE`, `ROLE_EXCLUDED`, `STAFF_ACCOUNT`. Elegible **solo** si no hay ninguno. Edad: `calculateAge` sobre `Contact.birthDate` (≥ 18; sin fecha válida → no elegible); **nunca se persiste**; cumplir 18 no genera consentimiento. Identidad verificada: `verifiedAt` o un `GRANTED` con `DOUBLE_OPT_IN`. Aislado por tenant. **Ninguna audiencia, worker ni endpoint lo consume.**

## 4. Contrato del doble opt-in (preparado, no operativo)
`DOUBLE_OPT_IN_TOKEN_REQUIREMENTS` (shared): token CSPRNG ≥ 256 bits, **solo hash** almacenado, expiración obligatoria, uso único, atado a tenant+contacto+identidad+canal+finalidad+versión del texto, confirmación idempotente, respuestas uniformes (anti-enumeración), rate limit/abuso, invalidación de solicitudes previas (`REQUEST_INVALIDATED`, ya implementada al re-solicitar). La solicitud queda `REQUESTED` (pendiente). `grantConsent` con `DOUBLE_OPT_IN` devuelve `PROOF_NOT_SUPPORTED`. **Falta** (etapa futura, migración propia): tabla de tokens (solo hashes), endpoints públicos con rate limit/captcha, envío del email de confirmación y el componente que entregue una `DoubleOptInConfirmation` al libro.

## 5. Plan de transición (M3 ejecutada en local; M5 pendiente)
> **M3 (hecho):** registro e intenciones, confirmación/reconfirmación explícitas, bajas en un solo sentido (libro y token/preferencias → libro + flag heredado + intenciones), textos administrados por ADMIN y auditoría transaccional. Siguen pendientes los puntos 3–5 (M5). El detalle original se conserva abajo.
1. **Hoy (M2.1):** `PATCH /me`, baja por token, `UserMarketingPreference`, audiencia y worker sin cambios. Audiencia nueva = 0.
2. **M3 — reconfirmación:** «Completá tu perfil» y el registro piden el consentimiento con texto versionado (`ConsentTextService.register` por ADMIN) y lo graban con `grantConsent` (`ACCOUNT_SESSION`). Los opt-ins heredados sin reconfirmar permanecen `LEGACY_UNVERIFIED` (D-MKT-22). Sin backfill ni importación. El registro público exige 18+ (D-MKT-20) y llama a `syncFromAccount` para tener `Contact`.
3. **Conservación de bajas (antes de que el libro sea la fuente única, M5):** inventario de filas heredadas con baja (`emailOptOutAt`, `source = 'UNSUBSCRIBE'`) y traducción **autorizada** a eventos `REVOKED` (o `SUPPRESSED` si fue operativa) por un procedimiento ADMIN auditado; mientras tanto el evaluador respeta una baja heredada posterior al `GRANTED`. Las bajas por token deben seguir funcionando durante toda la transición (el token vive en `UserMarketingPreference`).
4. **M5 — integración:** el escritor de preferencias y la baja por token pasan a escribir en el libro (escritura doble breve, libro como verdad); la audiencia y el worker consultan `CommercialEligibilityService`. **Ninguna campaña nueva sin esa evaluación.** Plan aparte con aprobación expresa. No se elimina `UserMarketingPreference` sin plan aprobado.
5. **Garantías a verificar al integrar:** nada heredado activa consentimiento; los suprimidos no se reactivan salvo levantamiento ADMIN + nuevo consentimiento; los contactos sin cuenta necesitan su propia baja (token ligado al contacto: etapa de campañas Email, junto con `List-Unsubscribe`/bounces).

## 6. Retención y anonimización (D-MKT-19; solo contrato)
`classifyContactRetention` (shared) y `ContactRetentionService.assess` **recomiendan**, nunca ejecutan: cuenta activa → conservar; sin cuenta ni consentimiento → revisión a los 12 meses de la última actividad; con consentimiento → revisión a los 24 meses de inactividad; solicitud de eliminación (`SUPPRESSED` con `DATA_ERASURE_REQUEST`) → procesar con supresión o anonimización, conservando solo la información mínima de la baja y respetando los registros económicos. 12/24 meses son decisiones de producto. **Pendiente** antes de implementarla: revisión jurídica, procedimiento ADMIN auditado, cómo conservar la «información mínima para respetar la baja» tras anonimizar (p. ej. huella del email), comprobación de registros económicos (hoy `hasEconomicRecords` es siempre `false` en el servicio) y cómo se reflejará `anonymizedAt` en el libro (el trigger ya lo permite).

## 7. Requisitos para cualquier endpoint que use estos servicios
Los de [`contacts.md`](./contacts.md) §Requisitos (tenant desde el servidor, respuesta uniforme anti-enumeración, `requestKey` atada al servidor, rate limit/captcha) y además: `actorUserId` debe salir del JWT validado (nunca del body) y la identidad de la cuenta debe haberse autenticado en esa petición; MARKETING queda excluido por `NotStaffAccountGuard`/`MarketingGuard`; ningún endpoint debe permitir elegir `actorType`, `proof` ni `purpose` desde el cliente sin validación.
