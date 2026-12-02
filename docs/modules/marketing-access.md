# Módulo `marketing` — acceso al área de Marketing (M1-S2, actualizado en M1-S3)

Ruta: `apps/api/src/modules/marketing/`. Decisiones: `D-MKT-5`, `D-MKT-6`, `D-MKT-8` ([`DECISIONS.md`](../decisions/DECISIONS.md) §7).

## Propósito
Área interna de Yo Te Invito para el staff `MARKETING` y, dentro de su tenant, el `ADMIN`. Hoy solo expone `GET /marketing/me`; **no** hay acceso a campañas ni contactos (los endpoints existentes de campañas siguen siendo ADMIN-only).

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
- `RolesGuard`, `auth/` y `common/guards/` no se modifican. Todo endpoint de Marketing **debe** declarar `@UseGuards(JwtOrDevAuthGuard, MarketingGuard)` (un test lo verifica por controller).

## Matriz de permisos (actualizada en M1-S3)
`✔` permitido · `✘` denegado. Solo lo verificado por pruebas unitarias con mocks; la verificación HTTP/PostgreSQL está **NO EJECUTADA**.

| Rol | `GET /marketing/me` | Gestión de cuentas MARKETING (M1-S3, pendiente) | Campañas existentes (`/admin/campaigns`) | Cambiar su propia contraseña (`/me/account/change-password`) |
|---|---|---|---|---|
| ADMIN (mismo tenant) | ✔ | ✔ (solo ADMIN) | ✔ (sin cambios) | ✔ |
| MARKETING | ✔ | ✘ | ✘ (no ampliado) | **✘ 403** |
| PRODUCER_OWNER / PRODUCER_STAFF | ✘ | ✘ | ✘ | ✔ |
| GASTRO_OWNER / HOTEL_OWNER / REFERRER | ✘ | ✘ | ✘ | ✔ |
| SCANNER | ✘ | ✘ | ✘ | ✔ (sin cambios) |
| USER | ✘ | ✘ | ✘ | ✔ |
| ADMIN de **otro** tenant | ✘ (401) | ✘ | ✘ | — |
| Cualquiera con cuenta suspendida, borrada o tenant inactivo | ✘ | ✘ | ✘ | — |

## Administración genérica (no puede saltarse a los endpoints dedicados)
- `PATCH /admin/users/:id/role` rechaza `MARKETING` por Zod y en el servicio, y no modifica una cuenta MARKETING.
- `AdminApplicationsService.approve` no pisa una cuenta MARKETING (409).
- El listado `GET /admin/users` **sí** puede filtrar por `MARKETING`.
- Una cuenta MARKETING no tiene email: no coincide con `apply-role`, registro ni Google (todos buscan por email).

## Pruebas
`pnpm --filter api run test:marketing-access` — **unitarias con mocks, sin DB ni HTTP**. Integración pendiente: ver `audits/M1_S2_MARKETING_GUARD.md` y `audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md`.
