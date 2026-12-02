import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';

export type MarketingAuditAction =
  | 'MARKETING_CONTACT_VIEWED'
  | 'MARKETING_CONTACT_HISTORY_VIEWED'
  | 'MARKETING_RECIPIENTS_VIEWED'
  | 'MARKETING_SEGMENT_CREATED'
  | 'MARKETING_SEGMENT_UPDATED'
  | 'MARKETING_SEGMENT_DELETED';

export interface MarketingAuditEntry {
  action: MarketingAuditAction;
  entityType: string;
  entityId: string;
  /** Structured references only (ids, counts, filter KEY names). Never emails, phones, birth dates or search terms (D-MKT-35). */
  metadata: Prisma.InputJsonObject;
}

/**
 * M4 (D-MKT-35) — Audit of sensitive reads and of segment writes. Actor, tenant, action, resource and structured references only.
 * For reads, callers `await` it BEFORE returning data: if it throws, the request fails and nothing personal is delivered.
 * For segment writes, pass the transaction client so the write and its audit commit together.
 */
@Injectable()
export class MarketingAudit {
  constructor(private readonly prisma: PrismaService) {}

  async record(ctx: MarketingContext, entry: MarketingAuditEntry, tx?: Pick<Prisma.TransactionClient, 'auditLog'>): Promise<void> {
    const db = tx ?? this.prisma;
    await db.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        actorRole: ctx.role,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        metadata: entry.metadata,
      },
    });
  }
}
