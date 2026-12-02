# Módulo de contactos (M2) — base centralizada

Estado: **implementado en desarrollo local**; desde M3 `syncFromAccount` se invoca de forma **perezosa** desde peticiones autenticadas de cuentas con email verificado (`ConsumerContactSyncService`, [`consumer-profile.md`](./consumer-profile.md)); sin endpoints propios de contactos y sin backfill. `ContactsCaptureService` sigue sin consumidores. Migración `20261202140000_contact_base` **sin aplicar**. Decisiones: `DECISIONS.md` D-MKT-13…18. Plan: [`../audits/M2_S1_PLAN_CONTACTOS.md`](../audits/M2_S1_PLAN_CONTACTOS.md). Cierre: [`../audits/M2_CIERRE.md`](../audits/M2_CIERRE.md).

## Piezas
| Pieza | Ubicación |
|---|---|
| Modelos `Contact`, `ContactIdentity`, `ContactInteraction` + enums | `apps/api/prisma/schema.prisma` (final) · migración `prisma/migrations/20261202140000_contact_base/` |
| Captura | `apps/api/src/modules/contacts/contacts-capture.service.ts` (`ContactsCaptureService.capture`) |
| Vinculación y sincronización con cuenta | `…/contacts-link.service.ts` (`ContactsLinkService.syncFromAccount`) |
| Utilidades puras y errores | `…/contacts.util.ts` (`normalizePerson`, `evaluateAccountEligibility`, `ContactDomainError`, `ContactRetrySignal`) |
| Módulo Nest (solo providers, sin controllers) | `…/contacts.module.ts` (registrado en `AppModule`) |
| Contratos Zod y tipos | `packages/shared/src/contacts/contact-contract.ts` |
| Edad y fechas de calendario, email | `packages/shared/src/contacts/calendar-date.ts`, `email.ts` (desde el índice de `shared`) |
| Teléfono E.164 | `packages/shared/src/contacts/phone.ts`, **subruta** `@yo-te-invito/shared/phone` (no está en el índice: no entra en el bundle web salvo que una página la importe) |

## Modelo en una frase
`Contact` es la persona del tenant (con o sin cuenta; nombre, ciudad y fecha de nacimiento nullables, cada uno con su procedencia `CAPTURED`/`ACCOUNT`). El email y el teléfono viven **solo** en `ContactIdentity` (verificada o no). `ContactInteraction` es el historial append-only y **solo estructurado** (qué canal, qué resultado, nombres de campos aplicados/ignorados; nunca valores, mensajes, IP ni tokens). **No hay ningún campo de consentimiento** y los contactos **no** son elegibles para campañas (D-MKT-15).

## Reglas
- **Identidad:** el email normalizado (`trim` + minúsculas, sin plegado de proveedor) deduplica por tenant mediante `emailUniqueKey`. El teléfono (E.164 con `libphonenumber-js`, país explícito, nunca inferido) **nunca** fusiona; puede compartirse; un contacto sin email siempre es un contacto nuevo salvo repetición de la misma `requestKey`. No existen fusiones de contactos.
- **Precedencia:** `ACCOUNT` > `CAPTURED`. Una captura anónima solo rellena campos vacíos de un contacto no vinculado ni verificado. Si el contacto está vinculado o tiene una identidad verificada solo recibe una interacción (`CONTACT_MATCHED_RESTRICTED`): no cambia datos ni agrega identidades. Máximo 5 teléfonos activos por contacto.
- **Contacto eliminado/anonimizado:** `BLOCKED_CONTACT_UNAVAILABLE`, sin escrituras (ni reutilización ni duplicado silencioso).
- **Idempotencia:** `(tenantId, canal, requestKey)` + resumen del payload: mismo payload = replay (`replayed: true`), distinto = `IDEMPOTENCY_CONFLICT`. Una transacción por captura, bloqueo `FOR UPDATE` del contacto y reintento acotado (3) ante `P2002` o estado obsoleto.
- **Vinculación `User↔Contact`:** exige mismo tenant, cuenta `ACTIVE`, `emailVerified` y que el email de la cuenta sea la identidad del contacto. Excluye `MARKETING`, `SCANNER`, cualquier `MarketingStaffAccount`/`ScannerAccount`. Un usuario ↔ un contacto; conflicto (sin cambios) si el contacto ya es de otro usuario o el email pertenece a otro contacto. Los vacíos de la cuenta no borran datos. Si el email verificado de la cuenta cambia, la identidad anterior se **retira** (no se borra) y la nueva pasa a ser la primaria verificada.
- **Eliminación:** FK hijas `Restrict`; borrar un `User` solo deja `linkedUserId`/`actorUserId` en `NULL` (los `CHECK` toleran ese caso). Anonimización futura: el esquema ya la admite (`anonymizedAt`, valores sustituibles, `payloadHash`/`actorUserId` anulables); **no está implementada** y requiere la política D5.

## Requisitos para los futuros consumidores (M3, Actividades, Rentals)
1. **`tenantId` siempre del servidor**, nunca del cuerpo de la petición. `actorUserId` solo de la sesión.
2. **No exponer el resultado a anónimos tal cual:** `outcome` (`CREATED` vs `MATCHED`), `possibleDuplicateContactIds` y los errores permiten saber si un email ya existe (oráculo de enumeración). Un endpoint público debe responder de forma uniforme.
3. **`requestKey` generada o atada en el servidor** a la sesión/formulario: una clave elegida por un atacante puede ocupar la de otro usuario (DoS de esa petición).
4. **Rate limit y anti-abuso (captcha) a cargo del llamador:** el servicio no los aplica y la API solo tiene un limitador en memoria por instancia. Cada captura sin email crea un contacto.
5. **País del teléfono explícito** (`defaultPhoneCountry`); un número nacional sin país se rechaza.
6. Validar el formulario con los mismos contratos Zod (`contactCaptureInputSchema`) antes de llamar; los valores inválidos se **rechazan**, no se descartan en silencio.
7. El registro (M3) invocará `syncFromAccount` solo para cuentas nuevas; **no hay backfill** de cuentas existentes en M2.

## M3 — vinculación perezosa y sincronización
`syncFromAccount` relee `User` **después** de bloquear el contacto y reintenta si cambió (una sincronización con datos viejos no pisa una más nueva). La clave de idempotencia de M3 incluye cuenta + huella de datos + `updatedAt`, de modo que A → B → A se procesa por completo y una repetición exacta es un replay. Limitación: el contacto conserva teléfonos anteriores como identidades históricas (máx. 5).

## Pruebas
`test:contact-schema` (estática), `test:contact-normalization`, `test:contacts-capture`, `test:contacts-link` (Prisma en memoria con lecturas confirmadas, bloqueos, unicidad y `CHECK` reimplementados; 25 intercalados de concurrencia por escenario; mutaciones de control). **Ninguna ejecuta SQL real.** Integración: [`../audits/M2_QA_STAGING_CHECKLIST.md`](../audits/M2_QA_STAGING_CHECKLIST.md).
