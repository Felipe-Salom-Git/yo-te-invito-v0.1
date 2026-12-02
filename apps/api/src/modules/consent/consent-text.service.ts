import { Injectable } from '@nestjs/common';
import { COMMERCIAL_PROMOTIONS_PURPOSE, CONSENT_CHANNELS } from '@yo-te-invito/shared';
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
