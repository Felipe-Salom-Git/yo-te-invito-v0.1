# YO TE INVITO — V3.4 E3.2
## AUDITORÍA ADVERSARIAL PRE-DEPLOY DE AUTENTICACIÓN Y REFRESH (`V3.4 — E3.2 | Security Review Pre-Deploy`)

- **Fecha:** `2026-11-28`
- **Rama:** `feat/v1-s03-api-foundation`
- **Punto de partida auditado:** `f5baf08` (`test(v3.4): add e3.2 auth concurrency, replay and revocation suites and closing docs`)
- **HEAD desplegado actualmente en producción (confirmado vía historial operativo):** `b6e67ff` (V3.4 E1, E2 y E3 en producción, incluida la migración #115 `20261128120000_gastro_claim_unlimited_requests`)
- **Alcance:** Revisión adversarial independiente de Slices 1–5 sobre rotación/concurrencia (`AuthSessionService`), guards y autorización de rutas sensibles, custodia Web/Scanner V3, compatibilidad/rollback y estado real de migraciones antes de autorizar el despliegue.
- **Veredicto final (tras aplicar remediaciones en commits `bddd83a`, `78b8842`, `4ea1400`, `0ecfb37` y verificación integral):** **`READY FOR DEPLOY`** *(sujeto al checklist obligatorio de variables de entorno y orden de despliegue de §6)*.

---

## 1. Resumen Ejecutivo

Partiendo del principio de que los 141 checks previos de E3.2 no demostraban ausencia de vulnerabilidades, se ejecutó una auditoría línea por línea y pruebas de abuso adversariales sobre `apps/api`, `apps/web`, `apps/scanner`, `packages/shared` y el runbook de despliegue.

La revisión identificó **12 hallazgos reales** (**1 `CRITICAL`**, **4 `HIGH`**, **5 `MEDIUM`**, **1 `LOW`** y **1 `INFORMATIONAL`**), incluyendo tanto vectores introducidos o amplificados por E3.2 como brechas preexistentes en superficies de autenticación/scanner tocadas por E3.2:

1. **`CRITICAL` (`SEC-E32-01`):** `POST /auth/google` carecía de verificación criptográfica de `id_token` y, al conectarse en E3.2 con `issueSessionForUser`, permitía emitir sesiones renovables de 30 días para cualquier cuenta (incluido `ADMIN`) con solo enviar `{ "email": "..." }`.
2. **`HIGH` (`SEC-E32-02`):** Un atacante que robara un `refreshToken` `R_1` podía rotarlo `> 32` veces (bajo el límite de `30/min`), expulsando `SHA-256(R_1)` del buffer FIFO `consumedHashes` (32 entradas); cuando la víctima usaba `R_1`, el sistema devolvía `401 INVALID_REFRESH_TOKEN` en lugar de `revoke_token_reuse`, dejando viva la sesión secuestrada. Además, durante el fuzzing adversarial se detectó y corrigió un borde de parseo cuando el tag base64url contenía `_`.
3. **`HIGH` (`SEC-E32-03`):** `POST /scanner/validate` carecía de `@UseGuards(...)` (permitiendo consumir tickets sin token o con sesión revocada) y `GET /scanner/events/:eventId/logs` permitía a cualquier `SCANNER` o `PRODUCER_OWNER` del tenant leer logs y `qrPayload` de eventos ajenos.
4. **`HIGH` (`SEC-E32-04`):** El bypass de desarrollo `X-Dev-User-Id` operaba bajo condición fail-open `NODE_ENV !== 'production'` y `AuthModule` permitía iniciar en producción con el fallback débil de `JWT_SECRET`.
5. **`HIGH` (`SEC-E32-07`):** En Web (`clientRefreshCoordinator.ts`), un fallo transitorio `502`/`503`/red en `/api/auth/session` (`updateSession` devolviendo `null`) se interpretaba como sesión irrecuperable y ejecutaba `signOut` + `SESSION_TERMINATED` en todas las pestañas; asimismo, el logout explícito y el cambio de contraseña no invalidaban `cachedAccessToken` entre pestañas.

Todos los hallazgos confirmados dentro del alcance fueron **remediados sin cambios destructivos ni nuevas migraciones de base de datos**, verificados con **224+ aserciones automatizadas** (incluyendo ataques de 36 rotaciones, fuzzing de 500 secretos base64url, falsificación RSA-2048 de `id_token` de Google, concurrencia multi-proceso PostgreSQL y reinicio completo de instancias API) y **4 builds limpios de producción** (`shared`, `api`, `web`, `scanner`).

---

## 2. Clasificación Completa de Hallazgos y Remediaciones

### `CRITICAL`

#### `SEC-E32-01` — Toma de cuenta sin autenticación y emisión de `AuthSession` de 30 días vía `POST /auth/google`
- **Severidad:** `CRITICAL`
- **Componentes:** `apps/api/src/auth/auth.controller.ts`, `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth-google-id-token.util.ts`, `apps/web/lib/auth/config.ts`, `packages/shared/src/schemas/user.schema.ts`
- **Causa raíz:** `POST /auth/google` era un endpoint público que aceptaba `{ email, name, image }` sin exigir ni verificar el `id_token` firmado por Google. Al integrarse E3.2 en `findOrCreateFromGoogle`, cualquier atacante remoto que conociera el email de un `ADMIN`, `GASTRO_OWNER` o `PRODUCER_OWNER` podía obtener un `accessToken` válido y un `refreshToken` opaco renovable por 30 días. Adicionalmente no validaba `tenant.isActive`, `tenant.deletedAt` ni bloqueaba cuentas `Role.SCANNER`.
- **Remediación (`78b8842`):**
  - Se implementó `verifyGoogleOAuthIdToken` (`RS256` contra JWKS oficial `https://www.googleapis.com/oauth2/v3/certs` con `crypto` nativo de Node, caché acotada, validación estricta de `iss`, `aud === GOOGLE_CLIENT_ID`, `exp`, `iat`, `email_verified === true` y coincidencia exacta de email).
  - Falla cerrado (`503 GOOGLE_AUTH_DISABLED`) si `GOOGLE_CLIENT_ID` no está configurado en el servidor API.
  - `authGoogleRequestSchema` exige `idToken` obligatorio; NextAuth (`apps/web/lib/auth/config.ts`) envía `account.id_token`; se agregaron rate limiters por IP/email y bloqueo de tenants inactivos y cuentas `SCANNER`.

---

### `HIGH`

#### `SEC-E32-02` — Evasión de detección de replay (`TOKEN_REUSE`) por desalojo del buffer `consumedHashes` (> 32 rotaciones)
- **Severidad:** `HIGH`
- **Componentes:** `apps/api/src/auth/auth-refresh-binding.util.ts`, `apps/api/src/auth/auth-session.util.ts`, `apps/api/src/auth/auth-session.service.ts`
- **Causa raíz:** `consumedHashes` almacena como máximo 32 hashes históricos por fila para acotar tamaño JSON en PostgreSQL. Un atacante que exfiltrara `R_1` podía rotar 35+ veces en ~2 minutos (respetando el rate limit de `30/min`), desalojando `SHA-256(R_1)` de `consumedHashes`. Cuando el cliente legítimo intentaba renovar con `R_1`, `evaluateRefreshRotationState` caía en `reject_invalid_secret` (`401`) sin revocar la sesión comprometida del atacante.
- **Remediación (`bddd83a` + ajuste de bordes base64url en Slice 5):**
  - Los secretos opacos emitidos llevan vinculación criptográfica `<nonce32>_<genBase36>_<hmac22>` (`HMAC-SHA256` de 128 bits sobre `sessionId`, `generation` y `nonce` con clave derivada de `JWT_SECRET`), mientras PostgreSQL sigue guardando **únicamente** `SHA-256(secret)` (cero cambio de esquema).
  - Un secreto aleatorio/falsificado falla el HMAC y mantiene inmunidad total frente a DoS (`reject_invalid_secret`), mientras que cualquier token genuinamente emitido por el servidor con `authenticatedSecretGeneration < state.generation` dispara determinísticamente `revoke_token_reuse` (`TOKEN_REUSE`), incluso tras miles de rotaciones.

#### `SEC-E32-03` — Falta de autenticación en `POST /scanner/validate` y fuga cross-owner de logs en `GET /scanner/events/:eventId/logs`
- **Severidad:** `HIGH`
- **Componentes:** `apps/api/src/scanner/scanner.controller.ts`, `apps/api/src/scanner/scanner.service.ts`
- **Causa raíz:** `POST /scanner/validate` no tenía `@UseGuards(...)`, permitiendo validar y marcar tickets como `USED` sin Bearer token o tras revocación de sesión. A su vez, `GET /scanner/events/:eventId/logs` solo chequeaba rol y `tenantId`, permitiendo a un `PRODUCER_OWNER` o `SCANNER` leer `qrPayload` y registros de escaneo de eventos pertenecientes a otra productora/local del mismo tenant.
- **Remediación (`78b8842`):**
  - Se aplicó `@UseGuards(JwtOrDevAuthGuard, RolesGuard)` + `@RequireRole(Role.SCANNER, Role.ADMIN, Role.PRODUCER_OWNER, Role.PRODUCER_STAFF)` a `POST /scanner/validate`.
  - Se agregó `assertActorCanAccessEvent` en `ScannerService` (`ADMIN` global del tenant, `SCANNER` vía asignación activa `ScannerAccount`, `PRODUCER_*` vía `ProfilesAuthorizationService.canManageEvent`) tanto en `validate` como en `listScanLogs`, forzando además `query.tenantId === user.tenantId`.

#### `SEC-E32-04` — Condición fail-open en `X-Dev-User-Id` (`NODE_ENV !== 'production'`) y secreto JWT débil permitido en arranque productivo
- **Severidad:** `HIGH`
- **Componentes:** `apps/api/src/auth/auth-request-user.util.ts`, `apps/api/src/auth/jwt-or-dev-auth.guard.ts`, `apps/api/src/auth/optional-jwt-or-dev-auth.guard.ts`, `apps/api/src/common/guards/dev-auth.guard.ts`, `apps/api/src/auth/auth.module.ts`
- **Causa raíz:** Si un proceso arrancaba sin `NODE_ENV=production` explícito (p. ej. `staging` o variable omitida), `X-Dev-User-Id` quedaba habilitado por defecto; además `DevAuthGuard` no verificaba estado activo/eliminado del usuario y `AuthModule` permitía iniciar en producción con `'dev-secret-change-in-production'`.
- **Remediación (`78b8842`):**
  - `isDevAuthHeaderAllowed()` falla cerrado: retorna siempre `false` en `NODE_ENV === 'production'` (incluso si `DEV_AUTH_ENABLED=true` estuviera mal configurado) y fuera de producción exige explícitamente `NODE_ENV === 'development' || DEV_AUTH_ENABLED === 'true'`.
  - `DevAuthGuard` reutiliza `loadActiveDevHeaderUser` (bloqueando suspendidos/eliminados/scanners inactivos).
  - `resolveValidatedJwtSecret()` aborta el arranque en `NODE_ENV === 'production'` si `JWT_SECRET` falta, mide `< 32` caracteres o coincide con un placeholder.

#### `SEC-E32-07` — Caída falsa de sesión Web ante `5xx`/red transitorio en `/api/auth/session` y falta de invalidación cross-tab en logout explícito
- **Severidad:** `HIGH`
- **Componentes:** `apps/web/lib/auth/clientRefreshCoordinator.ts`, `apps/web/app/(auth)/logout/page.tsx`, `apps/web/app/(portal)/me/account/page.tsx`
- **Causa raíz:** En `next-auth/react`, `updateSession()` devuelve `null` cuando `/api/auth/session` falla con `502`/`503` o corte breve de red (a diferencia de `{}` cuando no hay sesión). `clientRefreshCoordinator` trataba `!updated` como `unrecoverable`, marcaba `sessionTerminated = true`, emitía `SESSION_TERMINATED` y llamaba `signOut`, destruyendo sesiones válidas durante un reinicio de deploy. Adicionalmente, `/logout` y el cambio de contraseña en `/me/account` no limpiaban `cachedAccessToken` ni notificaban `SESSION_TERMINATED` a pestañas hermanas.
- **Remediación (`4ea1400` + import estático en Slice 5):**
  - `triggerCsrfProtectedSessionRefresh` distingue `ok` | `unauthenticated` | `transient_error`, devolviendo `{ status: 'transient_failure', token: null }` ante `null`/`5xx`/errores de red sin cerrar la sesión del usuario.
  - Se incorporó `notifyWebExplicitLogout()` en `/logout` y tras `changePassword` en `/me/account`, invalidando `cachedAccessToken` en el acto y propagando `SESSION_TERMINATED` a todas las pestañas.

---

### `MEDIUM`

#### `SEC-E32-05` — Spoofing de `X-Forwarded-For` izquierdo, memoria no acotada en `SlidingWindowRateLimiter`, rate limits faltantes en login/logout y anclaje de `absoluteExpiresAt`
- **Severidad:** `MEDIUM`
- **Componentes:** `apps/api/src/auth/auth-refresh-binding.util.ts`, `apps/api/src/auth/auth-verify-email.util.ts`, `apps/api/src/auth/auth.controller.ts`, `apps/api/src/auth/auth.service.ts`, `apps/api/src/auth/auth-session.service.ts`
- **Remediación (`bddd83a`):** `extractTrustedClientIp` prioriza `X-Real-IP` o el salto derecho de `X-Forwarded-For`; `SlidingWindowRateLimiter` incorpora barrido periódico y tope duro `maxBuckets = 10_000`; se añadieron rate limits por IP/identificador en `login` y `logout`; `absoluteExpiresAt` se ancla estrictamente a `rawNowMs + ttls.absoluteTtlMs`.

#### `SEC-E32-06` — Auto-degradación de `ADMIN`, pérdida del último `ADMIN` activo y mutación indebida de cuentas `SCANNER` en `/admin/users/:userId/role`
- **Severidad:** `MEDIUM`
- **Componentes:** `apps/api/src/modules/admin/admin-users.service.ts`, `apps/api/src/modules/admin/admin.controller.ts`
- **Remediación (`78b8842`):** Bloqueo explícito (`403`/`400`) ante auto-cambio de rol del propio administrador, degradación del último `ADMIN` activo del tenant o intento de asignar/modificar `Role.SCANNER` fuera del módulo `ScannerAccounts`.

#### `SEC-E32-08` — Endurecimiento CSRF (`Referer` + `X-Forwarded-Host` múltiple), timeouts upstream en rutas Scanner y bloqueo de `X-Dev-User-Id` en bundles Web de producción
- **Severidad:** `MEDIUM`
- **Componentes:** `apps/scanner/lib/auth/scanner-cookie.server.ts`, `apps/scanner/app/api/scanner-auth/login/route.ts`, `apps/scanner/app/api/scanner-auth/logout/route.ts`, `apps/web/lib/api/client.ts`, `apps/web/lib/producer/download-ticket-list-pdf.ts`
- **Remediación (`4ea1400`):** `assertScannerCsrfProtection` normaliza `X-Forwarded-Host` separado por comas y valida `Referer` cuando `Origin` está ausente; `login`, `refresh` y `logout` de Scanner usan `AbortController` (`8s`/`4s`); Web solo adjunta `X-Dev-User-Id` cuando `process.env.NODE_ENV === 'development'`.

#### `SEC-E32-09` — Agrupación incorrecta por `pending[0].eventId` en `useOfflineSync` de Scanner V3
- **Severidad:** `MEDIUM`
- **Componentes:** `apps/scanner/lib/hooks/use-offline-sync.ts`
- **Remediación (`4ea1400`):** `syncNow` agrupa las validaciones offline pendientes por cada `eventId` en un `Map`, sincroniza cada lote con su `eventId` real tras refrescar el token y conserva intactos en IndexedDB los lotes que fallen (`401`/`403`/`5xx`).

#### `SEC-E32-10` — Ventana predeterminada `AUTH_LEGACY_JWT_UNTIL` excesiva (`17 días`) y sin techo frente a desajuste de reloj o mala configuración
- **Severidad:** `MEDIUM`
- **Componentes:** `packages/shared/src/constants/auth-session.ts`, `apps/api/src/auth/auth-session.util.ts`, `apps/api/src/auth/auth-session.service.ts`
- **Remediación (`0ecfb37`):** `DEFAULT_LEGACY_JWT_WITHOUT_SID_UNTIL_ISO` reducido a `'2026-12-06T00:00:00.000Z'` (7d TTL legacy + 1d margen), techo duro `MAX_LEGACY_TRANSITION_HORIZON_MS = 8 días` desde el arranque del servidor, rechazo de `iat` futuros (`> now + 60s`) y log explícito en `AuthSessionService.onModuleInit()`.

---

### `LOW` & `INFORMATIONAL`

#### `SEC-E32-11` (`LOW`) — Runbook de despliegue y target de rollback imprecisos frente al estado real de producción (`b6e67ff` vs `1ec401f`)
- **Remediación (`0ecfb37`):** Documentación alineada en `V3_4_E3_2_SECURE_SESSION_REFRESH_CLOSING.md`, `NEXT_CHAT_HANDOFF.md` y `CONTEXT_PENDIENTES.md`: compilar los 4 paquetes **antes** de `prisma migrate deploy` + `systemctl restart yti-api yti-web yti-scanner` conjunto, confirmar que **solo** falta la migración #116, y fijar **`1ec401f`** (nunca `b6e67ff`) como target obligatorio de rollback de código.

#### `SEC-E32-12` (`INFORMATIONAL`) — Confirmación de no-repetición automática de mutaciones sensibles y preservación de `DEMO` payment provider
- **Verificación:** `ApiClient` (`apps/web/lib/api/client.ts`) únicamente reintenta tras `401` peticiones idempotentes (`GET`/`HEAD`); `POST`/`PATCH`/`PUT`/`DELETE` (pagos, compras, generación/canje de QR, validaciones) hacen refresh preventivo antes de salir y **jamás** se reejecutan automáticamente (`paymentPostCalls === 1`, `claimPostCalls === 1` comprobados por test). Conforme a `AI_ENTRYPOINT.md`, `POST /public/payments/:id/demo-confirm` se mantuvo intacto como funcionalidad cerrada de producto.

---

## 3. Verificación por Slice solicitada

1. **Slice 1 — Rotación y concurrencia:**
   - `SELECT ... FROM "AuthSession" WHERE "id" = ... FOR UPDATE` serializa en PostgreSQL ráfagas concurrentes entre múltiples procesos/instancias Node.
   - Ventana de gracia de `10s` acotada a máx. `5` credenciales hermanas (`REFRESH_MAX_CONCURRENT_SIBLINGS = 5`); el 6.º intento concurrente o cualquier uso fuera de gracia revoca la sesión (`TOKEN_REUSE`).
   - El secreto opaco vincula `(sessionId, generation)` con HMAC-SHA256 de 128 bits, impidiendo evasión de `TOKEN_REUSE` incluso tras `> 32` rotaciones, sin debilitar la inmunidad frente a secretos falsificados.
   - `computeSlidingExpiresAt` + `absoluteExpiresAt = rawNowMs + absoluteTtlMs` garantizan matemáticamente que ninguna rotación extienda la sesión más allá de `30d` (Web) / `14d` (Scanner).
2. **Slice 2 — Autenticación y autorización:**
   - Todos los endpoints sensibles revisados (`auth`, `scanner`, `admin`, `gastro`, `producer`, `hotel`, `referrer`, `orders`, `payments`, `payouts`, `me`).
   - `verifyBearerAndLoadActiveUser` consulta en vivo `AuthSession.revokedAt`, `User.sessionsRevokedAt`, `User.status === 'ACTIVE'`, `User.deletedAt === null`, `Tenant.isActive`, `ScannerAccount.isActive` y `resolveEffectiveUserRole`: ningún JWT vigente puede operar con sesión revocada, contraseña cambiada, cuenta suspendida o rol degradado.
3. **Slice 3 — Web y Scanner V3:**
   - Cero exposición de `refreshToken` en `session`, `session.user`, JSON de rutas proxy o `localStorage`/`sessionStorage`.
   - Cookies `HttpOnly`, `Secure` en HTTPS/producción (`__Secure-next-auth.session-token` y `yti_scanner_rt` con `SameSite=Strict`).
   - Errores `5xx`/red transitorios no destruyen la sesión; `POST` de pagos, QRs y validaciones nunca se reenvían duplicados; Scanner V3 preserva `ScannerOfflineDB` en IndexedDB mientras refresca el token antes de sincronizar por `eventId` autorizado.
4. **Slice 4 — Compatibilidad, migraciones y rollback:**
   - **Migraciones pendientes reales en producción:** Dado que `b6e67ff` (V3.4 E1–E3) ya está desplegado en producción, la migración #115 (`20261128120000_gastro_claim_unlimited_requests`) **ya está aplicada**. `git diff --name-only b6e67ff..HEAD -- apps/api/prisma/migrations` confirma que **únicamente falta aplicar 1 migración:** `20261128150000_auth_refresh_sessions` (#116).
   - **Compatibilidad:** API nueva acepta JWTs legacy sin `sid` emitidos antes del deploy durante un máximo estricto de `<= 8 días` (`AUTH_LEGACY_JWT_UNTIL`, default `2026-12-06T00:00:00.000Z`), respetando revocación por cambio de contraseña y suspensión en vivo. Incluso una pestaña PWA antigua de Scanner que haga login directo recibe `12h` de turno y `sid` gracias a la inferencia por `Role.SCANNER`.
   - **Rollback:** La migración #116 es 100 % aditiva (cero rollback SQL). Si se requiere rollback de código, debe apuntar **obligatoriamente a `1ec401f` (Hotfix E3.1)** y **nunca a `b6e67ff`**, para que los `accessToken` de `15m` emitidos bajo E3.2 cierren sesión limpiamente vía `ApiSessionExpiryWatcher` sin reintroducir el bug E3.1.

---

## 4. Evidencia de Pruebas y Builds Ejecutados

| Suite / Comando | Resultado | Cobertura verificada |
|---|---|---|
| `pnpm --filter api run test:v34-e32-auth-unit` | **PASS (86 checks)** | Criptografía opaca, rotación concurrente, ataque de 36 rotaciones (`consumedHashes` eviction) + fuzz de 500 secretos base64url con `_`, tope `absoluteExpiresAt`, techo de 8d en `AUTH_LEGACY_JWT_UNTIL`, `isDevAuthHeaderAllowed` fail-closed, `JWT_SECRET` prod guard, `extractTrustedClientIp`, tope de memoria en `SlidingWindowRateLimiter`, verificador RSA-2048 JWKS de Google `id_token`. |
| `pnpm --filter api run test:web-e32-auth-refresh` | **PASS (43 checks: 26 Web + 17 Scanner)** | Custodia cero-exposición de `refreshToken`, single-flight servidor/cliente, preservación de sesión ante `null`/`503` transitorio, invalidación inmediata en `notifyWebExplicitLogout`, no-replay de pagos/QRs, CSRF `Origin` + `Referer` + `X-Forwarded-Host`, preservación offline de IndexedDB y agrupación por `eventId`. |
| `pnpm --filter api run test:v34-e32-auth-http` | **PASS (78 checks en PostgreSQL + 3 instancias NestJS)** | Login de los 7 roles, hash SHA-256 en DB, ráfaga concurrente real entre instancias A y B, replay `R_1` tras >32 rotaciones sobre HTTP real (`401 REFRESH_TOKEN_REUSED`), bloqueo `POST /auth/google` sin/con `idToken` falso (`400`/`503`, 0 sesiones creadas), `POST /scanner/validate` sin auth (`401`), logs cross-producer (`403`), sync offline no autorizado (`403`), auto-degradación admin (`403`), cambio de contraseña, suspensión, desactivación de scanner, claim + validación QR gastro tras reinicio en instancia C. |
| `pnpm --filter api run test:v34-e31-gastro-public-http` | **PASS** | Regresión HTTP Hotfix E3.1 `/public/events?category=gastro`. |
| `pnpm --filter api run test:web-e31-gastro-public-rails` | **PASS** | Regresión UI/React Query Hotfix E3.1. |
| `pnpm --filter api run test:web-public-freshness` | **PASS** | Regresión V3.4 E3 frescura de superficies públicas e identidad de caché. |
| `pnpm --filter api run test:v34-gastro-unlimited-claims-db` | **PASS** | Regresión V3.4 E1 solicitudes ilimitadas e idempotencia por `requestKey`. |
| `pnpm --filter api run test:v34-gastro-map-db` | **PASS** | Regresión V3.4 E2 feed de mapa gastronómico y aislamiento multi-tenant. |
| `pnpm --filter api run test:gastro-courtesy-scanner` | **PASS** | Regresión G8.5 scanner de cortesías y descuentos gastronómicos. |
| `pnpm --filter shared run build` | **PASS** | Compilación TypeScript limpia de `@yo-te-invito/shared`. |
| `pnpm --filter api run build` | **PASS** | `prisma generate && nest build` limpio. |
| `pnpm --filter web run build` | **PASS (116/116 rutas)** | Build productivo Next.js 15.5.12 de `apps/web` limpio. |
| `pnpm --filter scanner run build` | **PASS (8/8 rutas)** | Build productivo Next.js 15.5.12 de `apps/scanner` limpio. |

---

## 5. Riesgos Residuales Aceptados y Documentados

1. **Rate limiting en memoria por proceso (`SlidingWindowRateLimiter`):** Acotado en memoria (`maxBuckets = 10_000`) y protegido contra spoofing de `X-Forwarded-For`, pero en despliegues horizontales con `N` procesos API el umbral efectivo por IP se multiplica por `N`. En la topología actual de producción (1 unidad `yti-api` detrás de Nginx) el límite es exacto; si en el futuro se escala horizontalmente, se recomienda complementar con `limit_req_zone` en Nginx o store compartido.
2. **Ventana transicional de `<= 8 días` para JWTs pre-E3.2 sin `sid`:** Necesaria para no expulsar sesiones legítimas activas en el momento del deploy. Durante esos 8 días, un JWT pre-E3.2 no tiene fila `AuthSession` individual, aunque **sí** queda revocado de inmediato ante cambio/reset de contraseña, logout global, suspensión o baja de cuenta (`User.sessionsRevokedAt` + chequeo vivo de usuario/scanner).
3. **Reautenticación diferida (`<= 15m` Web / `<= 12h` Scanner) únicamente en caso de rollback de código a `1ec401f`:** Las sesiones creadas bajo E3.2 emiten `accessToken` cortos; si se revirtiera el código a `1ec401f`, dichos usuarios cerrarán sesión limpiamente con aviso al expirar ese TTL corto para volver a iniciar sesión con token de 7 días.

---

## 6. Checklist Pre-Deploy Obligatorio y Veredicto

1. En `apps/api/.env` de producción:
   - Verificar `NODE_ENV=production` y `JWT_SECRET` fuerte (`>= 32` caracteres reales).
   - Fijar explícitamente `AUTH_LEGACY_JWT_UNTIL` a `fecha_utc_deploy + 8 días`.
   - Si el login con Google está habilitado en Web, definir `GOOGLE_CLIENT_ID` también en `apps/api/.env` con el mismo Client ID de Google OAuth.
2. Ejecutar `pg_dump -Fc` preventivo y verificar con `pnpm --filter api exec prisma migrate status` que **únicamente** esté pendiente `20261128150000_auth_refresh_sessions` (#116).
3. Compilar `shared -> api -> web -> scanner` **antes** de aplicar `prisma migrate deploy` y reiniciar en un único comando `sudo systemctl restart yti-api yti-web yti-scanner`.

### Veredicto Final

**`READY FOR DEPLOY`**
