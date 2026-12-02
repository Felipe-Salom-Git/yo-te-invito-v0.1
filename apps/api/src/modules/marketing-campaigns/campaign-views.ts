import type { MarketingCampaign } from '@prisma/client';
import type { CampaignAudience, CampaignDetailView, CampaignSummaryView, FrozenContent } from '@yo-te-invito/shared';
import type { MarketingContext } from '../marketing/marketing-access.util';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toSummary(row: MarketingCampaign, ctx: Pick<MarketingContext, 'userId'>): CampaignSummaryView {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    subject: row.subject,
    senderId: row.senderId,
    scheduledAt: iso(row.scheduledAt),
    timezone: row.timezone,
    createdByName: row.createdByName,
    mine: row.createdByUserId === ctx.userId,
    confirmedAt: iso(row.confirmedAt),
    confirmedByName: row.confirmedByName,
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
    archivedAt: iso(row.archivedAt),
    blockedReason: row.blockedReason,
    objective: row.objective,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The stored audience of a draft: a segment reference or the ad-hoc filters (empty filters + no segment = not chosen yet). */
export function audienceOf(row: Pick<MarketingCampaign, 'segmentId' | 'filters'>): CampaignAudience | null {
  if (row.segmentId) return { kind: 'SEGMENT', segmentId: row.segmentId };
  const filters = row.filters as Record<string, unknown> | null;
  if (filters && Object.keys(filters).length > 0) return { kind: 'FILTERS', filters: filters as never };
  return null;
}

export function toDetail(row: MarketingCampaign, ctx: Pick<MarketingContext, 'userId'>): CampaignDetailView {
  return {
    ...toSummary(row, ctx),
    preheader: row.preheader,
    blocks: (row.blocks as unknown[]) ?? [],
    audience: audienceOf(row),
    templateId: row.templateId,
    frozen: row.frozenContent
      ? { contentHash: row.contentHash ?? '', filtersHash: row.filtersHash ?? '', content: row.frozenContent as unknown as FrozenContent, segmentRef: row.segmentRef, sender: row.senderSnapshot }
      : null,
    counts: {
      matching: row.matchingCount,
      eligible: row.eligibleCount,
      excluded: row.excludedCount,
      excludedReasons: (row.excludedReasons as Record<string, number> | null) ?? null,
    },
  };
}
