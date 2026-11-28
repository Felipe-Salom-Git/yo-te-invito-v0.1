# V3.4 — E3.2 — Slice 1: Auditoría integral de autenticación y diseño de renovación segura

**Fecha:** 2026-11-28 · **Rama:** `feat/v1-s03-api-foundation` · **HEAD auditado:** `1ec401f`

---

## 1. Resumen ejecutivo

En el estado posterior al hotfix E3.1 (`1ec401f`), la plataforma mantiene dos duraciones desconectadas:

- **NextAuth (`apps/web`):** cookie JWE `HttpOnly` de hasta **30 días rolling** (`NEXTAUTH_SECRET`).
- **JWT de API (`apps/api`):** `accessToken` HS256 de **7 días fijos** (`JWT_SECRET`), sin refresh token ni estado de sesión en base de datos.

Pasados los 7 días, la sesión web sigue visualmente autenticada mientras la API rechaza todo `Authorization: Bearer` vencido con `401 Invalid or expired token` (incluyendo endpoints públicos con `OptionalJwtOrDevAuthGuard` como `GET /public/events` y `POST /public/gastro-discounts/:discountId/claim`). E3.1 detecta ese rechazo y cierra la sesión web con aviso, pero interrumpe sesiones legítimas y carece de renovación y revocación real en servidor.

---

## 2. Hallazgos de los 15 puntos auditados

1. **NextAuth y callbacks (`apps/web/lib/auth/config.ts`):**
   - `session: { strategy: 'jwt' }` sin `maxAge` explícito (default 30 días).
   - `jwt()` solo hidrata credenciales en el login inicial; nunca renueva `accessToken`.
   - `session()` expone `accessToken`, `userId`, `role` y `tenantId` en `session.user`.
   - `SessionProvider` (`apps/web/app/providers.tsx`) opera con `refetchOnWindowFocus={false}`. No se usa `getServerSession` en RSC.
2. **Emisión del JWT de API (`apps/api/src/auth/auth.service.ts`):**
   - Emitido en `POST /auth/login` y `POST /auth/google` con `@nestjs/jwt`.
   - `JwtModule.register` está repetido en `AuthModule`, `ProfilesModule`, `ReferralsModule` y `ReferrerModule`.
3. **Duración, claims y firma:**
   - `HS256` con `JWT_SECRET`, `expiresIn: '7d'`, claims `{ sub, tenantId, role, iat, exp }` (sin `sid`, `jti` ni versión).
4. **Validación en NestJS Guards:**
   - `JwtOrDevAuthGuard`: verifica firma/`exp` y consulta `User` con `deletedAt: null`, pero **no verifica `User.status === 'ACTIVE'`** ni existencia de sesión activa.
   - `OptionalJwtOrDevAuthGuard`: verifica únicamente firma/`exp` del JWT sin consultar PostgreSQL; un usuario eliminado, suspendido o con rol modificado conserva permisos preview hasta que venza el JWT. Si el Bearer es inválido o expiró, responde `401 Invalid or expired token` (sin degradar a invitado).
5. **`ApiRepository` y clientes HTTP (`apps/web`):**
   - `RepositoriesProvider` recrea `ApiClient` + `ApiRepository` ante cualquier cambio del objeto `session` (`useMemo(..., [reposProp, session])`).
   - Descargas binarias (`downloadProducerTicketListPdf`, `downloadAdminReviewsReportCsv`) leen `getSession()` directamente.
6. **Almacenamiento y exposición:**
   - Web: cookie JWE `HttpOnly` (`SameSite=Lax`, `Secure` en HTTPS), pero `accessToken` queda visible en JS vía `useSession()`.
   - Scanner (`apps/scanner`): almacena `scanner:token` y `scanner:user` en `localStorage`.
   - API: sin cookies ni `cookie-parser`.
7. **Mecanismos de renovación existentes:**
   - **Inexistentes:** en los 66 modelos de `apps/api/prisma/schema.prisma` no hay tablas de sesiones ni refresh tokens, ni rotación ni endpoints `/auth/refresh`.
8. **Logout:**
   - Web (`/logout`) borra solo la cookie local de NextAuth; Scanner borra `localStorage`. El JWT permanece válido en la API hasta `exp`.
9. **Invalidación y revocación:**
   - Solo el borrado de usuario (`deletedAt != null`) frena `JwtOrDevAuthGuard`; no hay revocación por sesión ni en logout.
10. **Cambio de contraseña y desactivación:**
    - `MeAccountService.changePassword` y `ScannerAccountsService.resetPasswordForParent` actualizan únicamente `passwordHash` sin invalidar sesiones activas.
    - `AuthService.login`, `AuthService.findOrCreateFromGoogle`, `JwtOrDevAuthGuard` y `OptionalJwtOrDevAuthGuard` no bloquean `UserStatus.SUSPENDED`.
11. **Roles (`ADMIN`, `USER`, `GASTRO_OWNER`, `PRODUCER_OWNER`, `PRODUCER_STAFF`, `HOTEL_OWNER`, `REFERRER`, `SCANNER`):**
    - `resolveSessionRole` resuelve membresías comerciales activas cuando `User.role === 'USER'` en login, pero `JwtOrDevAuthGuard` usa `user.role` crudo y `OptionalJwtOrDevAuthGuard` usa el rol estático del JWT.
12. **Aislamiento multi-tenant:**
    - `tenantId` validado en servicios y parte de todas las query keys públicas/privadas, pero `OptionalJwtOrDevAuthGuard` confiaba en `payload.tenantId` sin contrastar contra BD.
13. **Scanner V3 y cola offline (`apps/scanner`):**
    - PWA independiente en `scanner.yoteinvito.club` (Next.js 15), login por `identifier` (username o email), cola offline en IndexedDB (`ScannerOfflineDB`) y sincronización en `useOfflineSync`. Dispone de `isScannerBusy()` / `useReportScannerBusy` (E3) para no interrumpir escaneos activos.
14. **React Query (`QueryIdentityReset`):**
    - `resolveQueryIdentity` usa `userId || id || email || 'authenticated'`. No resetea ante renovaciones del mismo usuario, pero tampoco detectaba cambios de `role` o `tenantId`.
15. **`ApiSessionExpiryWatcher` (E3.1):**
    - Un `setTimeout` a `exp` + `visibilitychange` + evento `yti:api-session-rejected` → `signOut({ redirect: false })` + toast `«Tu sesión venció. Iniciá sesión de nuevo para continuar.»`.

---

## 3. Entregable formal de auditoría

```text
Arquitectura actual:
- Web: NextAuth JWT (cookie JWE HttpOnly, 30d) transportando un accessToken HS256 de API (7d) expuesto en session.user.accessToken.
- API: NestJS stateless JWT sin tabla de sesiones ni refresh tokens.
- Scanner: PWA Next.js independiente con Bearer en localStorage y cola offline en IndexedDB.

Duración de credenciales:
- NextAuth cookie: 30 días rolling.
- API JWT (web y scanner): 7 días fijos.

Mecanismos de renovación existentes:
- Ninguno (solo cierre reactivo de sesión en web introducido en E3.1).

Revocación disponible:
- Solo borrado de usuario en JwtOrDevAuthGuard; ausente en logout, cambio de contraseña, suspensión general y OptionalJwtOrDevAuthGuard.

Riesgos identificados:
- Desfase 30d vs 7d rompe carruseles, portales y claims públicos autenticados tras 7 días.
- Falta de persistencia impide revocación real y supervivencia tras reinicios/deploys de yti-api.
- Cuentas SUSPENDED y cambios de rol no se aplican de forma uniforme en login y ambos guards.
- Recreación de ApiRepository por cambio de session y riesgo de repetir mutaciones si se reintentara ciegamente un 401.

Alternativa recomendada:
- Modelo aditivo `AuthSession` en PostgreSQL (solo hashes SHA-256) + `User.sessionsRevokedAt`, rotación con tolerancia transaccional multi-instancia ante ráfagas concurrentes y detección estricta de replay, custodia server-side `HttpOnly` tanto en web (JWE NextAuth) como en scanner (route handlers propios), access tokens cortos con `sid` y validación actual de estado/rol/tenant en BD.

Cambios necesarios:
- Slice 2: Migración Prisma aditiva + `AuthSessionService` + `/auth/refresh` y `/auth/logout` + validación actual en guards + revocación en password/suspend/delete + transición acotada para JWT legacy sin `sid`.
- Slice 3: Custodia server-side en NextAuth, protección CSRF, coordinador single-flight + multi-pestaña, `ApiClient` estable sin re-ejecución de mutaciones y preservación de formularios y fallback E3.1.
- Slice 4: Renovación independiente `HttpOnly` en Scanner respetando `isScannerBusy()` y cola/sync offline + compatibilidad de portales y vistas públicas.
- Slice 5: Suite completa de 22+ escenarios (incluyendo concurrencia multi-instancia, replay, revocación y scanner), regresiones G10–G12 / E1–E3, 4 builds y documentación de cierre y despliegue.

¿Requiere migration?: YES (aditiva, aprobada)
```

---

## 4. Decisiones de diseño aprobadas (condiciones obligatorias)

1. **Concurrencia multi-pestaña y multi-instancia sin falsos positivos de replay:**
   - Tres capas: (a) coordinador single-flight por pestaña + `BroadcastChannel`/`storage` en navegador, (b) deduplicación en vuelo por hash en el servidor Next.js, y (c) en PostgreSQL (`SELECT ... FOR UPDATE` sobre `AuthSession`), control por `generation` con ventana corta de solapamiento concurrente (`graceUntil = 10 s`, tope de hashes hermanos por ráfaga) almacenando **únicamente hashes SHA-256**. En cuanto cualquier token de la generación siguiente se utiliza o vence `graceUntil`, todo token anterior queda consumido y su reutilización revoca inmediatamente la sesión (`TOKEN_REUSE`).
2. **Transición temporal y revocable para JWT legacy sin `sid`:**
   - Nunca se renueva con un access token vencido.
   - Los JWT sin `sid` solo se aceptan de forma temporal hasta `AUTH_LEGACY_JWT_UNTIL` (default `2026-12-15T00:00:00.000Z`, y con `(exp - iat) <= 7d + 60s`), verificando siempre en BD `User.status === 'ACTIVE'`, `deletedAt === null` y `User.sessionsRevokedAt` (`iat` anterior a `sessionsRevokedAt` queda revocado de inmediato ante cambio de contraseña, suspensión o logout).
3. **Scanner independiente, offline-first y busy-safe:**
   - Route handlers same-origin en `apps/scanner` (`/api/scanner-auth/login|refresh|logout`) custodian el refresh token en cookie `HttpOnly; SameSite=Strict; Path=/api/scanner-auth` (`Secure` en producción) con validación de `Origin` y header CSRF `X-YTI-Scanner-Refresh: 1`.
   - Sin conexión no se intenta renovar ni se invalida la sesión local ni `ScannerOfflineDB`. Con escaneo/cámara/modal/sync activos (`isScannerBusy()`), la renovación preventiva espera a quedar libre. Al volver `online`, primero se renueva el token y luego corre `useOfflineSync`.
4. **Operaciones sensibles y continuidad:**
   - Pre-flight refresh antes de enviar requests con token vencido o próximo a vencer; ante un `401` de red solo se reintenta una vez si el método es `GET` o `HEAD` (nunca `POST`/`PUT`/`PATCH`/`DELETE`).
   - `RepositoriesProvider` mantiene instancia estable para no desmontar ni limpiar formularios en edición. Si la renovación falla definitivamente, se ejecuta una sola vez el flujo de E3.1 (`Tu sesión venció. Iniciá sesión de nuevo para continuar.`) y las lecturas públicas anónimas continúan sin Bearer muerto.
