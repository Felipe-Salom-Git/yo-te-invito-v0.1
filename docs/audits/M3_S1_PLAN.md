# M3-S1 — Plan definitivo: registro de consumidores, Completá tu perfil y captación de contactos

Fecha: 2026-12-02 · Rama `staging` (local; sin push, deploy ni aplicación de migraciones). Decisiones: `DECISIONS.md` D-MKT-25…30. Cierre: [`M3_CIERRE.md`](./M3_CIERRE.md) (al terminar la etapa).

## 1. Hallazgos que condicionan el diseño [código]
- Los datos de cuenta ya viven en `User` (`firstName`, `lastName`, `phone`, `preferences.city`, `preferences.dateOfBirth`); `ContactsLinkService.syncFromAccount` ya los lee.
- `AuthService.register` atiende todos los `profileType`; solo `USER` es consumidor. Tomaba `tenantId` del body y no tenía rate limit.
- `/auth/google` creaba cuentas nuevas con `emailVerified` inmediato y sin datos personales.
- `ConsentService` es el único escritor del libro; abre su propia transacción por operación.
- El worker de campañas lee solo `UserMarketingPreference`: una revocación en el libro nuevo debe reflejarse allí (solo sentido de baja).
- `syncFromAccount` leía `User` antes de bloquear el `Contact`: una sincronización con datos viejos podía sobrescribir una más nueva.

## 2. Arquitectura
`Next.js → ApiRepository → Controller (Zod) → Service → Prisma`. Sin segunda solución de contactos, consentimiento ni edad.
- **shared:** contrato `consumer-profile` (subruta `@yo-te-invito/shared/consumer-profile`; usa `libphonenumber-js` y `calculateAge`), esquemas de registro/Google/intenciones.
- **API:** `ConsumerProfileService` (completitud, edición, snooze), `ConsumerContactSyncService` (vinculación perezosa), `ConsumerConsentService` (intenciones, confirmación, otorgar/revocar), `GoogleOnboardingService` (tickets), `ConsentTextAdminService` (ADMIN).
- **Web:** formulario de registro ampliado, `/register/google`, tarjeta «Completá tu perfil» en `/me` y tarjeta de preferencias comerciales.

## 3. Fuente de verdad
`User` (firstName, lastName, email/emailVerified, phone E.164, `preferences.city`, `preferences.dateOfBirth`). `Contact` es la copia centralizada (procedencia `ACCOUNT`) sincronizada desde `User`. Consentimiento: solo el libro. Edad: calculada, nunca persistida. Sin columnas nuevas en `User`.

## 4. Vinculación y sincronización
- `register` solo escribe en `User`; no crea `Contact`. La vinculación ocurre de forma perezosa, en una petición autenticada de una cuenta con `emailVerified` (nunca desde el registro ni desde `verifyEmail`). Sin backfill.
- `requestKey` = `acct:<userId>:<updatedAt ms>:<huella de los datos>`: una secuencia A → B → A genera tres claves distintas y se procesa completa; una repetición idéntica es un replay.
- `syncFromAccount` relee `User` tras bloquear el contacto y reintenta si cambió (una sincronización con datos viejos nunca pisa una más nueva).

## 5. Consentimiento
- Registro y onboarding Google guardan una **intención** (`PendingConsentIntent`, 30 días, casilla sin premarcar, solo EMAIL). Nunca `GRANTED` en el registro.
- Tras verificar el email, el usuario confirma desde una sesión autenticada: consumo de la intención (`UPDATE … WHERE status='PENDING' AND expiresAt>now()`) y `grantConsent` (`ACCOUNT_SESSION`) en la misma transacción; se revalida la versión vigente del texto y que no haya una baja posterior.
- Reconfirmación de usuarios existentes: casilla vacía, sin importar opt-ins heredados.
- Bajas: compatibilidad **solo en sentido de baja** (libro + `UserMarketingPreference.emailOptIn=false` + invalidación de intenciones, en una transacción). La baja por token usa como evidencia la fila validada por el propio token; sin `Contact` queda la fila heredada.
- Administración de textos: solo ADMIN (listar, vigente, publicar), auditada en la misma transacción.

## 6. Schema (migración `m3_consumer_onboarding`, sin aplicar)
`AuditAction` +4 (`CONSENT_TEXT_PUBLISHED`, `CONSENT_SUPPRESSED`, `CONSENT_SUPPRESSION_LIFTED`, `CONSENT_REVOCATION_RECORDED`); enum `ConsentIntentStatus`; tablas `PendingConsentIntent` y `GoogleOnboardingTicket` con `activeKey` único (sin índices parciales), CHECK de ventana y coherencia estado/resolución, y trigger de inmutabilidad de estados terminales.

## 7. Autenticación (alcance autorizado)
Cambian: `authRegisterRequestSchema`, `AuthService.register` (datos, edad ≥ 18, intención, tenant, limitador), `findOrCreateFromGoogle` (rama de cuenta nueva) y un endpoint `POST /auth/google/onboarding/complete`; en web, el callback `signIn` de NextAuth. **No** cambian `verifyEmail`, `login`, `refreshSession`, guards, `RolesGuard` ni las autenticaciones de Scanner y Marketing.

## 8. Roadmap
S2 registro y onboarding Google · S3 integración de contactos · S4 Completá tu perfil, preferencias, compatibilidad de bajas y textos · S5 auditoría y cierre.
