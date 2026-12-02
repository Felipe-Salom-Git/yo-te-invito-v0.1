import { Prisma, type AuditAction } from '@prisma/client';

/**
 * M1.1-S3 — Transactional audit writer for staff-account operations.
 * Escritor de auditoría transaccional para operaciones de cuentas de staff.
 *
 * The audit row is created with the SAME transaction client as the state change, so both commit or both roll back:
 * a failing audit write can no longer leave a completed operation (and a lost generated password) behind a 500.
 * `AuditService` is intentionally NOT modified (it writes through its own connection, outside any transaction).
 * El registro se crea con el mismo cliente de transacción: o se confirma todo o se revierte todo.
 */

/** Keys that must never appear in an audit payload (credentials). Compared case-insensitively. */
const FORBIDDEN_AUDIT_KEYS = new Set([
  'password',
  'generatedpassword',
  'newpassword',
  'currentpassword',
  'passwordhash',
  'hash',
  'token',
  'accesstoken',
  'refreshtoken',
  'secret',
]);

/** Throws if a credential-like key is present anywhere in the payload (programming error, never user input). */
export function assertNoCredentialKeys(value: unknown, path = 'audit'): void {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    value.forEach((item, i) => assertNoCredentialKeys(item, `${path}[${i}]`));
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_AUDIT_KEYS.has(key.toLowerCase())) {
      throw new Error(`Audit payload must not contain credential field "${key}" (${path})`);
    }
    assertNoCredentialKeys(child, `${path}.${key}`);
  }
}

export type StaffAuditEntry = {
  tenantId: string;
  actor: { id: string; role: string };
  action: AuditAction;
  entityId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
};

export async function writeStaffAudit(
  tx: Pick<Prisma.TransactionClient, 'auditLog'>,
  entry: StaffAuditEntry,
): Promise<void> {
  assertNoCredentialKeys(entry.before, 'before');
  assertNoCredentialKeys(entry.after, 'after');
  assertNoCredentialKeys(entry.metadata, 'metadata');
  await tx.auditLog.create({
    data: {
      tenantId: entry.tenantId,
      actorId: entry.actor.id,
      actorRole: entry.actor.role,
      action: entry.action,
      entityType: 'MarketingStaffAccount',
      entityId: entry.entityId,
      before: entry.before != null ? (entry.before as object) : Prisma.JsonNull,
      after: entry.after != null ? (entry.after as object) : Prisma.JsonNull,
      metadata: entry.metadata != null ? (entry.metadata as object) : Prisma.JsonNull,
    },
  });
}
