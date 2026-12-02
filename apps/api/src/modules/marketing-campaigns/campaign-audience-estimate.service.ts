import { Injectable } from '@nestjs/common';
import { CAMPAIGN_MAX_RECIPIENTS, segmentFiltersSchema, type ContactFilters } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingContactsService } from '../marketing-contacts/marketing-contacts.service';
import { CampaignError } from './campaign-errors';

export interface ResolvedAudienceFilters {
  filters: ContactFilters;
  segmentRef: { id: string; name: string; filtersVersion: number; updatedAt: string } | null;
}

export interface AudienceEstimate {
  matching: number;
  eligible: number;
  excluded: number;
}

const ORDER = { sort: 'createdAt', direction: 'asc' } as const;

/**
 * M5-S3 (D-MKT-47) — Resolves the filters of a campaign audience and ESTIMATES its size with the SAME services of M4 (never a second
 * query engine): coincident contacts vs eligible contacts for Email. It never modifies a segment. An incomplete calculation
 * (more candidates than the technical limit) is an error, never a partial number. Estimación con los servicios de M4.
 */
@Injectable()
export class CampaignAudienceEstimateService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: MarketingContactsService,
  ) {}

  /** Segment (read only) or ad-hoc filters → the filters to freeze. */
  async resolveFilters(tenantId: string, audience: { segmentId: string | null; filters: unknown }): Promise<ResolvedAudienceFilters> {
    if (audience.segmentId) {
      const seg = await this.prisma.marketingSegment.findFirst({ where: { id: audience.segmentId, tenantId, deletedAt: null } });
      if (!seg) throw new CampaignError('SEGMENT_NOT_FOUND');
      const parsed = segmentFiltersSchema.safeParse(seg.filters);
      if (!parsed.success) throw new CampaignError('SEGMENT_NOT_FOUND');
      return { filters: parsed.data, segmentRef: { id: seg.id, name: seg.name, filtersVersion: seg.filtersVersion, updatedAt: seg.updatedAt.toISOString() } };
    }
    const parsed = segmentFiltersSchema.safeParse(audience.filters ?? {});
    if (!parsed.success) throw new CampaignError('AUDIENCE_REQUIRED');
    return { filters: parsed.data, segmentRef: null };
  }

  async estimate(tenantId: string, filters: ContactFilters, referenceDate?: Date): Promise<AudienceEstimate> {
    const matching = await this.contacts.resolve(tenantId, filters, ORDER, 0, 0, referenceDate);
    if (!matching.complete) throw new CampaignError('AUDIENCE_INCOMPLETE');
    // A contradictory filter («not eligible») can never produce recipients.
    const eligible = filters.eligibleEmail === false ? { complete: true as const, total: 0 } : await this.contacts.resolve(tenantId, { ...filters, eligibleEmail: true }, ORDER, 0, 0, referenceDate);
    if (!eligible.complete) throw new CampaignError('AUDIENCE_INCOMPLETE');
    if (eligible.total > CAMPAIGN_MAX_RECIPIENTS) throw new CampaignError('AUDIENCE_TOO_LARGE');
    return { matching: matching.total, eligible: eligible.total, excluded: Math.max(0, matching.total - eligible.total) };
  }
}
