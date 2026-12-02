# Módulo `marketing` — acceso al área de Marketing (M1-S2, actualizado en M1-S3)

Ruta: `apps/api/src/modules/marketing/`. Decisiones: `D-MKT-5`, `D-MKT-6`, `D-MKT-8` ([`DECISIONS.md`](../decisions/DECISIONS.md) §7).

## Propósito
Área interna de Yo Te Invito para el staff `MARKETING` y, dentro de su tenant, el `ADMIN`. Hoy solo expone `GET /marketing/me` (la gestión de cuentas está en [`marketing-staff-accounts.md`](./marketing-staff-accounts.md)); **no** hay acceso a campañas ni contactos (los endpoints existentes de campañas siguen siendo ADMIN-only).

## Piezas
| Archivo | Responsabilidad |
|---|---|
| `marketing-access.util.ts` | Evaluación **pura** de acceso (identidad del request + fila fresca de DB). Sin Nest ni Prisma: testeable. |
| `marketing.guard.ts` | `MarketingGuard`: debe ir **después** de `JwtOrDevAuthGuard`. Relee `User` (rol, estado, tenant) en PostgreSQL y fija `request.marketingContext` inmutable. |
| `marketing-context.decorator.ts` | `@CurrentMarketingContext()`: lee el contexto del guard; falla cerrado (403) si el guard no corrió. |
| `marketing-me.controller.ts` | `GET /marketing/me` → contrato `marketingMeResponseSchema` (`packages/shared/src/schemas/marketing.ts`). |
| `marketing.module.ts` | Registrado en `app.module.ts`; importa `AuthModule`. |

## Reglas de autorización
- **Denegación por defecto:** sin identidad → 401; rol distinto de `MARKETING`/`ADMIN` → 403; usuario inexistente, borrado o de otro tenant → 401; rol cambiado/revocado, cuenta no `ACTIVE` o tenant inactivo → 403.
- **Tenant confiable:** el tenant sale solo de la fila de DB del usuario autenticado. El guard no lee `body`, `query`, `params` ni `headers`.
- **Revocación:** `JwtOrDevAuthGuard` recarga rol/estado/sesión de DB en cada request (`sessionsRevokedAt`, `AuthSession.revokedAt`); `MarketingGuard` vuelve a verificar rol y estado. Un cambio de rol o suspensión surte efecto en la **siguiente request**.
- **Defensa en profundidad (M1.1-S4):** login, `refreshSession`, la validación de Bearer y la cabecera de desarrollo **también** deniegan a una cuenta MARKETING revocada, sin registro de staff o inconsistente (`auth/auth-staff-access.util.ts`), sin depender de `MarketingGuard`.
- `RolesGuard` no se modifica. (Cambios acotados y autorizados en M1-S3: `auth.service.ts` — `applyRole` y Google — y el guard nuevo `common/guards/not-staff-account.guard.ts`.) Todo endpoint de Marketing **debe** declarar `@UseGuards(JwtOrDevAuthGuard, MarketingGuard)` (un test lo verifica por controller).

## Matriz de permisos (final de M1-S3)
`✔` permitido · `✘` denegado. Verificado solo con pruebas unitarias (mocks / Prisma en memoria); la verificación HTTP/PostgreSQL está **NO EJECUTADA**.

| Rol | `GET /marketing/me` | Gestión de staff (`/admin/marketing-staff`) | Campañas existentes (`/admin/campaigns`) | Cambiar su contraseña (`/me/account/change-password`) | Funciones de consumidor (`me/*`, reclamos, reseñas, perfiles) | Comprar (`POST /public/orders`) |
|---|---|---|---|---|---|---|
| ADMIN (mismo tenant) | ✔ | ✔ (solo ADMIN) | ✔ (sin cambios) | ✔ | ✔ (sin cambios) | ✔ |
| MARKETING (activa) | ✔ | ✘ | ✘ (no ampliado) | **✘ 403** | **✘ 403** | **✘ 403** |
| MARKETING suspendida / revocada / eliminada / sin fila de staff | ✘ | ✘ | ✘ | ✘ | ✘ | ✘ |
| PRODUCER_OWNER / PRODUCER_STAFF | ✘ | ✘ | ✘ | ✔ | ✔ | ✔ |
| GASTRO_OWNER / HOTEL_OWNER / REFERRER | ✘ | ✘ | ✘ | ✔ | ✔ | ✔ |
| SCANNER | ✘ | ✘ | ✘ | ✔ (sin cambios) | ✔ (sin cambios) | **✘ 403** (nuevo) |
| USER | ✘ | ✘ | ✘ | ✔ | ✔ | ✔ |
| Invitado (sin sesión) | ✘ (401) | ✘ (401) | ✘ (401) | — | claims y compras públicas ✔ | ✔ (identidad no suplantable) |
| ADMIN de **otro** tenant | ✘ (401) | ✘ (404 sobre cuentas ajenas) | ✘ | — | — | — |

**Actualización M1.1:** además, MARKETING recibe 403 en la subida de imagen de perfil personal (`uploads`, scope `user`) y en `POST /geo/resolve-address`; sus visitas autenticadas no cuentan en las métricas comerciales; y la web no emite consultas `me/*` para su sesión. Matriz completa y vigente: [`../audits/M1_CIERRE.md`](../audits/M1_CIERRE.md) §5.

## Administración genérica (no puede saltarse a los endpoints dedicados)
- `PATCH /admin/users/:id/role` rechaza `MARKETING` por Zod y en el servicio, y no modifica una cuenta MARKETING.
- `AdminApplicationsService.approve` no pisa una cuenta MARKETING (409).
- El listado `GET /admin/users` **sí** puede filtrar por `MARKETING`.
- Una cuenta MARKETING no tiene email: no coincide con `apply-role`, registro ni Google (todos buscan por email).

## Pruebas
`pnpm --filter api run test:marketing-access` — **unitarias con mocks, sin DB ni HTTP**. Integración pendiente: ver `audits/M1_S2_MARKETING_GUARD.md` y `audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md`.
