# V3.4 — Etapa 3.2: Renovación Segura del Token y Continuidad de Sesión (Cierre)

**Fecha:** 2026-11-28  
**Rama:** `feat/v1-s03-api-foundation`  
**Auditoría previa:** [`V3_4_E3_2_AUTH_SESSION_AUDIT.md`](./V3_4_E3_2_AUTH_SESSION_AUDIT.md)  
**Migración aditiva:** `20261128150000_auth_refresh_sessions` (`116` migraciones locales; **NO ejecutada en producción**)  
**Estado:** COMPLETE en entorno local — **sin push ni deploy**.

---

## 1. Resumen ejecutivo

En E3.1 se detectó y mitigó el desacople entre la cookie de sesión de NextAuth (30 días, renovable) y el JWT estático de la API (7 días sin refresh ni revocación). E3.2 resuelve la causa raíz de extremo a extremo incorporando sesiones persistentes revocables (`AuthSession`), refresh tokens opacos rotativos con hashes SHA-256 en PostgreSQL, concurrencia real multi-pestaña y multi-instancia sin falsos positivos de replay, verificación viva de permisos/estado en base de datos, transición temporal acotada para JWTs legacy sin `sid`, custodia server-side `HttpOnly` tanto en Web como en Scanner V3, y preservación estricta de operaciones sensibles, borradores y validaciones offline.

---

## 2. Cumplimiento de las 8 condiciones obligatorias

| # | Condición | Implementación verificada |
|---|-----------|---------------------------|
| **1** | **Concurrencia y rotación multi-pestaña / multi-instancia** | Bloqueo `SELECT ... FOR UPDATE` en PostgreSQL + máquina de estados por generación (`generation`, `activeGenerationHashes`, `previousHashes`, `consumedHashes`, `graceUntil = 10s`, tope 5 hermanos) + deduplicación single-flight en servidor Next.js y cliente (`BroadcastChannel` + `localStorage`). Probado con 4 solicitudes simultáneas contra **2 procesos OS separados** de NestJS (`200,200,200,200`, 0 falsas revocaciones). |
| **2** | **Transición temporal de JWT legacy sin `sid`** | Ventana explícita acotada por `AUTH_LEGACY_JWT_UNTIL` (default `2026-12-06T00:00:00.000Z` + techo duro `<= 8d` desde el arranque del proceso), tope `(exp - iat) <= 7d + 60s`, rechazo de `iat` futuros y corte inmediato por `User.sessionsRevokedAt`. `POST /auth/refresh` rechaza cualquier JWT vencido (`parseOpaqueRefreshToken` exige `<sessionId>.<secret>`). |
| **3** | **Scanner V3 independiente, busy-safe y offline-safe** | Rutas propias `/api/scanner-auth/{login,refresh,logout}` con cookie `yti_scanner_rt` (`HttpOnly; SameSite=Strict; Path=/api/scanner-auth`). En offline (`!navigator.onLine`) no intenta refresh ni borra `scanner:token` ni `ScannerOfflineDB`. Con `isScannerBusy()` activo posterga el refresh de fondo hasta quedar libre. Al reconectar (`online`), renueva el token **antes** de `POST /scanner/offline-validations/sync`. |
| **4** | **Revocación y permisos vivos** | `verifyBearerAndLoadActiveUser` (usado por `JwtOrDevAuthGuard` y `OptionalJwtOrDevAuthGuard`), `AuthService.login`, `findOrCreateFromGoogle` y `AuthSessionService.refreshSession` validan `User.status === 'ACTIVE'`, `deletedAt === null`, `Tenant.isActive`, `ScannerAccount.isActive` y resuelven `role` y `tenantId` actuales desde PostgreSQL en cada request y refresh. |
| **5** | **Seguridad del refresh token** | PostgreSQL almacena únicamente hashes SHA-256 hex de 64 caracteres (`timingSafeEqual`). En Web el `refreshToken` vive solo dentro del JWE cifrado `HttpOnly` de NextAuth (`session()` elimina cualquier propiedad `refreshToken`). En Scanner vive solo en la cookie `HttpOnly` `yti_scanner_rt` con validación CSRF (`X-YTI-Scanner-Auth: 1` + `Origin`). Techo duro `absoluteExpiresAt` no extensible (30d Web / 14d Scanner). |
| **6** | **Operaciones sensibles sin doble ejecución** | Pre-flight refresh antes de despachar cualquier request si el JWT está vencido o a `<= 2m` (`WEB`) / `<= 30m` (`SCANNER`). Reintento reactivo ante `401` habilitado **únicamente para `GET`/`HEAD` (máx. 1 reintento)**; mutaciones `POST`/`PUT`/`PATCH`/`DELETE` (claims QR, pagos, canjes, liquidaciones, validaciones) **jamás** se reenvían automáticamente. |
| **7** | **Continuidad transparente y fallback E3.1** | `RepositoriesProvider` memoriza `ApiClient`/`ApiRepository` con referencias estables (sin resetear formularios ni borradores durante rotaciones silenciosas). Si la renovación falla definitivamente, conserva el cierre limpio `signOut({ redirect: false })` + toast E3.1 (`Tu sesión venció. Iniciá sesión de nuevo para continuar.`) sin bucles y degradando lecturas `/public/...` a invitado. |
| **8** | **Migración aditiva y segura** | `20261128150000_auth_refresh_sessions` agrega solo `User.sessionsRevokedAt` (nullable) y la tabla `AuthSession` con índices. Cero cambios destructivos, cero backfill, aplicada solo en PostgreSQL local. |

---

## 3. Política de expiración y rotación

| Cliente | `accessToken` (`sid`) | `expiresAt` (inactividad deslizante) | `absoluteExpiresAt` (techo duro) | Margen proactivo cliente | Custodia de `refreshToken` |
|---------|-----------------------|--------------------------------------|----------------------------------|--------------------------|----------------------------|
| **WEB** | `15m` (`900s`) | `7d` | `30d` (no extensible) | `2m` antes de `exp` | JWE cifrado `HttpOnly` de NextAuth (`NEXTAUTH_SECRET`) |
| **SCANNER** | `12h` (`43200s`) | `7d` | `14d` (no extensible) | `30m` antes de `exp` | Cookie `yti_scanner_rt` (`HttpOnly; SameSite=Strict`) |

Limpieza automática: `@Cron(CronExpression.EVERY_DAY_AT_3AM)` en `AuthSessionService.purgeExpiredAndRevokedSessions()` elimina filas `AuthSession` con `absoluteExpiresAt` o `revokedAt` mayores a 30 días, sin tocar `AuditLog`.

---

## 4. Slices y commits ejecutados

1. `c684aba` — `docs(v3.4): audit auth session lifecycle and design secure token refresh`
2. `579c825` — `feat(v3.4): add revocable auth sessions and multi-instance token rotation`
3. `0eb698b` — `feat(v3.4): wire NextAuth server refresh custody and safe client coordination`
4. `f263ab0` — `feat(v3.4): add offline-safe and busy-safe independent token refresh for Scanner V3`
5. Slice 5 (este commit) — suites automatizadas E3.2 (unit + web/scanner + multi-instancia HTTP/PostgreSQL), regresiones, 4 builds y documentación operativa.

---

## 5. Resultados de pruebas y builds

### Suites nuevas de E3.2 (141/141 checks PASS)
- `pnpm --filter api run test:v34-e32-auth-unit` — **33/33 PASS** (entropía/parsing `<sid>.<secret>`, rechazo de JWT en refresh, comparación constante SHA-256, rotación concurrente, tope de hermanos, detección inmediata de replay en `consumedHashes` y post-gracia, protección anti-DoS ante secretos forjados, techo `absoluteExpiresAt`, sunset y revocación de JWT legacy sin `sid`).
- `pnpm --filter api run test:web-e32-auth-refresh` — **38/38 PASS** (`authSessionRefresh.assert.ts` 24/24 + `scannerAuthRefresh.assert.ts` 14/14: custodia server-side NextAuth, cero exposición de `refreshToken` en `session.user` o `localStorage`, preservación ante `503`, corte ante `401`, single-flight servidor y cliente, claim QR pre-flight ejecutado 1 vez, pago `POST` rechazado con `401` nunca reejecutado, fallback anónimo en `/public/events`, estabilidad de `RepositoriesProvider`, `QueryIdentityReset` ante cambio de rol, CSRF `403` en Scanner, modo offline sin borrar sesión ni cola IndexedDB, postergación con `isScannerBusy()`, reconexión renovando antes de `syncOfflineValidations`).
- `pnpm --filter api run test:v34-e32-auth-http` — **70/70 PASS** sobre PostgreSQL real + **múltiples procesos OS reales de NestJS**:
  - Login y verificación de hashes SHA-256 en DB para los 7 roles (`USER`, `ADMIN`, `GASTRO_OWNER`, `PRODUCER_OWNER`, `HOTEL_OWNER`, `REFERRER`, `SCANNER`).
  - Rechazo de `accessToken` vencido en endpoints privados y `OptionalJwtOrDevAuthGuard`; rechazo de `accessToken` vencido enviado a `/auth/refresh`; rotación real `200`.
  - Expiración por inactividad (`REFRESH_EXPIRED` / `IDLE_EXPIRED`) y techo máximo (`SESSION_MAX_LIFETIME` / `MAX_LIFETIME_EXCEEDED`).
  - `POST /auth/logout` invalidando en el acto tanto `refreshToken` como `accessToken` vigente.
  - Concurrencia real: 4 `POST /auth/refresh` simultáneos repartidos entre `instanceA` e `instanceB` con el mismo `R1` -> `200,200,200,200`, 0 falsas revocaciones, rotación posterior a `G=3` exitosa.
  - Secreto forjado sobre `sid` válido -> `401 INVALID_REFRESH_TOKEN` sin revocar la sesión legítima.
  - Replay real de `R1` consumido -> `401 REFRESH_TOKEN_REUSED`, revocación persistida en PostgreSQL (`TOKEN_REUSE`) e invalidación inmediata del `accessToken` de `G=3`.
  - Aislamiento de identidades concurrentes y rechazo `401` de JWT cross-tenant.
  - Cambio de rol en vivo en DB (`ADMIN -> USER`) aplicado de inmediato sin esperar a que venza el JWT previo.
  - Cambio de contraseña (`POST /me/account/change-password`), cuenta suspendida, desactivación de scanner (`PATCH /gastro/scanners/:id`) y borrado admin (`DELETE /admin/users/:id`) revocando sesiones activas y JWTs legacy.
  - Transición legacy sin `sid` aceptada antes de `AUTH_LEGACY_JWT_UNTIL` y rechazada (`401`) una vez vencida la fecha de corte.
  - Solicitud de QR gastronómico (`201` vinculada a `userId`), carruseles públicos gastro (`200`), supervivencia de sesiones tras apagar `instanceA`+`instanceB` y levantar `instanceC` (simulando deploy/reinicio), y validación de QR por `SCANNER` renovado (`200 VALID`).

### Regresiones ejecutadas (PASS)
- **G10:** `test:g10-discount-allocation-db` PASS · `test:g10-release-reporting-integrity-db` PASS
- **G11:** `test:gastro-courtesy-scanner` PASS · `test:gastro-courtesy-portal` PASS · `test:gastro-courtesy-hardening` PASS · `test:gastro-courtesy-accounting` PASS
- **G12:** `test:g12-gastro-promo-events-db` PASS
- **V3.4 E1:** `test:gastro-unlimited-claims` PASS · `test:v34-gastro-unlimited-claims-db` PASS
- **V3.4 E2:** `test:v34-gastro-map-db` PASS
- **V3.4 E3:** `test:web-public-freshness` PASS · `test:app-update` PASS · `test:web-app-update-guards` PASS
- **V3.4 E3.1:** `test:web-e31-gastro-public-rails` PASS · `test:v34-e31-gastro-public-http` PASS (19/19 sobre HTTP + PostgreSQL)

### 4 Builds de producción
- `pnpm --filter shared run build` — PASS
- `pnpm --filter api run build` — PASS
- `pnpm --filter web run build` — PASS
- `pnpm --filter scanner run build` — PASS

---

## 6. Plan de despliegue seguro a producción y rollback

> **No ejecutado por el agente.** Ejecutar únicamente cuando el operador autorice el deploy.

### Variables de entorno a verificar antes del deploy
- **Requeridas en producción:** `JWT_SECRET` (`>= 32` caracteres reales; `AuthModule` aborta el arranque en `NODE_ENV=production` si falta o usa placeholder) y `NEXTAUTH_SECRET` en `apps/web`. Si se habilita login con Google, `GOOGLE_CLIENT_ID` debe estar definido también en `apps/api/.env` (`POST /auth/google` falla cerrado `503` si no está configurado). `DEV_AUTH_ENABLED` se ignora forzosamente en `NODE_ENV=production`.
- **Transición legacy explícita (recomendado fijar en `apps/api/.env`):**
  - `AUTH_LEGACY_JWT_UNTIL=$(date -u -d '+8 days' +%Y-%m-%dT%H:%M:%SZ)` (default `2026-12-06T00:00:00.000Z`, además acotado por techo duro de máx. 8 días desde el inicio del proceso para evitar ventanas prolongadas por error de configuración o reloj).
  - Opcionales con defaults: `AUTH_WEB_ACCESS_TTL_SECONDS=900`, `AUTH_SCANNER_ACCESS_TTL_SECONDS=43200`, `AUTH_REFRESH_GRACE_MS=10000`.

### Orden exacto de despliegue (cero downtime y ventana mixta mínima)
> **Estado real de producción confirmado (`b6e67ff`):** V3.4 E1, E2 y E3 **ya están desplegados en producción**, incluyendo la migración `20261128120000_gastro_claim_unlimited_requests` (#115). Por lo tanto, **únicamente falta aplicar 1 migración en producción:** `20261128150000_auth_refresh_sessions` (#116).

1. **Backup preventivo de PostgreSQL** (`pg_dump -Fc` de `yo_te_invito`).
2. **Verificar estado de migraciones antes de aplicar:**
   - `pnpm --filter api exec prisma migrate status`
   - Confirmar que **únicamente** figure pendiente `20261128150000_auth_refresh_sessions` (#116). **STOP** inmediato si aparece otra migración pendiente o error de conexión.
3. **Compilar los 4 paquetes ANTES de reiniciar servicios (evita ventana mixta entre API nueva y Web/Scanner viejos):**
   - `pnpm --filter shared run build`
   - `pnpm --filter api run build`
   - `pnpm --filter web run build`
   - `pnpm --filter scanner run build`
4. **Aplicar la única migración aditiva pendiente y reiniciar servicios de forma atómica:**
   - `pnpm --filter api exec prisma migrate deploy` (aplica solo `20261128150000_auth_refresh_sessions`: columna nullable `User.sessionsRevokedAt` + tabla `AuthSession` e índices, 0 bloqueos destructivos).
   - `sudo systemctl restart yti-api yti-web yti-scanner`
   - Verificar `curl -fsS https://api.yoteinvito.club/health` y revisar en `journalctl -u yti-api -n 20` el log `Legacy sid-less JWT transition ACTIVE until ...`.
5. **Verificación post-deploy inmediata:**
   - Login en Web -> verificar en DevTools (`GET /api/auth/session`) que `user.accessToken` existe y **no** existe `refreshToken` en el JSON ni en `Application > Local Storage`.
   - Login en Scanner (`scanner.yoteinvito.club`) -> verificar cookie `yti_scanner_rt` marcada `HttpOnly`, `Secure` y `SameSite=Strict`, y ausencia de `refreshToken` en `localStorage`.
   - Verificar `/categoria/gastro` autenticado y anónimo (`200`).

### Plan de rollback seguro y comportamiento real de sesiones nuevas
- **Base de datos (sin rollback destructivo):** La migración `20261128150000_auth_refresh_sessions` es 100 % aditiva (`User.sessionsRevokedAt` nullable y `AuthSession` con `ON DELETE CASCADE`), por lo que el cliente Prisma previo opera sin errores ni conflictos de FK.
- **Target obligatorio de rollback de código (`1ec401f`, NUNCA `b6e67ff`):**
  - Las sesiones creadas o rotadas bajo E3.2 tienen `accessToken` de `15m` (Web) / `12h` (Scanner) con claim `sid`.
  - Si se revirtiera el código a `b6e67ff` (anterior a Hotfix E3.1), al vencer esos `15m` los usuarios Web quedarían con una cookie NextAuth de 30 días y un token API vencido sin `ApiSessionExpiryWatcher`, reproduciendo el fallo E3.1 (`401` en `/public/events` y carruseles vacíos).
  - Por ello, en caso de necesitar rollback de E3.2 manteniendo corregido E3.1, el checkout debe hacerse al commit **`1ec401f`** (`docs(v3.4): close hotfix e3.1 gastro public rails`), recompilar `shared -> api -> web -> scanner` y ejecutar `sudo systemctl restart yti-api yti-web yti-scanner`.
  - **Efecto esperado tras rollback a `1ec401f`:** los usuarios con tokens pre-E3.2 (7d) siguen sin interrupción; los usuarios que iniciaron sesión o rotaron durante E3.2 mantendrán sesión hasta vencer su `accessToken` actual (`<= 15m` en Web / `<= 12h` en Scanner), momento en el cual `ApiSessionExpiryWatcher` cerrará su sesión limpiamente una sola vez con aviso para volver a iniciar sesión bajo el esquema de 7 días.
