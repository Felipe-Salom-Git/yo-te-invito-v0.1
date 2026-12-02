# Módulo `consumer-profile` — registro de consumidores, Completá tu perfil y consentimiento del titular (M3)

Estado: **implementado en desarrollo local, QA de integración pendiente** (D-MKT-25…31). Migración `20261202160000_m3_consumer_onboarding` **sin aplicar**. Plan: [`../audits/M3_S1_PLAN.md`](../audits/M3_S1_PLAN.md) · cierre: [`../audits/M3_CIERRE.md`](../audits/M3_CIERRE.md) · QA: [`../audits/M3_QA_STAGING_CHECKLIST.md`](../audits/M3_QA_STAGING_CHECKLIST.md) · relacionados: [`contacts.md`](./contacts.md), [`consent.md`](./consent.md).

## 1. Qué hace
| Pieza | Ubicación | Función |
|---|---|---|
| Contrato de datos personales | `packages/shared/src/contacts/consumer-profile.ts` (subruta `@yo-te-invito/shared/consumer-profile`) | `validateConsumerProfile`: nombre, apellido, teléfono E.164 (`libphonenumber-js`, país AR explícito), ciudad, fecha de nacimiento; **edad ≥ 18 solo si se pide** (registro). Los mismos códigos y mensajes en web y API |
| Registro de consumidores | `apps/api/src/auth/auth.service.ts` (`register`) + `auth-consumer-register.util.ts` | Solo `profileType = USER`: datos obligatorios, 18+ en backend, tenant del servidor, limitador, intención de consentimiento en la misma transacción |
| Onboarding Google | `auth-google-onboarding.service.ts`, `POST /auth/google` y `POST /auth/google/onboarding/complete`; web `/register/google` | Cuenta nueva: ticket de un solo uso → alta obligatoria → segundo `signIn('google')`. Sin `User` ni sesión antes de completar |
| Intenciones | `consumer-profile/consent-intent.util.ts`, tabla `PendingConsentIntent` | Casilla del registro = **intención** (30 días, solo EMAIL). Nunca `GRANTED` |
| Contexto confiable | `consumer-context.service.ts` | Recarga la cuenta desde la base (tenant, estado, rol); excluye MARKETING, SCANNER y cuentas técnicas |
| Vinculación | `consumer-contact-sync.service.ts` | `ensureLinked` / `sync` perezosos, solo con email verificado, sin backfill |
| Completá tu perfil | `profile-completion.service.ts`, `me-consumer-profile.controller.ts` | Campos pendientes, porcentaje, edad calculada, «Ahora no» (7 días) |
| Consentimiento del titular | `consumer-consent.service.ts` | Confirmar intención, otorgar (reconfirmación explícita), revocar |
| Compatibilidad de bajas | `modules/consent/consent-opt-out.service.ts`, `marketing-preferences` | Baja → libro + `emailOptIn=false` + intenciones, en una transacción. **Solo sentido de baja** |
| Textos (ADMIN) | `modules/consent/consent-text-admin.controller.ts` | Listar, vigente, publicar; auditado |
| Texto público | `GET /public/consent/text` | Texto vigente que muestra el formulario |

## 2. Endpoints
| Ruta | Acceso | Notas |
|---|---|---|
| `POST /auth/register` | público, limitado (30/h IP, 5/h email) | `tenantId` distinto del del servidor → `TENANT_NOT_ALLOWED`; errores de campo `PROFILE_INVALID` (`details` = arreglo `{field, code, message}`) |
| `POST /auth/google` | público (existente) | Cuenta nueva → `{onboardingRequired, ticket, email}` sin sesión |
| `POST /auth/google/onboarding/complete` | público con ticket, limitado | Respuesta `{completed:true}`; **no emite sesión** |
| `GET /public/consent/text` | público, limitado | `{email:{textVersionId,version,text}\|null, whatsapp:{available:false}}` |
| `GET /me/profile-completion` · `POST /me/profile-completion/snooze` | consumidor autenticado | La primera llamada de una cuenta verificada la vincula (perezoso) |
| `GET /me/consent` · `POST /me/consent/email/confirm-intent` · `PUT /me/consent/email` | consumidor autenticado | `PUT` = `{action:'GRANT',textVersionId}` o `{action:'REVOKE'}`; nada más lo elige el cliente |
| `PATCH /me/account` (existente) | consumidor | Valida solo lo que **cambia** con el contrato compartido (sin bloquear por edad) y sincroniza el contacto |
| `GET/POST /admin/consent/text-versions` | solo ADMIN | Sin edición ni borrado |

Ningún endpoint lee contactos, eventos del libro ni estados ajenos; ningún id ni tenant viene del cliente.

## 3. Reglas
- **Fuente de verdad:** `User` (nombre, apellido, email/`emailVerified`, `phone` E.164, `preferences.city`, `preferences.dateOfBirth`). `Contact` es la copia sincronizada (procedencia `ACCOUNT`). La edad se calcula siempre, nunca se guarda.
- **Intención ≠ consentimiento.** Confirmar = actualización condicional `PENDING` y no vencida + `GRANTED` (`ACCOUNT_SESSION`) en **una transacción**, bajo el bloqueo del contacto; se revalida el texto vigente y que no haya una baja posterior. Confirmar y revocar concurrentes son excluyentes.
- **Reconfirmación:** casilla siempre vacía; la suscripción heredada solo se informa. Un `GRANTED` nuevo **nunca** escribe `emailOptIn = true`; nada heredado se importa. Una supresión administrativa no se levanta con un consentimiento.
- **Bajas:** la baja por token (sin sesión; el token validado identifica al titular), el `PATCH /me/marketing-preferences` con `emailOptIn=false` y la revocación del titular pasan por `ConsentOptOutService`. Se propaga al libro aunque `emailOptIn` ya fuera false; sin `Contact` la fila heredada queda como evidencia; si el libro no puede registrar el evento (p. ej. contacto eliminado) la baja se cumple igual.
- **Vinculación:** clave de idempotencia = cuenta + huella de datos + versión (`updatedAt`): A → B → A se procesa; `syncFromAccount` relee `User` tras bloquear el contacto y reintenta si cambió.
- **Excluidos:** MARKETING, SCANNER, cuentas técnicas y de staff; menores y sin fecha válida quedan fuera de la elegibilidad comercial (no de la cuenta).
- **Auditoría:** `CONSENT_TEXT_PUBLISHED`, `CONSENT_SUPPRESSED`, `CONSENT_SUPPRESSION_LIFTED`, `CONSENT_REVOCATION_RECORDED` se escriben en la **misma transacción**; solo referencias (ids, canal, finalidad, hash), sin datos personales.

## 4. Límites conocidos
Limitadores en memoria por instancia; sin captcha; los textos aprobados son preliminares (revisión jurídica antes de usuarios reales); el contacto conserva teléfonos anteriores como identidades históricas (máx. 5); la edición concurrente de `preferences` sigue siendo lectura-modificación-escritura; la sección heredada «Comunicaciones» de `/me/account` convive con la tarjeta nueva hasta M5; WhatsApp deshabilitado; el worker y las audiencias no usan el libro (M5).
