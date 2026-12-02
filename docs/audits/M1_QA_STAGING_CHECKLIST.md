# M1 Marketing — Checklist de QA para VPS staging

Estado: **PENDIENTE** (el VPS staging aún no está operativo). Lo ejecuta el operador, no el agente (`PROJECT_INVARIANTS` S2–S3). Ninguna prueba de este documento se ejecutó. Informe de cierre: [`M1_AUDITORIA_INTEGRAL.md`](./M1_AUDITORIA_INTEGRAL.md).

Convenciones: `API` = URL base de la API de staging · `TOKEN_ADMIN` / `TOKEN_ADMIN_B` / `TOKEN_STAFF` / `TOKEN_USER` = access tokens obtenidos por login (no se escriben en documentos ni commits) · `TENANT_A` / `TENANT_B` = tenants de prueba. Registrar cada ítem como PASS / FAIL / NO EJECUTADO con fecha, SHA y operador.

## B. Requisitos BLOQUEANTES (M1.1) — ningún otro resultado sustituye a estos
Hasta completar la sección B, M1 no puede promoverse. Registrar PASS / FAIL con SHA, fecha y operador.
- [ ] **B1 — El checkout adjunta el Bearer.** Con sesión iniciada, inspeccionar en el navegador la petición `POST /public/orders`: lleva `Authorization: Bearer …`; la orden queda con `buyerUserId` del usuario. Con sesión cerrada, la misma compra es de invitado. Con un Bearer vencido, la petición responde 401 y la web cierra la sesión una sola vez (sin quedar en bucle).
- [ ] **B2 — `refreshSession` con staff suspendida / revocada / eliminada.** Con un refresh token vigente obtenido antes de la operación: `POST /auth/refresh` debe responder `USER_INACTIVE` y la sesión debe quedar revocada; verificar los tres estados y también tras restablecer la contraseña (sesión previa inválida).
- [ ] **B3 — Atomicidad real operación + auditoría.** En una base **desechable** de staging (con snapshot): crear un trigger `BEFORE INSERT ON "AuditLog"` que lance una excepción cuando `action LIKE 'MARKETING_%'`; ejecutar alta, edición, suspender, reactivar, revocar, contraseña y eliminar; en cada caso la API responde 500, **no cambia** ningún dato (`User`, `MarketingStaffAccount`, `AuthSession`, `AuditLog`) y la respuesta **no** contiene contraseña generada. Eliminar el trigger y repetir: cada operación se completa una vez con una sola fila de auditoría.
- [ ] **B4 — Autenticación, aislamiento y revocación reales.** Ejecutar completas las secciones 3, 4 y 5 (HTTP por rol, administración, login por username, sesiones, refresh y tenants cruzados).
- [ ] **B5 — Concurrencia real.** Lanzar en paralelo (20 iteraciones) `reactivate` y `revoke` sobre la misma cuenta suspendida, y `reactivate` con `DELETE`: el estado final es siempre REVOCADA / ELIMINADA y nunca `status = ACTIVE` con `accessRevokedAt` o `deletedAt` informados.
- [ ] **B6 — Sin solicitudes de consumidor para el staff.** Con sesión de staff, navegar `/home`, un evento y un local gastro: la pestaña Red muestra **cero** solicitudes a `/me/*` (salvo `GET /me`) y ningún 403; el contenido público se ve; no aparecen favoritos, seguir ni carro; los formularios de reclamo muestran el aviso.
- [ ] **B7 — Uploads, geo y métricas.** Con `TOKEN_STAFF`: `POST /uploads/public-image` (scope `user`) → 403; `POST /geo/resolve-address` → 403; `GET /geo/provinces` → 200. Las vistas de evento, local y productora hechas por el staff **no** incrementan `viewCount`; las de un visitante anónimo y de un USER sí; las de ADMIN y gestores siguen sin contarse.
- [ ] **B8 — Defensa en profundidad de autenticación (implementada en M1.1-S4).** En una base **desechable** de staging, forzar `status = ACTIVE` con `MarketingStaffAccount.accessRevokedAt` informado (y, por separado, eliminar la fila de staff): `POST /auth/login` por username → 401; `POST /auth/refresh` con un refresh token anterior → `USER_INACTIVE` y la sesión queda revocada; cualquier petición con un Bearer anterior → 401. Scanner, ADMIN, USER y los roles comerciales **no cambian** (repetir login, refresh y Bearer con cada uno).
- Diferido al QA visual: accesibilidad residual (foco en paneles inline, `<main>` anidado, colores no tokenizados).

## 0. Prerrequisitos
- [ ] Commit desplegado en staging = `git rev-parse HEAD` de `staging` (anotar SHA completo).
- [ ] Base de datos **de staging** (nunca producción), con copia/snapshot previo.
- [ ] Al menos 2 tenants activos y un ADMIN por tenant; un usuario USER; un SCANNER; un usuario comercial.
- [ ] SMTP y Redis operativos solo si se prueban campañas/emails (no necesarios para M1).

## 1. Historial de migraciones (solo lectura)
- [ ] `cd apps/api && npx prisma migrate status` → lista **117** migraciones locales (116 previas + 2) y marca como pendientes únicamente `20261202120000_marketing_role` y `20261202130000_marketing_staff_account` (y `20261128150000_auth_refresh_sessions` si staging aún no la tiene). Anotar cualquier migración «aplicada pero ausente» (la histórica `20260324103000_referrer_self_onboarding_fields` es conocida; **no** resolver con `migrate resolve` sin decisión).
- [ ] Versión de PostgreSQL de staging ≥ 12 (las migraciones agregan varios valores de enum en una transacción). Registrar la versión.

## 2. Aplicación controlada de migraciones
- [ ] Snapshot/backup verificable de la DB de staging.
- [ ] `npx prisma migrate deploy` (**nunca** `migrate dev`, `db push` ni `reset`) → aplica exactamente las 2 migraciones de Marketing (más las pendientes previas).
- [ ] `npx prisma migrate status` → «Database schema is up to date».
- [ ] Verificación SQL (solo lectura): el enum `Role` contiene `MARKETING`; `AuditAction` contiene `MARKETING_USER_CREATED/UPDATED/DEACTIVATED/ACTIVATED/PASSWORD_SET/DELETED` y `MARKETING_ACCESS_REVOKED`; existe la tabla `MarketingStaffAccount` con índice único en `userId`.
- [ ] Reiniciar API; `GET /health` responde 200.

## 3. Pruebas HTTP reales — autorización por rol
Para cada rol (sin token, USER, SCANNER, comercial, ADMIN de otro tenant, STAFF, ADMIN) ejecutar y anotar el código HTTP:

| Petición | Sin token | USER | SCANNER | Comercial | ADMIN otro tenant | STAFF | ADMIN |
|---|---|---|---|---|---|---|---|
| `GET /marketing/me` | 401 | 403 | 403 | 403 | 200 (su propio tenant) | 200 | 200 |
| `GET /admin/marketing-staff` | 401 | 403 | 403 | 403 | 200 (lista vacía de A) | 403 | 200 |
| `POST /admin/marketing-staff` | 401 | 403 | 403 | 403 | (crea en B) | 403 | 201 |
| `GET /admin/campaigns` | 401 | 403 | 403 | 403 | 200 (tenant B) | **403** | 200 |
| `GET /admin/users` | 401 | 403 | 403 | 403 | 200 (tenant B) | **403** | 200 |

- [ ] Matriz completa anotada; cualquier desvío es FAIL bloqueante.

## 4. Administración de cuentas Marketing (como ADMIN del tenant A)
- [ ] Alta con `generatePassword: true` → 201, respuesta incluye `generatedPassword` y cabecera `Cache-Control: no-store`; `GET` posterior **no** incluye contraseña.
- [ ] Alta con `password` de 11 caracteres → 400; de 12 → 201 (sin `generatedPassword` en la respuesta).
- [ ] Alta con campos extra (`role`, `tenantId`, `email`, `status`) → 400.
- [ ] Alta con username existente → 409; con username de otro tenant → 409 (unicidad global).
- [ ] `PATCH` nombre/apellido → 200; con `role` → 400.
- [ ] `POST /:id/suspend` → ACTIVE→SUSPENDED; repetir → 409. `POST /:id/reactivate` → ACTIVE.
- [ ] `POST /:id/password` (definida y generada) → sesiones previas del STAFF dejan de funcionar (401 en la siguiente petición).
- [ ] `POST /:id/revoke` con motivo → REVOKED; luego `reactivate`, `password`, `PATCH`, `suspend` → 409 (permanente); el rol en DB sigue siendo `MARKETING`.
- [ ] `DELETE /:id` → DELETED; `username` en DB = NULL; `passwordHash` = NULL; fila de `MarketingStaffAccount` conservada.
- [ ] Reutilizar el username eliminado → 201 con **ids nuevos**; el estado es ACTIVE, sin revocación heredada; la cuenta eliminada sigue DELETED.
- [ ] Con el ADMIN del tenant B: `GET/PATCH/suspend/revoke/password/DELETE` sobre cuentas del tenant A → **404**.
- [ ] Intentar `PATCH /admin/users/:id/role` con `MARKETING` → 400; sobre una cuenta MARKETING → 403; `DELETE /admin/users/:id` sobre MARKETING → 409 (bloqueada); borrado profundo → 403.
- [ ] `POST /auth/apply-role` con un email existente y `approve` de una aplicación sobre una cuenta MARKETING → rechazado.

## 5. Autenticación por username y sesiones
- [ ] `POST /auth/login` con `{ "email": "<username>", "password": … }` (sin `@`) → 200 y el usuario devuelto tiene `email: null`, `role: MARKETING`.
- [ ] Contraseña incorrecta → 401 genérico; 11+ intentos/min → 429.
- [ ] Cuenta suspendida / revocada / eliminada → login 401 («suspendida o inactiva»).
- [ ] Revocación real de sesión: con `TOKEN_STAFF` vigente, el ADMIN suspende/revoca/elimina/cambia la contraseña → la **siguiente** petición con ese token a `GET /marketing/me` da 401/403 (sin esperar el vencimiento).
- [ ] Refresh: tras revocar, `POST /auth/refresh` con el refresh token previo falla (no emite un access token nuevo).
- [ ] `POST /me/account/change-password` con STAFF → 403. No existe «olvidé mi contraseña» para staff.
- [ ] `POST /auth/google` con un email cualquiera no afecta a cuentas MARKETING (sin email).
- [ ] La cuenta personal del empleado (email) y la de staff (username) coexisten: registro público con su email → 201 sin tocar la cuenta de staff.

## 6. Separación staff / consumidor (con `TOKEN_STAFF`, todo debe ser 403)
- [ ] `GET/POST /me/cart*`, `/me/favorites*`, `/me/gastro-follows*`, `/me/producer-follows*`, `/me/expected-events*`, `/me/notifications*`, `/me/push-subscriptions*`, `/me/legal/*`, `/me/account`, `/me/preferences`, `/me/marketing-preferences`, `/me/tickets`, `/me/orders`, `/me/inbox`, `POST /me/reviews`.
- [ ] `POST /profiles/{producer,gastro,hotel,referrer}/apply` → 403 y **no** se crea perfil ni membership (verificar en DB).
- [ ] `POST /public/gastro-discounts/:id/claim`, `POST /public/activity-coupons/:id/claim`, `POST /events/:id/reviews` con `TOKEN_STAFF` → 403.
- [ ] `GET /me` (bootstrap) → 200 sin datos de consumidor.
- [ ] Campañas: el staff no aparece como destinatario (sin email ni opt-in) y no existe `UserMarketingPreference` para él (verificar en DB).

## 7. Regresión de compras y órdenes (`POST /public/orders`)
- [ ] Invitado con email nuevo → 201, orden sin `buyerUserId`.
- [ ] Invitado con el email de un usuario registrado → 201 y la orden queda vinculada **por email** (comportamiento previo).
- [ ] Invitado enviando el `buyerUserId` de otra persona en el body → la orden **no** se vincula a ese usuario.
- [ ] USER autenticado con su token → vinculada a su `id`; con `buyerUserId` de otro usuario → 400; con un email de comprador distinto al de su cuenta → 400 (regla previa).
- [ ] SCANNER y STAFF autenticados → 403.
- [ ] Pago DEMO de una orden de invitado y de usuario → emite tickets como antes (sin cambios en precios, Getnet ni emisión).
- [ ] Token inválido/vencido en la petición → 401 (el guard opcional no degrada a invitado) y la web finaliza la sesión una sola vez.

## 8. Web — renderizado, navegación y accesibilidad (navegador real; probar claro/oscuro si existe)
- [ ] `/marketing/login` (desktop y 400 px): campos, errores («Ingresá tu usuario interno (no un email)»), sin Google ni registro.
- [ ] Login de STAFF → `/marketing`: loader neutro sin datos, luego cabecera con nombre y rol, sidebar con grupos y «Próximamente» deshabilitado (no enfocable como enlace), sin métricas ni datos.
- [ ] Navbar de STAFF: sin carro, sin enlaces públicos, menú con solo «Portal Marketing» y «Cerrar sesión»; sin errores 403 en la consola de red por consultas `me/*`.
- [ ] STAFF visita `/me`, `/me/cart`, `/admin`, `/producer`: nunca ve contenido; `/me` redirige a `/marketing`; `/admin` redirige a su portal sin bucle.
- [ ] ADMIN: «Portal Marketing» en el nav de `/admin`, entra a `/marketing`, «← Volver a Administración» regresa; USER, SCANNER y comerciales en `/marketing` → redirigidos a su portal sin bucle.
- [ ] Sin sesión en `/marketing` → `/marketing/login?callbackUrl=%2Fmarketing`; tras iniciar sesión vuelve a `/marketing` (sin bucle, sin pasar por `/login`).
- [ ] Con sesión abierta, el ADMIN suspende/revoca al STAFF → al volver a la pestaña, el portal muestra «Sin acceso al portal de Marketing» (pantalla terminal, sin bucle) y «Cerrar sesión» lleva a `/marketing/login`.
- [ ] Sesión expirada → la web la cierra una sola vez (toast) y `/marketing` redirige a `/marketing/login`.
- [ ] `/admin/marketing-staff`: listar, filtros, crear (contraseña generada visible **una sola vez**, «Copiar», «Ya la guardé»; no reaparece al recargar ni queda en la URL), editar, contraseña, suspender, reactivar, revocar (con motivo), eliminar (confirmación `ELIMINAR`); botones coherentes con el estado.
- [ ] Teclado: Tab recorre cabecera → menú → contenido; foco visible; el botón «Menú» móvil expone `aria-expanded`; los elementos «Próximamente» tienen `aria-disabled`; los formularios tienen etiquetas; contraste suficiente.
- [ ] Responsive: 360, 400, 768 y 1280 px sin desbordes horizontales.
- [ ] Cierre de sesión de STAFF no deja datos de la cuenta anterior al iniciar otra sesión en el mismo navegador.

## 9. Integridad de auditoría (consulta de solo lectura sobre `AuditLog`)
- [ ] Existe un registro por cada operación de §4 con la acción esperada (`MARKETING_USER_CREATED/UPDATED/DEACTIVATED/ACTIVATED/PASSWORD_SET/DELETED`, `MARKETING_ACCESS_REVOKED`), `actorId` del ADMIN y `entityId` = id de la cuenta.
- [ ] Ningún registro (ni `before`/`after`/`metadata`) contiene contraseñas, hashes ni tokens: buscar la contraseña generada de §4 en `AuditLog` y en los logs de la API → 0 resultados.
- [ ] La alta registra `emailVerification = ADMIN_ENABLED_NOT_OWNERSHIP_PROOF`.
- [ ] Tras eliminar y reutilizar el username, los registros antiguos siguen apuntando al `entityId` de la cuenta eliminada y los nuevos al de la nueva.

## 10. Regresión general
- [ ] Ejecutar en staging los scripts de prueba que usan DB reales de M1 y previas, con credenciales de staging (`SMOKE_*`): `pnpm --filter api run test:v34-e32-auth-http`, `smoke:auth-register-role`, `smoke:v31-scanner-accounts` y `smoke:v31-scanner-scope`, y registrar PASS/FAIL.
- [ ] Login/registro/Google de consumidores, login de Scanner (app `apps/scanner`) y portales comerciales siguen funcionando.

## Cierre
Resultado global, SHA, fecha y operador; cualquier FAIL abre un hallazgo en `BACKLOG.md`. Hasta completar este checklist, M1 permanece **CERRADA EN DESARROLLO LOCAL — QA DE INTEGRACIÓN PENDIENTE**.
