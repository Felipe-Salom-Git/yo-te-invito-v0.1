# M3 Registro y perfil — Checklist de QA de integración (VPS staging)

Estado: **PENDIENTE — NO EJECUTADO**. Lo ejecuta el operador sobre una base **desechable de staging** (nunca producción). Ninguna prueba de M3 se ejecutó contra PostgreSQL, HTTP ni navegador: solo hay pruebas unitarias con Prisma en memoria y verificaciones estáticas. Requiere haber aplicado antes las migraciones de M1/M2/M2.1 (`migrate deploy`) y esta: `20261202160000_m3_consumer_onboarding`.

## A. Migración (bloqueantes)
- [ ] **A1 — Aplicación** con snapshot previo: `npx prisma migrate deploy` aplica `…160000_m3_consumer_onboarding` sin error (4 valores nuevos de `AuditAction`, enum `ConsentIntentStatus`, 2 tablas).
- [ ] **A2 — CHECK que deben FALLAR por SQL directo:** intención con canal ≠ EMAIL, origen distinto de `REGISTER_PASSWORD`/`REGISTER_GOOGLE`, vigencia > 30 días, estado `PENDING` con `resolvedAt`, estado terminal sin `resolutionCode`, `activeKey` mal formada; ticket con hash no hexadecimal de 64, email con mayúsculas, vigencia > 15 min, `consumedAt` con `activeKey` (o al revés).
- [ ] **A3 — Triggers:** `PendingConsentIntent` nace `PENDING`; usuario de otro tenant → falla; una intención resuelta no se puede modificar ni revivir; solo cambian estado/resolución. Ticket consumido inmutable; solo se consume (`consumedAt` + `activeKey` nulo).
- [ ] **A4 — FK:** intención con texto de otro tenant/canal/finalidad → falla; borrar un `User` borra sus intenciones (CASCADE) y no toca el libro.
- [ ] **A5 — Unicidad:** dos intenciones `PENDING` del mismo usuario → falla; dos tickets abiertos del mismo email → falla.
- [ ] **A6 — Aditiva:** `User`, `Contact`, el libro y `UserMarketingPreference` sin cambios de estructura ni de filas.

## B. Registro de consumidores (HTTP)
- [ ] **B1** Alta completa: usuario con `phone` en E.164, `preferences.dateOfBirth`/`city`; **sin** `Contact`, sin eventos del libro; email de verificación enviado.
- [ ] **B2** Faltan teléfono/fecha/ciudad → 400 `PROFILE_INVALID` con **`details` como arreglo** de errores por campo; menor de 18 (incl. 18 mañana y 29-feb) → `UNDER_MIN_AGE`; fecha futura/inexistente; teléfono inválido.
- [ ] **B3** `tenantId` distinto de `tenant-demo` → 400 `TENANT_NOT_ALLOWED`. Email repetido → conflicto como antes. Más de 30 intentos/h por IP o 5/h por email → 429.
- [ ] **B4** Otros perfiles (GASTRO, PRODUCER, HOTEL, REFERRER) se registran como antes, sin teléfono ni fecha.
- [ ] **B5** Formulario web responsive (360 px): campos, errores del servidor por campo, fecha con `type=date`, teléfono con país por defecto +54.
- [ ] **B6** Con un texto publicado: casilla opcional **sin premarcar**; marcada → fila `PendingConsentIntent` (`PENDING`, 30 días) y **ningún** `CommercialConsentEvent`. Sin texto publicado: la casilla no aparece. Con un texto reemplazado entre la carga y el envío → cuenta creada, intención no registrada.
- [ ] **B7** Verificar el email con el flujo existente (`verifyEmail`, login) sin cambios de comportamiento.

## C. Onboarding Google (navegador + Google real o simulado)
- [ ] **C1** Cuenta Google **existente**: inicia sesión exactamente como antes.
- [ ] **C2** Cuenta Google **nueva**: no se crea `User` ni sesión; la redirección va a `/register/google#t=…`; el fragmento desaparece de la barra de direcciones y no se guarda en almacenamiento; completar el formulario crea la cuenta (`emailVerified`, sin contraseña) y el segundo `signIn('google')` abre la sesión.
- [ ] **C3** Ticket vencido (> 15 min), repetido, de otro email o inventado → mismo mensaje genérico. Menor de 18 → rechazo, el ticket sigue usable. Email ya registrado entre medio → 409 y el login normal funciona sin sobrescribir nada.
- [ ] **C4** 8 `complete` simultáneos con el mismo ticket → una cuenta. En la base: solo hash del ticket; ninguna URL con el ticket en logs del proxy/API.
- [ ] **C5** Si el segundo `signIn` falla, un inicio de sesión posterior con Google funciona.

## D. Vinculación y sincronización
- [ ] **D1** Primera visita autenticada de una cuenta verificada a `/me`: se crea/vincula **un** `Contact` con identidad verificada; una cuenta sin verificar no se vincula; ninguna cuenta ajena se vincula (sin backfill).
- [ ] **D2** Ediciones A → B → A de ciudad/nombre/fecha: el contacto siempre queda igual a `User`. Ediciones concurrentes (script de operador): estado final = último de `User`.
- [ ] **D3** Conflicto de email con otro contacto vinculado → sin cambios en ninguno. Teléfono compartido → nunca fusiona.
- [ ] **D4** MARKETING/SCANNER/staff: 403 en `/me/profile-completion` y `/me/consent`; sin contacto.
- [ ] **D5** `ContactInteraction`: solo nombres de campos, nunca valores.

## E. Completá tu perfil y consentimiento
- [ ] **E1** Tarjeta en `/me`: campos pendientes, porcentaje, edad; «Ahora no» oculta 7 días; perfil completo → oculta. Cuenta existente incompleta o menor **no se bloquea ni suspende**.
- [ ] **E2** El porcentaje no cambia al otorgar/revocar/rechazar comunicaciones.
- [ ] **E3** Confirmar la intención desde sesión autenticada con email verificado → un `GRANTED` (`ACCOUNT_SESSION`, actor = sesión) e intención `CONFIRMED`; `UserMarketingPreference.emailOptIn` **no** cambia. Intención vencida / texto nuevo / baja posterior → no se confirma.
- [ ] **E4** Reconfirmación de un usuario con suscripción heredada: casilla vacía; al otorgar, el historial heredado queda intacto.
- [ ] **E5** Revocar → `REVOKED` + `emailOptIn=false` + intenciones invalidadas, atómico (fallo forzado en la baja heredada → no queda el `REVOKED`).
- [ ] **E6** Baja por token sin sesión (`/baja-promos`): funciona; con `emailOptIn` ya false y un `GRANTED` nuevo, lo revoca; sin `Contact`, conserva la fila; contacto eliminado → baja igual.
- [ ] **E7** Confirmar vs revocar en paralelo (20 pares): nunca un estado final `GRANTED` tras la revocación; nunca una intención `CONFIRMED` sin su `GRANTED`.
- [ ] **E8** Una supresión administrativa no se levanta al otorgar.

## F. ADMIN
- [ ] **F1** Publicar/listar/versión vigente: solo ADMIN; MARKETING y consumidores 403; texto exacto y hash correctos; una versión publicada no se puede modificar ni borrar (trigger de M2.1).
- [ ] **F2** Cada publicación, supresión, levantamiento y revocación registrada por ADMIN deja su `AuditLog` en la misma transacción; el log no contiene el texto ni datos personales; un fallo de auditoría revierte la operación.

## G. Consultas de integridad (solo lectura; deben devolver 0 filas)
```sql
-- G1 intención CONFIRMED sin GRANTED asociado
SELECT i."id" FROM "PendingConsentIntent" i WHERE i."status" = 'CONFIRMED' AND NOT EXISTS (SELECT 1 FROM "CommercialConsentEvent" e WHERE e."sourceEntityType" = 'PendingConsentIntent' AND e."sourceEntityId" = i."id" AND e."action" = 'GRANTED');
-- G2 GRANTED desde una intención que no quedó CONFIRMED
SELECT e."id" FROM "CommercialConsentEvent" e JOIN "PendingConsentIntent" i ON i."id" = e."sourceEntityId" WHERE e."sourceEntityType" = 'PendingConsentIntent' AND e."action" = 'GRANTED' AND i."status" <> 'CONFIRMED';
-- G3 intenciones PENDING vencidas hace más de 31 días (no hay barrido: solo informativo)
SELECT "id" FROM "PendingConsentIntent" WHERE "status" = 'PENDING' AND "expiresAt" < now() - interval '1 day';
-- G4 contacto vinculado a una cuenta sin email verificado, MARKETING o SCANNER
SELECT c."id" FROM "Contact" c JOIN "User" u ON u."id" = c."linkedUserId" WHERE u."emailVerified" IS NULL OR u."role" IN ('MARKETING','SCANNER');
-- G5 cuentas USER nuevas (post-migración) sin teléfono o sin fecha de nacimiento creadas por registro
SELECT "id" FROM "User" WHERE "role" = 'USER' AND "passwordHash" IS NOT NULL AND "createdAt" > '<fecha de la migración>' AND ("phone" IS NULL OR ("preferences"->>'dateOfBirth') IS NULL);
-- G6 tickets de Google sin consumir y vencidos (informativo)
SELECT "id" FROM "GoogleOnboardingTicket" WHERE "consumedAt" IS NULL AND "expiresAt" < now();
-- G7 emailOptIn=true con fuente LEDGER (no existe: el libro nunca activa el flag)
SELECT "id" FROM "UserMarketingPreference" WHERE "emailOptIn" = true AND "source" NOT IN ('ACCOUNT','UNSUBSCRIBE');
```

## H. No se activó nada
- [ ] Una campaña de prueba (sin envío real) sigue construyendo su audiencia solo desde `UserMarketingPreference`; el worker no cambió; la audiencia nueva sigue en 0; WhatsApp deshabilitado y sin texto en el libro.
- [ ] Rendimiento: tamaño del bundle de `/register` y de `/me` (la subruta con `libphonenumber-js` solo debe entrar en el registro y en `/register/google`).
