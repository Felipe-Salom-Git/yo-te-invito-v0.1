import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CAMPAIGN_SCHEMA_VERSION,
  DEFAULT_CAMPAIGN_TIMEZONE,
  isEditableCampaignStatus,
  isTerminalCampaignStatus,
  type CampaignBlock,
  type CampaignDetailView,
  type CampaignListQuery,
  type CampaignSummaryView,
  type CreateCampaignBody,
  type UpdateCampaignBody,
} from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CampaignAudienceEstimateService } from './campaign-audience-estimate.service';
import { CampaignConfigService } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { assertAllowedUrls, assertMarketingWriter, assertOwner, displayName } from './campaign-policy';
import { toDetail, toSummary } from './campaign-views';
import { MarketingSendersService } from './marketing-senders.service';

const MAX_OPEN_DRAFTS_PER_USER = 100;
/** Edits that invalidate a confirmation (D-MKT-40): content, subject, sender, filters/audience and schedule (timezone). The name does not. */
const INVALIDATING_KEYS = ['subject', 'preheader', 'senderId', 'blocks', 'audience', 'timezone'] as const;

/**
 * M5-S3 (D-MKT-39, D-MKT-40) — Drafts of Marketing campaigns: create, edit, duplicate, list, archive. Every write is MARKETING-only
 * and OWNER-only (the rule lives here, so a direct call by an ADMIN fails too); each writes its audit in the same transaction.
 * Editing a confirmed (SCHEDULED) campaign sends it back to DRAFT and invalidates the confirmation. Borradores de campañas.
 */
@Injectable()
export class MarketingCampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: MarketingAudit,
    private readonly limiter: RateLimiterService,
    private readonly cfg: CampaignConfigService,
    private readonly senders: MarketingSendersService,
    private readonly audiences: CampaignAudienceEstimateService,
  ) {}

  private throttleWrite(ctx: MarketingContext) {
    return this.limiter.enforce(RATE_RULES.CAMPAIGN_WRITE, { tenantId: ctx.tenantId, subject: ctx.userId });
  }

  async require(ctx: Pick<MarketingContext, 'tenantId'>, id: string) {
    const row = await this.prisma.marketingCampaign.findFirst({ where: { id, tenantId: ctx.tenantId } });
    if (!row) throw new CampaignError('NOT_FOUND');
    return row;
  }

  async list(ctx: MarketingContext, query: CampaignListQuery): Promise<{ items: CampaignSummaryView[]; page: number; limit: number; total: number }> {
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    const range = (from?: string, to?: string) => (from || to ? { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: new Date(to) } : {}) } : undefined);
    const scheduled = range(query.scheduledFrom, query.scheduledTo);
    const created = range(query.createdFrom, query.createdTo);
    // `owner=mine` narrows to the caller's own campaigns; the default is the whole team of the tenant (D-MKT-39). Search is a
    // case-insensitive «contains» on the internal name and the subject only (no personal data is searched).
    const where: Prisma.MarketingCampaignWhereInput = {
      tenantId: ctx.tenantId,
      archivedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.objective ? { objective: query.objective === 'NONE' ? null : query.objective } : {}),
      ...(query.owner === 'mine' ? { createdByUserId: ctx.userId } : {}),
      ...(query.q ? { OR: [{ name: { contains: query.q, mode: 'insensitive' as const } }, { subject: { contains: query.q, mode: 'insensitive' as const } }] } : {}),
      ...(scheduled ? { scheduledAt: scheduled } : {}),
      ...(created ? { createdAt: created } : {}),
    };
    const orderBy = [{ [query.sort ?? 'createdAt']: query.direction ?? 'desc' }, { id: 'asc' as const }] as Prisma.MarketingCampaignOrderByWithRelationInput[];
    const [total, rows] = await Promise.all([
      this.prisma.marketingCampaign.count({ where }),
      this.prisma.marketingCampaign.findMany({ where, orderBy, skip: (query.page - 1) * query.limit, take: query.limit }),
    ]);
    return { items: rows.map((r) => toSummary(r, ctx)), page: query.page, limit: query.limit, total };
  }

  async get(ctx: MarketingContext, id: string): Promise<CampaignDetailView> {
    await this.limiter.enforce(RATE_RULES.CAMPAIGN_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    return toDetail(await this.require(ctx, id), ctx);
  }

  private async validateSender(tenantId: string, senderId: string | null | undefined) {
    if (senderId) await this.senders.requireUsable(tenantId, senderId);
  }

  private async audienceData(tenantId: string, audience: CreateCampaignBody['audience'] | null | undefined): Promise<{ segmentId: string | null; filters: Prisma.InputJsonObject } | undefined> {
    if (audience === undefined) return undefined;
    if (audience === null) return { segmentId: null, filters: {} };
    if (audience.kind === 'SEGMENT') {
      await this.audiences.resolveFilters(tenantId, { segmentId: audience.segmentId, filters: null });
      return { segmentId: audience.segmentId, filters: {} };
    }
    return { segmentId: null, filters: audience.filters as Prisma.InputJsonObject };
  }

  async create(ctx: MarketingContext, body: CreateCampaignBody): Promise<CampaignDetailView> {
    assertMarketingWriter(ctx);
    await this.throttleWrite(ctx);
    let blocks: CampaignBlock[] = body.blocks ?? [];
    let subject = body.subject ?? '';
    let templateVersion: number | null = null;
    if (body.templateId) {
      const tpl = await this.prisma.marketingEmailTemplate.findFirst({ where: { id: body.templateId, tenantId: ctx.tenantId, status: 'ACTIVE' } });
      if (!tpl) throw new CampaignError('TEMPLATE_NOT_FOUND');
      const v = await this.prisma.marketingEmailTemplateVersion.findFirst({ where: { templateId: tpl.id, tenantId: ctx.tenantId, version: tpl.currentVersion } });
      if (!v) throw new CampaignError('TEMPLATE_NOT_FOUND');
      // The campaign takes a COPY of the version: later changes of the template never alter it.
      if (body.blocks === undefined) blocks = v.blocks as unknown as CampaignBlock[];
      if (body.subject === undefined) subject = v.defaultSubject;
      templateVersion = v.version;
    }
    assertAllowedUrls(blocks, this.cfg.get());
    await this.validateSender(ctx.tenantId, body.senderId);
    const audience = await this.audienceData(ctx.tenantId, body.audience);
    const open = await this.prisma.marketingCampaign.count({ where: { tenantId: ctx.tenantId, createdByUserId: ctx.userId, status: 'DRAFT', archivedAt: null } });
    if (open >= MAX_OPEN_DRAFTS_PER_USER) throw new CampaignError('LIMIT_REACHED');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.marketingCampaign.create({
        data: {
          tenantId: ctx.tenantId,
          name: body.name,
          createdByUserId: ctx.userId,
          createdByName: displayName(ctx),
          senderId: body.senderId ?? null,
          subject,
          preheader: body.preheader ?? null,
          blocks: blocks as unknown as Prisma.InputJsonValue,
          schemaVersion: CAMPAIGN_SCHEMA_VERSION,
          templateId: body.templateId ?? null,
          templateVersion,
          segmentId: audience?.segmentId ?? null,
          filters: audience?.filters ?? {},
          timezone: body.timezone ?? DEFAULT_CAMPAIGN_TIMEZONE,
          objective: body.objective ?? null,
        },
      });
      await this.audit.record(ctx, { action: 'MARKETING_CAMPAIGN_CREATED', entityType: 'MarketingCampaign', entityId: created.id, metadata: { role: ctx.role, fromTemplate: Boolean(body.templateId) } }, tx);
      return created;
    });
    return toDetail(row, ctx);
  }

  async update(ctx: MarketingContext, id: string, body: UpdateCampaignBody): Promise<CampaignDetailView> {
    assertMarketingWriter(ctx);
    await this.throttleWrite(ctx);
    const current = await this.require(ctx, id);
    assertOwner(ctx, current);
    if (!isEditableCampaignStatus(current.status)) throw new CampaignError('INVALID_STATE');
    if (body.blocks !== undefined) assertAllowedUrls(body.blocks, this.cfg.get());
    if (body.senderId) await this.validateSender(ctx.tenantId, body.senderId);
    const audience = await this.audienceData(ctx.tenantId, body.audience);
    const data: Prisma.MarketingCampaignUncheckedUpdateManyInput = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.subject !== undefined) data.subject = body.subject;
    if (body.preheader !== undefined) data.preheader = body.preheader;
    if (body.senderId !== undefined) data.senderId = body.senderId;
    if (body.blocks !== undefined) data.blocks = body.blocks as unknown as Prisma.InputJsonValue;
    if (body.timezone !== undefined) data.timezone = body.timezone;
    // D-MKT-63: the objective is metadata (like the name): changing it never invalidates a confirmation.
    if (body.objective !== undefined) data.objective = body.objective;
    if (audience) {
      data.segmentId = audience.segmentId;
      data.filters = audience.filters;
    }
    const invalidates = INVALIDATING_KEYS.some((k) => body[k] !== undefined) && current.status !== 'DRAFT';
    if (invalidates) Object.assign(data, clearConfirmation());
    const row = await this.prisma.$transaction(async (tx) => {
      // Conditional on the status read above: if the campaign started meanwhile nothing is changed (no lost update).
      const res = await tx.marketingCampaign.updateMany({ where: { id, tenantId: ctx.tenantId, status: current.status }, data });
      if (res.count !== 1) throw new CampaignError('INVALID_STATE');
      await this.audit.record(ctx, { action: 'MARKETING_CAMPAIGN_UPDATED', entityType: 'MarketingCampaign', entityId: id, metadata: { role: ctx.role, fields: Object.keys(body) } }, tx);
      if (invalidates) {
        await this.audit.record(ctx, { action: 'MARKETING_CAMPAIGN_CONFIRMATION_INVALIDATED', entityType: 'MarketingCampaign', entityId: id, metadata: { role: ctx.role, from: current.status } }, tx);
      }
      return tx.marketingCampaign.findFirst({ where: { id, tenantId: ctx.tenantId } });
    });
    return toDetail(row!, ctx);
  }

  /** Back to DRAFT (explicit): invalidates the confirmation of a scheduled or missed campaign so it can be reviewed and rescheduled. */
  async reopen(ctx: MarketingContext, id: string): Promise<CampaignDetailView> {
    assertMarketingWriter(ctx);
    await this.throttleWrite(ctx);
    const current = await this.require(ctx, id);
    assertOwner(ctx, current);
    if (current.status !== 'SCHEDULED' && current.status !== 'SCHEDULE_MISSED') throw new CampaignError('INVALID_STATE');
    const row = await this.prisma.$transaction(async (tx) => {
      const res = await tx.marketingCampaign.updateMany({ where: { id, tenantId: ctx.tenantId, status: current.status }, data: clearConfirmation() });
      if (res.count !== 1) throw new CampaignError('INVALID_STATE');
      await this.audit.record(ctx, { action: 'MARKETING_CAMPAIGN_CONFIRMATION_INVALIDATED', entityType: 'MarketingCampaign', entityId: id, metadata: { role: ctx.role, from: current.status, reason: 'REOPENED' } }, tx);
      return tx.marketingCampaign.findFirst({ where: { id, tenantId: ctx.tenantId } });
    });
    return toDetail(row!, ctx);
  }

  /** Copy as a NEW draft of the caller: never copies the confirmation, the schedule or any recipient. It does not bypass any limit. */
  async duplicate(ctx: MarketingContext, id: string): Promise<CampaignDetailView> {
    assertMarketingWriter(ctx);
    await this.throttleWrite(ctx);
    const src = await this.require(ctx, id);
    const open = await this.prisma.marketingCampaign.count({ where: { tenantId: ctx.tenantId, createdByUserId: ctx.userId, status: 'DRAFT', archivedAt: null } });
    if (open >= MAX_OPEN_DRAFTS_PER_USER) throw new CampaignError('LIMIT_REACHED');
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.marketingCampaign.create({
        data: {
          tenantId: ctx.tenantId,
          name: `${src.name} (copia)`.slice(0, 120),
          createdByUserId: ctx.userId,
          createdByName: displayName(ctx),
          senderId: src.senderId,
          subject: src.subject,
          preheader: src.preheader,
          blocks: src.blocks as Prisma.InputJsonValue,
          schemaVersion: src.schemaVersion,
          templateId: src.templateId,
          templateVersion: src.templateVersion,
          segmentId: src.segmentId,
          filters: src.filters as Prisma.InputJsonValue,
          filtersVersion: src.filtersVersion,
          timezone: src.timezone,
          objective: src.objective,
          duplicatedFromId: src.id,
        },
      });
      await this.audit.record(ctx, { action: 'MARKETING_CAMPAIGN_DUPLICATED', entityType: 'MarketingCampaign', entityId: created.id, metadata: { role: ctx.role, sourceId: src.id } }, tx);
      return created;
    });
    return toDetail(row, ctx);
  }

  async archive(ctx: MarketingContext, id: string): Promise<{ archived: true }> {
    assertMarketingWriter(ctx);
    await this.throttleWrite(ctx);
    const current = await this.require(ctx, id);
    assertOwner(ctx, current);
    if (!isTerminalCampaignStatus(current.status)) throw new CampaignError('INVALID_STATE');
    await this.prisma.marketingCampaign.updateMany({ where: { id, tenantId: ctx.tenantId, archivedAt: null }, data: { archivedAt: new Date() } });
    return { archived: true };
  }
}

/** Fields that a confirmation sets; clearing them returns the campaign to an editable DRAFT. */
export function clearConfirmation(): Prisma.MarketingCampaignUncheckedUpdateManyInput {
  return {
    status: 'DRAFT',
    scheduledAt: null,
    confirmedAt: null,
    confirmedByUserId: null,
    confirmedByName: null,
    frozenContent: Prisma.DbNull,
    contentHash: null,
    frozenFilters: Prisma.DbNull,
    filtersHash: null,
    segmentRef: Prisma.DbNull,
    senderSnapshot: Prisma.DbNull,
    confirmationSummary: Prisma.DbNull,
    blockedReason: null,
  };
}
