# Módulo `marketing` — acceso del rol MARKETING (M1-S2)

Ruta: `apps/api/src/modules/marketing/`. Decisiones: `D-MKT-5`, `D-MKT-6` ([`DECISIONS.md`](../decisions/DECISIONS.md) §7).

## Propósito
Área interna de Yo Te Invito exclusiva del rol `MARKETING`. En M1-S2 solo expone `GET /marketing/me`; **no** hay acceso a campañas ni contactos (los endpoints existentes de campañas siguen siendo ADMIN-only).

## Piezas
| Archivo | Responsabilidad |
|---|---|
| `marketing-access.util.ts` | Evaluación **pura** de acceso (identidad del request + fila fresca de DB). Sin Nest ni Prisma: testeable. |
| `marketing.guard.ts` | `MarketingGuard`: debe ir **después** de `JwtOrDevAuthGuard`. Relee `User` (rol, estado, tenant) en PostgreSQL y fija `request.marketingContext` inmutable. |
| `marketing-context.decorator.ts` | `@CurrentMarketingContext()`: lee el contexto del guard; falla cerrado (403) si el guard no corrió. |
| `marketing-me.controller.ts` | `GET /marketing/me` → contrato `marketingMeResponseSchema` (`packages/shared/src/schemas/marketing.ts`). |
| `marketing.module.ts` | Registrado en `app.module.ts`; importa `AuthModule`. |

## Reglas de autorización
- **Denegación por defecto:** sin identidad → 401; cualquier rol distinto de `MARKETING` (incluido `ADMIN`) → 403; usuario inexistente, borrado o de otro tenant → 401; rol cambiado/revocado, cuenta no `ACTIVE` o tenant inactivo → 403.
- **Tenant confiable:** el tenant sale solo de la fila de DB del usuario autenticado. El guard no lee `body`, `query`, `params` ni `headers`.
- **Revocación:** `JwtOrDevAuthGuard` ya recarga rol/estado/sesión de DB en cada request (`sessionsRevokedAt`, `AuthSession.revokedAt`); `MarketingGuard` vuelve a verificar rol y estado. Cambiar el rol o suspender la cuenta surte efecto en la **siguiente request**, sin esperar al vencimiento del JWT.
- **Fuera de alcance de M1-S2:** `RolesGuard`, `auth/` y `common/guards/` no se modifican. Todo endpoint nuevo de Marketing **debe** declarar `@UseGuards(JwtOrDevAuthGuard, MarketingGuard)` (un test verifica que cada controller de `MarketingModule` lo haga).

## Administración genérica (no puede saltarse a los endpoints dedicados)
- `PATCH /admin/users/:id/role` rechaza `MARKETING` por Zod (`adminRoleSchema` no lo incluye) y el servicio lo rechaza otra vez (defensa en profundidad); tampoco modifica una cuenta que ya es `MARKETING`.
- `AdminApplicationsService.approve` no pisa una cuenta `MARKETING` con un rol comercial (409).
- El listado `GET /admin/users` **sí** puede filtrar por `MARKETING` (`adminUsersListQuerySchema`).
- Registro público: el rol sale de `profileType`/`mapSignupProfileTypeToRole`, que no produce `MARKETING`.

## Pruebas
`pnpm --filter api run test:marketing-access` — **unitarias con mocks, sin DB ni HTTP**. Las pruebas de integración (HTTP + PostgreSQL migrada) están pendientes: ver `audits/M1_S2_MARKETING_GUARD.md`.
