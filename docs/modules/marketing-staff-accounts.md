# Módulo `admin-marketing-staff` — cuentas de staff MARKETING (M1-S3)

Ruta API: `apps/api/src/modules/admin-marketing-staff/` · Web: `apps/web/components/admin/marketing-staff/`, `/admin/marketing-staff`, `/marketing/login`. Decisiones: `D-MKT-8`, `D-MKT-9`, `D-MKT-10` ([`DECISIONS.md`](../decisions/DECISIONS.md) §7). Contrato: `packages/shared/src/schemas/marketing-staff.ts`.

## Propósito
Gestión **solo ADMIN** de cuentas de staff interno de Marketing, independientes de la cuenta personal del empleado: identificación por `username` propio, `email` null, contraseña administrada por ADMIN, sin funciones de consumidor.

## Endpoints (`/admin/marketing-staff`, `@RequireRole(ADMIN)` a nivel de clase)
| Método y ruta | Efecto |
|---|---|
| `GET /` | Lista paginada del tenant del ADMIN (filtro `q` y `state`). |
| `POST /` | Crea una cuenta **nueva** (`username`, nombre, apellido; `password` ≥ 12 **o** `generatePassword`). `Cache-Control: no-store`. |
| `GET /:userId` · `PATCH /:userId` | Consulta · edita nombre y apellido (el username no cambia). |
| `POST /:userId/suspend` · `/reactivate` | ACTIVA → SUSPENDIDA (cierra sesiones) · SUSPENDIDA → ACTIVA. |
| `POST /:userId/revoke` | Revocación **permanente** con motivo opcional; no cambia el rol. |
| `POST /:userId/password` | ADMIN define o genera una contraseña nueva; cierra sesiones. `no-store`. |
| `DELETE /:userId` | Borrado lógico permanente; libera el username. |

Todos los bodies/params/query validan con Zod (`.strict()`: no admiten `role`, `tenantId`, `email` ni `status`).

## Reglas
- **Tenant:** solo el del ADMIN autenticado (`@CurrentUser`); un objetivo de otro tenant responde 404.
- **Solo cuentas nuevas:** nunca se convierte un usuario existente en MARKETING; los endpoints solo operan sobre usuarios con rol MARKETING y fila `MarketingStaffAccount`.
- **Estados** (`deriveMarketingStaffAccessState`): DELETED > REVOKED > ACTIVE/SUSPENDED. REVOCADA y ELIMINADA no admiten reactivación, edición ni cambio de contraseña (409).
- **Credenciales:** solo hash scrypt; la contraseña generada (`randomBytes(18)` base64url) se devuelve una vez y nunca se guarda, registra ni audita; no hay recuperación autónoma ni cambio propio (`/me/account/change-password` → 403).
- **Habilitación administrativa:** se crea con `emailVerified = now()` para poder iniciar sesión sin SMTP; queda registrada en `adminEnabledAt/By` y en la auditoría (`emailVerification: ADMIN_ENABLED_NOT_OWNERSHIP_PROOF`). **No** prueba la titularidad de ningún email (la cuenta no tiene).
- **Reutilización de username:** el borrado deja `username = null`; una cuenta nueva con el mismo nombre recibe ids propios y no hereda estado ni vínculos de la eliminada. La unicidad global del username incluye filas borradas, por eso el alta consulta sin filtrar por `deletedAt`.
- **Auditoría** (`AuditLog`, sin secretos): `MARKETING_USER_CREATED/UPDATED/DEACTIVATED/ACTIVATED/PASSWORD_SET/DELETED`, `MARKETING_ACCESS_REVOKED`.
- **Vías genéricas cerradas:** `PATCH /admin/users/:id/role`, `DELETE /admin/users/:id` y el borrado profundo rechazan cuentas MARKETING.

## Acceso del staff
`/marketing/login` (usuario + contraseña; rechaza identificadores con `@`). Tras iniciar sesión se redirige a `/marketing` (portal: M1-S4). `MarketingGuard` deniega a MARKETING sin fila de staff, suspendido, revocado o de otro tenant.

## Pruebas
`test:marketing-staff-admin`, `test:marketing-consumer-separation`, `test:marketing-access` — unitarias (mocks / Prisma en memoria). Integración con PostgreSQL y HTTP: pendiente (ver [`../audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md`](../audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md)).
