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
  | 'MARKETING_SEGMENT_DELETED'
  | 'MARKETING_CAMPAIGN_CREATED'
  | 'MARKETING_CAMPAIGN_UPDATED'
  | 'MARKETING_CAMPAIGN_DUPLICATED'
  | 'MARKETING_CAMPAIGN_CONFIRMED'
  | 'MARKETING_CAMPAIGN_CONFIRMATION_INVALIDATED'
  | 'MARKETING_CAMPAIGN_CANCELLED'
  | 'MARKETING_CAMPAIGN_STOPPED'
  | 'MARKETING_CAMPAIGN_STARTED'
  | 'MARKETING_CAMPAIGN_COMPLETED'
  | 'MARKETING_CAMPAIGN_RESEND_REQUESTED'
  | 'MARKETING_TEMPLATE_CREATED'
  | 'MARKETING_TEMPLATE_UPDATED'
  | 'MARKETING_TEMPLATE_ARCHIVED'
  | 'MARKETING_SENDER_CREATED'
  | 'MARKETING_SENDER_UPDATED'
  | 'MARKETING_CONTACT_CREATED'
  | 'MARKETING_CONTACT_UPDATED'
  | 'MARKETING_CONTACT_IDENTITY_CHANGED'
  | 'MARKETING_IMPORT_VALIDATED'
  | 'MARKETING_IMPORT_COMPLETED'
  | 'MARKETING_IMPORT_EVIDENCE_REVIEWED'
  | 'MARKETING_CONFIRMATION_REQUESTED'
  | 'CONSENT_DOUBLE_OPT_IN_CONFIRMED';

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

  /** Actions of the engine itself (scheduler, worker): no human actor. Same rule: structured references only, never personal data. */
  async recordSystem(tenantId: string, entry: MarketingAuditEntry, tx?: Pick<Prisma.TransactionClient, 'auditLog'>): Promise<void> {
    const db = tx ?? this.prisma;
    await db.auditLog.create({
      data: { tenantId, actorId: 'SYSTEM', actorRole: 'SYSTEM', action: entry.action, entityType: entry.entityType, entityId: entry.entityId, metadata: entry.metadata },
    });
  }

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
