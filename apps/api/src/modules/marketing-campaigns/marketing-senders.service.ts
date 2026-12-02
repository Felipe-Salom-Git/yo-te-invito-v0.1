import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { CreateSenderBody, UpdateSenderBody } from '@yo-te-invito/shared';
import { CampaignConfigService, type CampaignRuntimeConfig } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { assertAdmin, isAllowedSenderAddress } from './campaign-policy';

export interface SenderView {
  id: string;
  name: string;
  fromName: string;
  fromAddress: string;
  replyTo: string | null;
  status: 'ACTIVE' | 'DISABLED';
  /** false when the address is no longer in the server list: the sender cannot be used until the operator authorises it again. */
  authorizedByServer: boolean;
}

/**
 * M5-S3 (D-MKT-39, D-MKT-47) — Authorised senders. ADMIN manages them; MARKETING can only pick an ACTIVE one. The effective list of
 * addresses is the SERVER configuration: ADMIN cannot register an address the provider is not authorised to use, and MARKETING
 * can never type an arbitrary From address. Remitentes: ADMIN los gestiona; la lista efectiva la fija la configuración del servidor.
 */
@Injectable()
export class MarketingSendersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly limiter: RateLimiterService,
    private readonly cfg: CampaignConfigService,
  ) {}

  private view(row: { id: string; name: string; fromName: string; fromAddress: string; replyTo: string | null; status: 'ACTIVE' | 'DISABLED' }, config: CampaignRuntimeConfig): SenderView {
    return { id: row.id, name: row.name, fromName: row.fromName, fromAddress: row.fromAddress, replyTo: row.replyTo, status: row.status, authorizedByServer: isAllowedSenderAddress(row.fromAddress, config) };
  }

  async list(ctx: MarketingContext): Promise<SenderView[]> {
    const config = this.cfg.get();
    const rows = await this.prisma.marketingSender.findMany({
      where: { tenantId: ctx.tenantId, ...(ctx.role === 'ADMIN' ? {} : { status: 'ACTIVE' }) },
      orderBy: { name: 'asc' },
      take: 100,
    });
    const views = rows.map((r) => this.view(r, config));
    // MARKETING only sees the senders it can actually use.
    return ctx.role === 'ADMIN' ? views : views.filter((v) => v.authorizedByServer);
  }

  /** Active sender usable by the engine (exists in the tenant, ACTIVE and still authorised by the server). */
  async requireUsable(tenantId: string, senderId: string): Promise<SenderView> {
    const row = await this.prisma.marketingSender.findFirst({ where: { id: senderId, tenantId, status: 'ACTIVE' } });
    if (!row) throw new CampaignError('SENDER_NOT_FOUND');
    const view = this.view(row, this.cfg.get());
    if (!view.authorizedByServer) throw new CampaignError('SENDER_NOT_ALLOWED');
    return view;
  }

  async create(ctx: MarketingContext, body: CreateSenderBody): Promise<SenderView> {
    assertAdmin(ctx);
    await this.limiter.enforce(RATE_RULES.SENDER_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const config = this.cfg.get();
    const address = body.fromAddress.trim().toLowerCase();
    if (!isAllowedSenderAddress(address, config)) throw new CampaignError('SENDER_NOT_ALLOWED');
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const created = await tx.marketingSender.create({
          data: { tenantId: ctx.tenantId, name: body.name, fromName: body.fromName, fromAddress: address, replyTo: body.replyTo ?? null, createdByUserId: ctx.userId },
        });
        await this.audit.record(ctx, { action: 'MARKETING_SENDER_CREATED', entityType: 'MarketingSender', entityId: created.id, metadata: { role: ctx.role } }, tx);
        return created;
      });
      return this.view(row, config);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new CampaignError('SENDER_EXISTS');
      throw error;
    }
  }

  async update(ctx: MarketingContext, id: string, body: UpdateSenderBody): Promise<SenderView> {
    assertAdmin(ctx);
    await this.limiter.enforce(RATE_RULES.SENDER_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const current = await this.prisma.marketingSender.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!current) throw new CampaignError('SENDER_NOT_FOUND');
    const data: Record<string, unknown> = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.fromName !== undefined) data.fromName = body.fromName;
    if (body.replyTo !== undefined) data.replyTo = body.replyTo;
    if (body.status !== undefined) data.status = body.status;
    const row = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.marketingSender.update({ where: { id }, data });
      await this.audit.record(ctx, { action: 'MARKETING_SENDER_UPDATED', entityType: 'MarketingSender', entityId: id, metadata: { role: ctx.role, fields: Object.keys(data) } }, tx);
      return updated;
    });
    return this.view(row, this.cfg.get());
  }
}
