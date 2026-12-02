import { Injectable } from '@nestjs/common';
import {
  activeFilterKeys,
  type ContactFilters,
  type ContactPaging,
  type RecipientsResponse,
} from '@yo-te-invito/shared';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { MarketingAudit } from './marketing-audit';
import { MarketingContactsService, type ResolvedContacts } from './marketing-contacts.service';
import { MarketingQuota, type QuotaReservation } from './marketing-quota';
import { MarketingSegmentsService } from './marketing-segments.service';

/**
 * M4-S4 (D-MKT-34, D-MKT-35) — View of the commercially ELIGIBLE recipients (Email) of a segment or of ad-hoc filters.
 *
 * It is a VIEW, not an export: paginated (≤ 50), masked, with no download of any kind, limited by a cumulative per-user quota and
 * audited BEFORE the rows are delivered (if the audit fails, nothing is delivered and nothing is charged to the quota). It does not
 * prepare a campaign audience: that belongs to M5. «Matching» and «eligible» are reported apart: the filters decide who matches;
 * the consent system decides who can receive a communication.
 */
@Injectable()
export class MarketingRecipientsService {
  constructor(
    private readonly contacts: MarketingContactsService,
    private readonly segments: MarketingSegmentsService,
    private readonly audit: MarketingAudit,
    private readonly quota: MarketingQuota,
  ) {}

  async recipients(
    ctx: MarketingContext,
    adHocFilters: ContactFilters,
    paging: ContactPaging,
    referenceDate?: Date,
  ): Promise<RecipientsResponse> {
    const segmentId = paging.segmentId ?? null;
    // A saved segment replaces ad-hoc filters (no silent mixing of two filter sets).
    const filters = segmentId ? await this.segments.filtersOf(ctx, segmentId) : adHocFilters;

    const reservation = await this.quota.reserve(ctx, paging.limit);
    try {
      return await this.deliver(ctx, filters, paging, segmentId, reservation, referenceDate);
    } catch (error) {
      await this.quota.release(reservation);
      throw error;
    }
  }

  private async deliver(
    ctx: MarketingContext,
    filters: ContactFilters,
    paging: ContactPaging,
    segmentId: string | null,
    reservation: QuotaReservation,
    referenceDate?: Date,
  ): Promise<RecipientsResponse> {
    const skip = (paging.page - 1) * paging.limit;
    const matching = await this.contacts.resolve(ctx.tenantId, filters, paging, 0, 0, referenceDate);
    // Contradictory filter («not eligible» + recipients) → no recipient by definition (exact, not partial).
    const eligible: ResolvedContacts =
      filters.eligibleEmail === false
        ? { complete: true, total: 0, rows: [] }
        : await this.contacts.resolve(ctx.tenantId, { ...filters, eligibleEmail: true }, paging, skip, paging.limit, referenceDate);

    const base = await this.contacts.toListResponse(ctx.tenantId, eligible, paging, skip, referenceDate);
    const response: RecipientsResponse = {
      ...base,
      channel: 'EMAIL',
      segmentId,
      matchingTotal: matching.complete ? matching.total : null,
    };

    // Mandatory audit BEFORE delivering personal data: if it fails the request fails and the quota is not consumed.
    await this.audit.record(ctx, {
      action: 'MARKETING_RECIPIENTS_VIEWED',
      entityType: 'MarketingRecipients',
      entityId: segmentId ?? 'filters',
      metadata: {
        role: ctx.role,
        channel: 'EMAIL',
        segmentId,
        page: paging.page,
        limit: paging.limit,
        returned: response.items.length,
        complete: response.calculation.complete,
        filterKeys: activeFilterKeys(filters),
      },
    });
    await this.quota.commit(reservation, response.items.length);
    return response;
  }
}
