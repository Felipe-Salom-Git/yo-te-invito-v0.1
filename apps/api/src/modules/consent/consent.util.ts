import { createHash } from 'node:crypto';
import type { ConsentErrorCode, ConsentEventFacts } from '@yo-te-invito/shared';

/**
 * M2.1 — Pure helpers of the consent services (no database).
 */

/** Domain error with a stable code. Never carries personal data in its message, only field names. */
export class ConsentDomainError extends Error {
  constructor(
    readonly code: ConsentErrorCode,
    message: string,
    readonly fields: readonly string[] = [],
  ) {
    super(message);
    this.name = 'ConsentDomainError';
  }
}

/** Roles that can never act as a consumer: no consent is granted from them and they are never commercial audience. */
export const CONSENT_EXCLUDED_ROLES: readonly string[] = ['MARKETING', 'SCANNER'];

/** sha-256 (hex) of the exact consent text; the database verifies the same value (CHECK). */
export function hashConsentText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Derived, deterministic idempotency key of an automatic event (e.g. invalidating a previous pending request). */
export function derivedRequestKey(prefix: string, requestKey: string): string {
  return `${prefix}-${createHash('sha256').update(requestKey).digest('hex').slice(0, 32)}`;
}

/** Row of the ledger -> facts used to derive the effective state. */
export function toFacts(row: {
  id: string;
  identityId: string;
  action: string;
  streamSeq: number;
  occurredAt: Date;
  subjectProof: string | null;
  textVersionId: string | null;
}): ConsentEventFacts {
  return {
    id: row.id,
    identityId: row.identityId,
    action: row.action as ConsentEventFacts['action'],
    streamSeq: row.streamSeq,
    occurredAt: row.occurredAt,
    subjectProof: row.subjectProof as ConsentEventFacts['subjectProof'],
    textVersionId: row.textVersionId,
  };
}

/** Minimal reader of users (a Prisma transaction client satisfies it). */
export interface UserReader {
  user: {
    findFirst(args: {
      where: { id: string; tenantId: string };
      select: { id: true; role: true; status: true; deletedAt: true };
    }): Promise<{ id: string; role: string; status: string; deletedAt: Date | null } | null>;
  };
}

/** Only an active ADMIN of the tenant may act as ADMIN. MARKETING (and every other role) is refused. */
export async function assertActiveAdmin(tx: UserReader, tenantId: string, actorUserId: string | null | undefined): Promise<void> {
  if (!actorUserId) throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'An ADMIN actor needs a user', ['actorUserId']);
  const user = await tx.user.findFirst({ where: { id: actorUserId, tenantId }, select: { id: true, role: true, status: true, deletedAt: true } });
  if (!user) throw new ConsentDomainError('ACTOR_TENANT_MISMATCH', 'The actor does not belong to the tenant');
  if (user.role !== 'ADMIN' || user.status !== 'ACTIVE' || user.deletedAt) {
    throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'Only an active ADMIN of the tenant can perform this action');
  }
}
