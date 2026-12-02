# M1-S1 — Rol MARKETING: preflight, schema y tipos

Fecha: 2026-12-02 · Rama: `staging` · Estado: **slice cerrado localmente; migración NO aplicada a ninguna DB.**

## Objetivo
Incorporar el rol interno `MARKETING` de forma aditiva (schema, migración, tipos shared/web) sin alterar los permisos de los roles existentes. Decisiones: `DECISIONS.md` D-MKT-5, D-MKT-6, D-MKT-7.

## Aprobaciones obtenidas
- Plan de schema/migración `20261202120000_marketing_role` (checkpoint aprobado por el usuario).
- Aprovisionamiento de credenciales: opción A (clave temporal + verificación de email existente).
- `pnpm install --offline --frozen-lockfile --config.confirmModulesPurge=false` (ver incidencia).

## Archivos
| Archivo | Cambio |
|---|---|
| `apps/api/prisma/schema.prisma` | `Role.MARKETING`; `AuditAction.MARKETING_USER_{CREATED,UPDATED,DEACTIVATED,ACTIVATED}` y `MARKETING_ACCESS_REVOKED` |
| `apps/api/prisma/migrations/20261202120000_marketing_role/migration.sql` | 6 `ALTER TYPE … ADD VALUE` (generado con `migrate diff`, sin DB) |
| `packages/shared/src/enums/role.ts` | `Role.MARKETING` |
| `apps/web/lib/admin/user-role-labels.ts` | etiqueta y `ASSIGNABLE_USER_ROLE_OPTIONS` (excluye MARKETING) |
| `apps/web/components/admin/users/AdminUserRoleSelect.tsx` | usuarios MARKETING muestran badge; el selector genérico no ofrece MARKETING |
| `docs/decisions/DECISIONS.md` | D-MKT-5..7 |

`adminRoleSchema` **no** incluye MARKETING: `PATCH /admin/users/:id/role` lo rechaza por Zod.

## Incidencia de entorno y resolución
- **Síntoma:** `prisma validate`, `generate`, builds y tests fallaban con `MODULE_NOT_FOUND`.
- **Causa:** los enlaces simbólicos de `node_modules` apuntaban a `Desktop/yo-te-invito-v0.1` (ubicación anterior); el repo se trasladó a `Desktop/Workspace/`.
- **Revisión previa:** los manifiestos del workspace no definen `preinstall/install/postinstall/prepare`; `.npmrc` no se leyó (denegado por regla). Los scripts de dependencias de terceros (nx, sharp, esbuild, msgpackr-extract, prisma, `@prisma/client`) no operan sobre DB ni servicios remotos.
- **Resolución:** el primer intento sin TTY no hizo nada (pnpm pidió confirmar la purga de `node_modules`); tras autorización adicional se ejecutó con `--config.confirmModulesPurge=false`: +632 paquetes, 629/632 reutilizados del almacén, 0 descargados, sin red.
- **Verificación:** enlaces de `prisma`, `@prisma/client` y `@yo-te-invito/shared` resuelven a `Desktop/Workspace/…`; `package.json`, `pnpm-lock.yaml`, almacén y stashes intactos.

## Validaciones (resultados reales)
| Comando | Resultado |
|---|---|
| `prisma validate` (apps/api) | PASS |
| `prisma migrate diff --from-schema-datamodel <HEAD> --to-schema-datamodel schema.prisma --script` | PASS; exactamente 6 `ADD VALUE` |
| `prisma generate` | PASS (v5.22.0) |
| `pnpm --filter shared/api/web/scanner run build` | PASS ×4 |
| `nx run shared:lint`, `api:lint`, `scanner:lint` | PASS |
| `nx run web:lint` | FAIL **preexistente**: único error `subcategoryRailThreshold.test.ts` (módulo `vitest` ausente); `tsc --noEmit` en web no muestra otros errores |
| Aplicación de la migración a una DB / tests con DB | **NO EJECUTADO** (sin autorización; pendiente) |

## Limitaciones y riesgos
- La migración no se aplicó; el Postgres local necesita `prisma migrate deploy` autorizado (no `migrate dev`: la migración fantasma local `20260324103000_referrer_self_onboarding_fields` produce drift).
- `ADD VALUE` no es reversible: rollback = forward-fix.
- Web `RoleSchema` en `lib/schemas/domain.ts` es una copia local ya desactualizada (sin `HOTEL_OWNER`); no se tocó.
- `updateRole` aún permite sacar a un MARKETING de su rol: se bloquea en S3 con endpoints dedicados.
