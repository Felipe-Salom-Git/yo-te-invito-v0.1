import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ErrorCode,
  canSendWhatsAppCampaign,
  getWhatsAppCampaignChannelStatus,
  maskEmailHint,
  type AdminCampaignContentType,
  type AdminCampaignDeliveriesQuery,
  type AdminCampaignsListQuery,
  type CreateAdminCampaignBody,
  type UpdateAdminCampaignBody,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { legacyEngineRetired } from './legacy-engine.util';

/**
 * HISTORY of the legacy admin campaigns (read only). M5.1 (D-MKT-54): creating, editing, previewing for a send, sending, cancelling,
 * archiving and deleting are RETIRED (410 `LEGACY_ENGINE_RETIRED`); the campaigns and deliveries already recorded stay readable.
 */
@Injectable()
export class AdminCampaignsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string, query: AdminCampaignsListQuery) {
    const where: Prisma.AdminCampaignWhereInput = {
      tenantId,
      archivedAt: query.status ? undefined : null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.channel ? { channel: query.channel } : {}),
    };
    const skip = (query.page - 1) * query.pageSize;
    const [total, rows] = await Promise.all([
      this.prisma.adminCampaign.count({ where }),
      this.prisma.adminCampaign.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.pageSize,
      }),
    ]);
    return { total, page: query.page, pageSize: query.pageSize, data: rows.map((r) => this.summary(r)) };
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async listContentPicker(_tenantId: string, _contentType: AdminCampaignContentType, _q?: string): Promise<never> {
    throw legacyEngineRetired();
  }

  channelStatus() {
    return getWhatsAppCampaignChannelStatus();
  }

  async get(tenantId: string, id: string) {
    return this.summary(await this.require(tenantId, id));
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async create(_tenantId: string, _actor: { id: string; role: string }, _body: CreateAdminCampaignBody): Promise<never> {
    throw legacyEngineRetired();
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async update(_tenantId: string, _actor: { id: string; role: string }, _id: string, _body: UpdateAdminCampaignBody): Promise<never> {
    throw legacyEngineRetired();
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async preview(_tenantId: string, _id: string): Promise<never> {
    throw legacyEngineRetired();
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async send(_tenantId: string, _actor: { id: string; role: string }, _id: string): Promise<never> {
    throw legacyEngineRetired();
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async cancel(_tenantId: string, _actor: { id: string; role: string }, _id: string): Promise<never> {
    throw legacyEngineRetired();
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async archive(_tenantId: string, _actor: { id: string; role: string }, _id: string): Promise<never> {
    throw legacyEngineRetired();
  }

    /** Retired (D-MKT-54): answers 410 `LEGACY_ENGINE_RETIRED`; nothing is read or written. */
  async removeDraft(_tenantId: string, _id: string): Promise<never> {
    throw legacyEngineRetired();
  }

  async listDeliveries(tenantId: string, id: string, query: AdminCampaignDeliveriesQuery) {
    await this.require(tenantId, id);
    const where: Prisma.AdminCampaignDeliveryWhereInput = {
      tenantId,
      campaignId: id,
      ...(query.status ? { status: query.status } : {}),
    };
    const skip = (query.page - 1) * query.pageSize;
    const [total, rows] = await Promise.all([
      this.prisma.adminCampaignDelivery.count({ where }),
      this.prisma.adminCampaignDelivery.findMany({
        where,
        orderBy: { queuedAt: 'desc' },
        skip,
        take: query.pageSize,
        select: {
          id: true,
          status: true,
          channel: true,
          skipReason: true,
          errorCode: true,
          targetHint: true,
          queuedAt: true,
          processedAt: true,
        },
      }),
    ]);
    return { total, page: query.page, pageSize: query.pageSize, data: rows };
  }

  

  private async require(tenantId: string, id: string) {
    const row = await this.prisma.adminCampaign.findFirst({ where: { id, tenantId } });
    if (!row) {
      throw new NotFoundException({
        code: ErrorCode.NOT_FOUND,
        message: 'Campaign not found',
      });
    }
    return row;
  }

  private summary(row: {
    id: string;
    tenantId: string;
    createdByUserId: string | null;
    status: string;
    channel: string;
    contentType: string;
    contentId: string;
    contentSnapshot: Prisma.JsonValue | null;
    audienceKind: string;
    audienceFilter: Prisma.JsonValue | null;
    subject: string;
    headline: string;
    body: string;
    ctaLabel: string;
    ctaUrl: string | null;
    queuedCount: number;
    sentCount: number;
    skippedCount: number;
    failedCount: number;
    startedAt: Date | null;
    completedAt: Date | null;
    cancelRequestedAt: Date | null;
    archivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }) {
    return {
      ...row,
      whatsappConfigured: canSendWhatsAppCampaign(),
      whatsapp: getWhatsAppCampaignChannelStatus(),
    };
  }
}
