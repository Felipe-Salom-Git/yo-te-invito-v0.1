import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CAMPAIGN_SCHEMA_VERSION, segmentNameKey, type TemplateVersionView, type CampaignBlock, type CreateTemplateBody, type UpdateTemplateBody } from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CampaignConfigService } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { assertAllowedUrls, assertMarketingWriter, assertOwner, assertSubjectHasNoVariables, contentHashOf, displayName } from './campaign-policy';

export interface TemplateView {
  id: string;
  name: string;
  status: 'ACTIVE' | 'ARCHIVED';
  version: number;
  defaultSubject: string;
  blocks: CampaignBlock[];
  mine: boolean;
  createdByName: string | null;
  updatedAt: string;
}

const MAX_ACTIVE_TEMPLATES = 200;

/**
 * M5-S3 (D-MKT-39, D-MKT-44) — Reusable templates (block lists). MARKETING creates and edits ITS OWN templates, everybody in the
 * area can read and use any; every content change creates a new IMMUTABLE version (hash), so a campaign that came from a template
 * keeps its content even if the template changes later. Plantillas con versiones inmutables; cada cuenta edita solo las propias.
 */
@Injectable()
export class MarketingTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly limiter: RateLimiterService,
    private readonly cfg: CampaignConfigService,
  ) {}

  private async view(ctx: MarketingContext, row: { id: string; name: string; status: 'ACTIVE' | 'ARCHIVED'; currentVersion: number; createdByUserId: string | null; createdByName: string | null; updatedAt: Date }): Promise<TemplateView> {
    const version = await this.prisma.marketingEmailTemplateVersion.findFirst({ where: { templateId: row.id, tenantId: ctx.tenantId, version: row.currentVersion } });
    return {
      id: row.id,
      name: row.name,
      status: row.status,
      version: row.currentVersion,
      defaultSubject: version?.defaultSubject ?? '',
      blocks: (version?.blocks as CampaignBlock[] | undefined) ?? [],
      mine: row.createdByUserId === ctx.userId,
      createdByName: row.createdByName,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list(ctx: MarketingContext): Promise<TemplateView[]> {
    const rows = await this.prisma.marketingEmailTemplate.findMany({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' }, orderBy: { name: 'asc' }, take: MAX_ACTIVE_TEMPLATES });
    return Promise.all(rows.map((r) => this.view(ctx, r)));
  }

  /** Immutable versions of a template, newest first (read only). A campaign keeps the content it was created from. */
  async versions(ctx: MarketingContext, id: string): Promise<TemplateVersionView[]> {
    const row = await this.prisma.marketingEmailTemplate.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!row) throw new CampaignError('TEMPLATE_NOT_FOUND');
    const rows = await this.prisma.marketingEmailTemplateVersion.findMany({ where: { templateId: id, tenantId: ctx.tenantId }, orderBy: { version: 'desc' }, take: 100 });
    return rows.map((v) => ({
      version: v.version,
      defaultSubject: v.defaultSubject,
      blockCount: Array.isArray(v.blocks) ? v.blocks.length : 0,
      blocks: (v.blocks as unknown[]) ?? [],
      contentHashShort: v.contentHash.slice(0, 8),
      createdAt: v.createdAt.toISOString(),
      current: v.version === row.currentVersion,
    }));
  }

  async get(ctx: MarketingContext, id: string): Promise<TemplateView> {
    const row = await this.prisma.marketingEmailTemplate.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!row) throw new CampaignError('TEMPLATE_NOT_FOUND');
    return this.view(ctx, row);
  }

  private checkContent(subject: string, blocks: readonly CampaignBlock[]): void {
    assertSubjectHasNoVariables(subject);
    assertAllowedUrls(blocks, this.cfg.get());
  }

  async create(ctx: MarketingContext, body: CreateTemplateBody): Promise<TemplateView> {
    assertMarketingWriter(ctx);
    await this.limiter.enforce(RATE_RULES.TEMPLATE_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    this.checkContent(body.defaultSubject, body.blocks);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const active = await tx.marketingEmailTemplate.count({ where: { tenantId: ctx.tenantId, status: 'ACTIVE' } });
        if (active >= MAX_ACTIVE_TEMPLATES) throw new CampaignError('LIMIT_REACHED');
        const created = await tx.marketingEmailTemplate.create({
          data: { tenantId: ctx.tenantId, name: body.name, activeNameKey: segmentNameKey(body.name), createdByUserId: ctx.userId, createdByName: displayName(ctx) },
        });
        await tx.marketingEmailTemplateVersion.create({
          data: {
            tenantId: ctx.tenantId,
            templateId: created.id,
            version: 1,
            defaultSubject: body.defaultSubject,
            blocks: body.blocks as unknown as Prisma.InputJsonValue,
            schemaVersion: CAMPAIGN_SCHEMA_VERSION,
            contentHash: contentHashOf({ subject: body.defaultSubject, blocks: body.blocks, schemaVersion: CAMPAIGN_SCHEMA_VERSION }),
            createdByUserId: ctx.userId,
          },
        });
        await this.audit.record(ctx, { action: 'MARKETING_TEMPLATE_CREATED', entityType: 'MarketingEmailTemplate', entityId: created.id, metadata: { role: ctx.role, blocks: body.blocks.length } }, tx);
        return created;
      });
      return this.view(ctx, row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new CampaignError('TEMPLATE_NAME_TAKEN');
      throw error;
    }
  }

  async update(ctx: MarketingContext, id: string, body: UpdateTemplateBody): Promise<TemplateView> {
    assertMarketingWriter(ctx);
    await this.limiter.enforce(RATE_RULES.TEMPLATE_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const current = await this.prisma.marketingEmailTemplate.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!current) throw new CampaignError('TEMPLATE_NOT_FOUND');
    assertOwner(ctx, current);
    if (current.status !== 'ACTIVE') throw new CampaignError('INVALID_STATE');
    const last = await this.prisma.marketingEmailTemplateVersion.findFirst({ where: { templateId: id, tenantId: ctx.tenantId, version: current.currentVersion } });
    const subject = body.defaultSubject ?? last?.defaultSubject ?? '';
    const blocks = body.blocks ?? ((last?.blocks as CampaignBlock[] | undefined) ?? []);
    const contentChanged = body.defaultSubject !== undefined || body.blocks !== undefined;
    if (contentChanged) this.checkContent(subject, blocks);
    try {
      const row = await this.prisma.$transaction(async (tx) => {
        const nextVersion = contentChanged ? current.currentVersion + 1 : current.currentVersion;
        if (contentChanged) {
          await tx.marketingEmailTemplateVersion.create({
            data: {
              tenantId: ctx.tenantId,
              templateId: id,
              version: nextVersion,
              defaultSubject: subject,
              blocks: blocks as unknown as Prisma.InputJsonValue,
              schemaVersion: CAMPAIGN_SCHEMA_VERSION,
              contentHash: contentHashOf({ subject, blocks, schemaVersion: CAMPAIGN_SCHEMA_VERSION }),
              createdByUserId: ctx.userId,
            },
          });
        }
        const updated = await tx.marketingEmailTemplate.update({
          where: { id },
          data: { ...(body.name !== undefined ? { name: body.name, activeNameKey: segmentNameKey(body.name) } : {}), currentVersion: nextVersion },
        });
        await this.audit.record(ctx, { action: 'MARKETING_TEMPLATE_UPDATED', entityType: 'MarketingEmailTemplate', entityId: id, metadata: { role: ctx.role, newVersion: contentChanged, renamed: body.name !== undefined } }, tx);
        return updated;
      });
      return this.view(ctx, row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new CampaignError('TEMPLATE_NAME_TAKEN');
      throw error;
    }
  }

  async archive(ctx: MarketingContext, id: string): Promise<{ archived: true }> {
    assertMarketingWriter(ctx);
    await this.limiter.enforce(RATE_RULES.TEMPLATE_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const current = await this.prisma.marketingEmailTemplate.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!current) throw new CampaignError('TEMPLATE_NOT_FOUND');
    assertOwner(ctx, current);
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.marketingEmailTemplate.updateMany({ where: { id, tenantId: ctx.tenantId, status: 'ACTIVE' }, data: { status: 'ARCHIVED', archivedAt: new Date(), activeNameKey: null } });
      if (res.count !== 1) throw new CampaignError('INVALID_STATE');
      await this.audit.record(ctx, { action: 'MARKETING_TEMPLATE_ARCHIVED', entityType: 'MarketingEmailTemplate', entityId: id, metadata: { role: ctx.role } }, tx);
    });
    return { archived: true };
  }
}
