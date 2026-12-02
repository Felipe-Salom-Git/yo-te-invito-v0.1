import { Injectable } from '@nestjs/common';
import { COMMERCIAL_PROMOTIONS_PURPOSE, CONSENT_CHANNELS, type ConsentChannel } from '@yo-te-invito/shared';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { isRetryable } from '../contacts/contacts.util';
import { ConsentDomainError, assertActiveAdmin, hashConsentText } from './consent.util';

const registerTextVersionSchema = z
  .object({
    tenantId: z.string().min(1).max(64),
    channel: z.enum(CONSENT_CHANNELS),
    purpose: z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/).default(COMMERCIAL_PROMOTIONS_PURPOSE),
    /** The exact wording shown to the holder. It is stored as is and can never be edited (D-MKT-21). */
    text: z.string().max(4000).refine((v) => v.trim() !== ''),
    actorUserId: z.string().min(1).max(64),
  })
  .strict();

/**
 * M2.1-S3 — Registers a NEW immutable consent text version (exact text + sha-256). INTERNAL service, ADMIN only.
 * A previously accepted text can never change: a new wording is always a new version.
 */
@Injectable()
export class ConsentTextService {
  constructor(private readonly prisma: PrismaService) {}

  /** ADMIN read: every published version of a channel/purpose (newest first) and which one is in force (the latest). */
  async list(tenantId: string, actorUserId: string, channel: ConsentChannel = 'EMAIL', purpose: string = COMMERCIAL_PROMOTIONS_PURPOSE) {
    await assertActiveAdmin(this.prisma, tenantId, actorUserId);
    const rows = await this.prisma.consentTextVersion.findMany({ where: { tenantId, channel, purpose } });
    const sorted = [...rows].sort((a, b) => b.version - a.version);
    return sorted.map((r, index) => ({
      id: r.id,
      version: r.version,
      channel: r.channel,
      purpose: r.purpose,
      text: r.text,
      contentHash: r.contentHash,
      publishedAt: r.createdAt.toISOString(),
      current: index === 0,
    }));
  }

  async register(raw: unknown): Promise<{ id: string; version: number; contentHash: string }> {
    const parsed = registerTextVersionSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ConsentDomainError('INVALID_INPUT', 'Invalid consent text', [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? 'input')))]);
    }
    const input = parsed.data;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const tenant = await tx.tenant.findFirst({ where: { id: input.tenantId, isActive: true, deletedAt: null }, select: { id: true } });
          if (!tenant) throw new ConsentDomainError('TENANT_NOT_FOUND', 'Tenant not found or inactive');
          await assertActiveAdmin(tx, input.tenantId, input.actorUserId);
          const existing = await tx.consentTextVersion.findMany({
            where: { tenantId: input.tenantId, channel: input.channel, purpose: input.purpose },
            select: { version: true },
          });
          const version = existing.reduce((max, r) => Math.max(max, r.version), 0) + 1;
          const created = await tx.consentTextVersion.create({
            data: { tenantId: input.tenantId, channel: input.channel, purpose: input.purpose, version, text: input.text, contentHash: hashConsentText(input.text) },
          });
          // M3 (D-MKT-29): the publication is audited in the SAME transaction; a failed audit rolls the version back.
          // Only references are stored (version, channel, purpose and the integrity hash): not the text.
          await tx.auditLog.create({
            data: {
              tenantId: input.tenantId,
              actorId: input.actorUserId,
              actorRole: 'ADMIN',
              action: 'CONSENT_TEXT_PUBLISHED',
              entityType: 'ConsentTextVersion',
              entityId: created.id,
              metadata: { channel: input.channel, purpose: input.purpose, version: created.version, contentHash: created.contentHash },
            },
          });
          return { id: created.id, version: created.version, contentHash: created.contentHash };
        });
      } catch (error) {
        if (isRetryable(error) && attempt < 3) continue;
        if (isRetryable(error)) throw new ConsentDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent registration did not settle');
        throw error;
      }
    }
    throw new ConsentDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent registration did not settle');
  }
}
