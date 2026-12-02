-- M1-S1: internal MARKETING role and its audit actions.
-- Additive only: no table changes, no backfill. Existing roles are untouched.
-- Rol interno MARKETING y sus acciones de auditoría. Solo aditiva: sin cambios de tablas ni backfill.
-- Rollback = forward-fix (an enum value cannot be dropped safely / un valor de enum no se elimina de forma segura).

-- AlterEnum
ALTER TYPE "Role" ADD VALUE 'MARKETING';

-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_DEACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_ACTIVATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_ACCESS_REVOKED';
