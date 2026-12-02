# M1-S2 — Autorización backend: MarketingGuard y revocación

Fecha: 2026-12-02 · Rama: `staging` · Estado: **slice cerrado localmente (solo pruebas unitarias con mocks); sin integración con PostgreSQL.**
Documentación del módulo: [`../modules/marketing-access.md`](../modules/marketing-access.md).

## Restricciones respetadas
- Migración `20261202120000_marketing_role` **no aplicada** a ninguna DB (sin `migrate deploy/dev/reset/resolve`, `db push`). Migración histórica ausente: no tocada.
- `RolesGuard`, `apps/api/src/auth/` y `apps/api/src/common/guards/` **sin cambios** (verificado con `git diff --name-only`).
- Sin acceso a campañas ni contactos para MARKETING. Sin push ni deploy.

## Cambios
| Archivo | Cambio |
|---|---|
| `apps/api/src/modules/marketing/*` (5 archivos) | `MarketingGuard`, utilidad pura de acceso, decorador de contexto, `GET /marketing/me`, módulo |
| `apps/api/src/app.module.ts` | registra `MarketingModule` |
| `packages/shared/src/schemas/marketing.ts`, `index.ts` | contrato `marketingMeResponseSchema` |
| `packages/shared/src/schemas/admin-users.ts` | el listado puede **filtrar** por MARKETING; el cambio de rol sigue sin aceptarlo |
| `apps/api/src/modules/admin/admin-users.service.ts` | `updateRole` rechaza asignar o modificar MARKETING |
| `apps/api/src/modules/admin/admin-applications.service.ts` | `approve` no pisa una cuenta MARKETING (409) |
| `apps/api/scripts/test-marketing-access.util.ts`, `package.json` | `test:marketing-access` |
| `docs/modules/marketing-access.md`, `docs/dev/SCRIPTS.md`, `docs/audits/INDEX.md`, handoff | documentación |

## Hallazgo de seguridad (corregido)
`AdminApplicationsService.approve` hacía `user.update({ role: app.role })` sobre un usuario existente sin excluir MARKETING: un email de una cuenta MARKETING en una solicitud pública `apply-role` aprobada por ADMIN habría reemplazado el rol **sin auditoría**. Ahora devuelve 409. El `applyRole` público (`auth/auth.service.ts`) no se tocó por estar bajo `auth/`; queda como mejora opcional para una etapa con checkpoint.

## Decisión de diseño
**Actualizado en M1-S3 (D-MKT-8):** `MarketingGuard` admite MARKETING **y** ADMIN (de su tenant); la matriz vigente está en [`../modules/marketing-access.md`](../modules/marketing-access.md). En S2 se había implementado como exclusivo de MARKETING.

## Pruebas — unitarias (mocks) vs. integración
| Prueba | Tipo | Resultado |
|---|---|---|
| `test:marketing-access` (61 aserciones): matriz de los 9 roles, denegación por defecto, tenant solo de DB, cross-tenant, desactivación/revocación (rol, estado, soft delete, tenant), sesión revocada/`sessionsRevokedAt`/expirada vía `verifyBearerAndLoadActiveUser`, cableado de guards, contrato de `/marketing/me`, endurecimiento de `updateRole` y de aprobación de solicitudes | **UNITARIA** (fake Prisma + `JwtService` real) | **PASS** |
| Regresión sin DB: `test:v34-e32-auth-unit` (92), `test:marketing-preferences` (32), `test:admin-campaign-domain` (29) | UNITARIA | **PASS** |
| `pnpm --filter shared/api/web/scanner run build` | build | **PASS** ×4 |
| `nx run shared:lint`, `api:lint`, `scanner:lint` | typecheck | **PASS** |
| `web` `tsc --noEmit` | typecheck | FAIL **preexistente** (único error: módulo `vitest` en `subcategoryRailThreshold.test.ts`), sin corregir por instrucción |
| HTTP real `GET /marketing/me` con cada rol (200/401/403) | **INTEGRACIÓN** | **NO EJECUTADA** — requiere PostgreSQL con la migración aplicada |
| Revocación real de sesión y de rol con tokens emitidos por `/auth/login` | **INTEGRACIÓN** | **NO EJECUTADA** — ídem |
| Aislamiento cruzado entre tenants con datos reales | **INTEGRACIÓN** | **NO EJECUTADA** — ídem |
| Enum `MARKETING` aceptado por PostgreSQL / aplicación de la migración | **INTEGRACIÓN** | **NO EJECUTADA** — sin autorización para aplicar |

**Bloqueo específico:** todo lo anterior marcado NO EJECUTADA depende de una base PostgreSQL con `20261202120000_marketing_role` aplicada (VPS staging pendiente). No se simuló ningún resultado.

## Riesgos y límites
- La unitaria usa un Prisma falso que replica los filtros `where` usados; una divergencia con PostgreSQL real solo la detectará la integración.
- `RolesGuard` sigue siendo fail-open sin metadata (hallazgo M0): se mitiga en Marketing con guard propio; el cambio global queda pendiente de aprobación.
- `MarketingGuard` añade una lectura de DB por request (además de la de `JwtOrDevAuthGuard`); aceptable para un portal interno.
- `web:lint` sigue fallando por el error de `vitest` preexistente.

## Plan de aprovisionamiento de credenciales para M1-S3 (opción A aprobada; **sin implementar**)
Se presenta para tu aprobación antes de tocar nada sensible. No requiere cambios en `auth/` ni columnas nuevas.

1. **Endpoints (solo ADMIN, `@UseGuards(JwtOrDevAuthGuard, RolesGuard)` + `@RequireRole(Role.ADMIN)`), módulo nuevo `modules/admin-marketing-users/`** (para no inflar `admin-users.service.ts`, 517 líneas): `GET /admin/marketing-users`, `POST /admin/marketing-users`, `PATCH /admin/marketing-users/:id` (nombre, apellido, teléfono), `POST …/:id/deactivate`, `POST …/:id/activate`, `POST …/:id/revoke`, `POST …/:id/reset-credentials`. Todos validan params/body/query con Zod.
2. **Tenant:** exclusivamente `@CurrentUser().tenantId`; todas las consultas filtran por ese tenant (otro tenant → 404). Se ignora cualquier `tenantId` del cliente.
3. **Alta (`POST`):** crea solo **cuentas nuevas** (email no existente en el tenant → si existe, 409; nunca reemplaza roles, memberships ni permisos). Email normalizado (`trim().toLowerCase()`).
4. **Clave temporal:** `crypto.randomBytes(18).toString('base64url')` (24 caracteres, generada en servidor); solo se guarda el hash (mismo scrypt que usa el login). Se devuelve **una única vez** en la respuesta de alta o de `reset-credentials`, con `Cache-Control: no-store`; **no** se registra en logs ni en `AuditLog` y no se puede recuperar. Sin claves fijas, compartidas ni hardcodeadas.
5. **Verificación de email:** la cuenta nace con `emailVerified = null`; el usuario verifica con el flujo actual (`/auth/resend-verification-email` + `/auth/verify-email`). No se reutiliza el bypass de Scanner ni el del usuario maestro. Dependencia: SMTP operativo (NO EJECUTADO hasta el VPS staging).
6. **Entrega de la clave:** fuera de banda por el ADMIN (responsabilidad operativa documentada en la UI). Limitación asumida (D-MKT-6): sin cambio de clave forzado; el usuario puede cambiarla con `POST /me/account/change-password`. Mejora futura: `passwordChangeRequiredAt` o invitación por token.
7. **Desactivar / activar:** `status` SUSPENDED/ACTIVE + `sessionsRevokedAt = now()` al desactivar (invalida sesiones existentes en la siguiente request). **Revocar:** `role → USER` + `sessionsRevokedAt = now()`, conservando la cuenta como usuario común; solo si el usuario es MARKETING. Ambas operaciones dentro de una transacción con su auditoría.
8. **Auditoría** (`AuditService`, acciones ya migradas): `MARKETING_USER_CREATED/UPDATED/DEACTIVATED/ACTIVATED`, `MARKETING_ACCESS_REVOKED`; `actorId`, `entityId`, `before/after` sin datos secretos (nunca clave ni hash).
9. **Protecciones:** el ADMIN no puede operar sobre cuentas que no sean MARKETING en estos endpoints ni sobre la cuenta maestra; el registro público y `apply-role` no producen MARKETING; sin borrado físico.
10. **Pruebas S3:** unitarias con fake Prisma (alta, no-colisión de email, clave de un solo uso, hash en lugar de texto, tenant cruzado → 404, desactivar/revocar/auditar, no tocar roles comerciales); integración NO EJECUTADA hasta tener PostgreSQL migrada.

**Decisiones que necesito antes de S3:**
(a) ¿Solo cuentas nuevas, o también «asignar MARKETING» a un usuario existente? Recomiendo **solo nuevas** en M1 (evita pisar roles o memberships).
(b) ¿Mantener obligatoria la verificación de email, con su dependencia de SMTP? Recomiendo **sí**.
(c) ¿Incluir `reset-credentials` (regenerar clave) en M1-S3? Recomiendo **sí**.
(d) ¿Revocar = volver a `USER`, o dejar la cuenta suspendida? Recomiendo **`USER` + sesiones invalidadas**.
