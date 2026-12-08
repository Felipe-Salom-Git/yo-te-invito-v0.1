# HOTFIX-01 — Registro tradicional de consumidores bloqueado en «Tus datos»

Fecha: 2026-12-08 · Rama: `staging` · Estado: **implementado y validado en local (M8 aislado); sin push, sin desplegar.**

## Incidencia
En el registro tradicional de consumidores, «Continuar» en el paso 3 («Tus datos») no hacía nada: sin petición HTTP, sin mensaje, sin navegación, aun con datos válidos.

## Causa raíz (confirmada en Chromium)
- `validateConsumerStep` (`apps/web/lib/auth/register-consumer.ts`) llamaba a `validateConsumerProfile` con `requireAll: true` pero solo con `phone`, `dateOfBirth` y `city`.
- El contrato compartido (`packages/shared/src/contacts/consumer-profile.ts`) exige también `firstName` y `lastName` → `REQUIRED` en ambos → `ok: false`.
- La función solo copiaba los errores de `phone`/`dateOfBirth`/`city`; los de nombre se descartaban y `errors` quedaba `{}`.
- `handleBuyerContinue` hacía `return` sin mostrar nada. El paso no tenía forma de mostrar un error general.
- Origen: commit `55e99a4` (M3-S2, 2026-12-02). `a479332` (M3-S4) tocó los mismos archivos sin cambiar la condición. No lo introdujeron Marketing M8 ni los HTTP 400 por `dateFrom` (E3 del backlog), que no están relacionados.

Evidencia previa al fix (Chromium, datos ficticios, instrumentación temporal ya retirada): el clic llegó a `handleBuyerContinue`; `validateConsumerStep` devolvió `ok:false` con campos `firstName:REQUIRED,lastName:REQUIRED`; claves mapeadas a la UI `[]`; 0 peticiones `POST /auth/register`; el paso siguió en «Tus datos de comprador» sin mensaje visible.

## Corrección
**01A**: `validateConsumerStep` recibe y usa `firstName`, `lastName`, `phone`, `dateOfBirth` y `city` (los nombres salen del estado de la cuenta del paso 1). Se mantiene `requireAll: true`; el contrato compartido no se tocó. Se quitó de `register-consumer.ts` el re-export de `profileErrorsFromApi` (lo importa ahora `RegisterWizard` desde `profile-api-errors`), lo que deja el módulo sin dependencias de `@/`.

**01B**: ninguna validación fallida queda sin explicación.
- El resultado inválido separa `errors` (campos visibles del paso), `accountErrors` (paso 1) y `general` (último recurso).
- Errores de nombre → vuelve al paso 1 con el error en el campo; los datos (incluidas las contraseñas) se conservan.
- Error sin campo asociado → alerta general visible en el paso (`RegisterBuyerStep` ganó el slot `errorAlert`); se limpia al editar.
- Errores de nombre devueltos por la API (`PROFILE_INVALID`) también llevan al paso 1 (antes se descartaban y se saltaba al paso 3 sin mensaje).
- Los 5xx muestran siempre el mensaje genérico (antes se mostraba el `message` crudo del servidor).
- Envíos duplicados: `submitLockRef` bloquea el doble clic de forma síncrona y, tras un registro exitoso, el formulario sigue bloqueado hasta completar la redirección (antes, `finally` reactivaba el botón durante la navegación y un clic extra enviaba una segunda petición).

No se tocaron: validaciones de seguridad, consentimientos, flujo de Google, API, migraciones ni contrato compartido.

## Archivos
Modificados: `apps/web/lib/auth/register-consumer.ts`, `apps/web/components/auth/RegisterWizard.tsx`, `apps/web/components/auth/register/RegisterBuyerStep.tsx`, `apps/web/lib/auth/register-error-messages.ts`, `apps/api/package.json` (script de prueba). Nuevos: `apps/web/lib/auth/registerConsumerStep.assert.ts`, `e2e/register-consumer.spec.ts`.

## Validaciones (comando → resultado)
| Validación | Resultado |
|---|---|
| `pnpm --filter api run test:web-register-consumer-step` (unidad: válido, nombre/apellido vacío, teléfono AR válido/ inválido/vacío, 18 años justos, menor, fecha inválida/futura/vacía/antigua, ciudad obligatoria, errores de paso previo, «ningún inválido sin explicación») | **PASS** |
| `npx playwright test` del spec `e2e/register-consumer.spec.ts` contra M8 (web :3100, API :3101, Mailpit, Chromium) | **PASS 9/9** (ver abajo) |
| `npx tsc --noEmit` en `apps/web` | Solo 1 error preexistente y ajeno: `vitest` no instalado en `lib/categories/subcategoryRailThreshold.test.ts` |
| `test:m3-register`, `test:m3-contact-sync`, `test:m3-consent` | PASS (Prisma en memoria; PostgreSQL no ejercitado por estas suites) |
| `test:consent-schema`, `test:contact-schema` | PASS (estáticas) |
| `test:marketing-consumer-separation`, `test:v34-e32-auth-unit`, `test:web-e32-auth-refresh` | PASS |
| `test:auth-resend-verification` | **FAIL preexistente** (`shouldIssueVerificationEmail({emailVerified:null})` no devuelve `true`); idéntico contra la base M8; sin cambios en `apps/api/src`. No corregido (fuera de alcance) |
| `test:legal-documents`, `test:me-legal-acceptance` | **NO EJECUTADO**: son smokes HTTP que exigen API en :3001 y credenciales `SMOKE_*` |
| Suite específica de Google onboarding | No hay script `test:*` con ese nombre; el flujo de Google no se modificó (**NO VERIFICADO** por prueba dedicada) |

### E2E contra M8 (automatizado, Chromium)
Registro válido completo (4 pasos, 1 sola petición, redirección a `/login?registered=1&verifyEmail=1`); verificación del correo vía Mailpit y navegación al enlace de verificación; inicio de sesión posterior; consentimiento comercial opcional tildado y sin tildar; menor de 18 años (error visible, 0 peticiones); teléfono inválido (error visible, 0 peticiones); legales sin aceptar (error visible, 0 peticiones); error de nombre de la API (vuelve al paso 1 con datos conservados); error 500 (mensaje genérico, botón reutilizable); doble clic repetido (1 petición); email duplicado (vuelve al paso 1 con error en email).

### Persistencia en PostgreSQL (consulta manual sobre `yti_m8_test_hotfix01`)
Usuarios creados con teléfono guardado; 2 usuarios con email verificado (los 2 que verificó el spec); aceptaciones legales SIGNUP = 2 por usuario; 2 contactos vinculados con ciudad y fecha de nacimiento (se crean al verificar el email); 1 `PendingConsentIntent` para el caso con consentimiento tildado; **0** `CommercialConsentEvent` (la intención nunca es un consentimiento hasta confirmar).

## Limitaciones
- Verificación solo en M8 local. **Producción no verificada; el hotfix no está desplegado.** Requiere QA manual en staging/producción tras publicar.
- En M8 el enlace del correo apunta a `http://localhost:3000` porque `APP_URL` no está definida en `docker/m8/m8.env` (el spec reescribe el origen). No es un defecto del producto.
- «Inicio de sesión posterior» se comprobó con `not.toHaveURL(/login/)`; no se inspeccionó el contenido del portal.
- La web de pruebas corrió con `next dev` (no `next start`); el build de producción de `apps/web` no se ejecutó en este hotfix.
- No hay escenario E2E para perfiles PRODUCER/GASTRO/HOTEL/REFERRER; solo recibieron el bloqueo de doble envío y la redirección bloqueada, comunes a todos.
