import { Injectable } from '@nestjs/common';
import { type AnalyticsIndicator, type CaptationAnalytics, type ImportTotalsView, type RequestCohort } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { MarketingCaptationStatsService } from '../marketing-contacts/marketing-captation-stats.service';
import { MarketingContactsService } from '../marketing-contacts/marketing-contacts.service';
import { toAnalyticsIndicator } from './contacts-analytics.service';
import type { AnalyticsWindow, InstantRange } from './analytics-window.service';

const ORDER = { sort: 'createdAt', direction: 'desc' } as const;

/**
 * M7-S2 (D-MKT-76/85) — Captation and conversion analytics. The stocks come from the SAME service as the M5.3 dashboard section (one
 * definition, no second implementation); the period metrics add the incorporated external contacts, the confirmation-request cohort and
 * the import results. «Converted» only means that an external contact later got an account: there is NO attribution to a campaign.
 * Captación: los stocks salen del mismo servicio de M5.3; sin atribución a campañas.
 */
@Injectable()
export class CaptationAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly captation: MarketingCaptationStatsService,
    private readonly contacts: MarketingContactsService,
  ) {}

  async analytics(ctx: MarketingContext, w: AnalyticsWindow): Promise<CaptationAnalytics> {
    const base = await this.captation.stats(ctx, 30, w.now);
    const [incorporated, requestCohort, imports] = await Promise.all([this.incorporated(ctx, w), this.cohorts(ctx, w), this.imports(ctx, w)]);
    return {
      stock: {
        totalExternal: base.totalExternal,
        eligibleExternal: base.eligibleExternal,
        pendingConfirmation: base.pendingConfirmation,
        expiredRequests: base.expiredRequests,
        confirmedExternal: base.confirmedExternal,
        convertedToUsers: base.convertedToUsers,
        byChannel: base.byChannel,
        byDeclaredSource: base.byDeclaredSource,
      },
      events: { incorporated, requestCohort, imports },
      campaignAttribution: base.campaignAttribution,
    };
  }

  /** External contacts incorporated in the period, with the CRM date filter (so the number matches the list it opens). */
  private async incorporated(ctx: MarketingContext, w: AnalyticsWindow): Promise<AnalyticsIndicator<ReturnType<AnalyticsWindow['metric']>>> {
    const count = (r: { from: string; to: string }) => this.contacts.resolve(ctx.tenantId, { population: 'EXTERNAL', createdFrom: r.from, createdTo: r.to }, ORDER, 0, 0, w.now);
    const [cur, prev] = await Promise.all([count(w.period), w.previous ? count(w.period.previous) : Promise.resolve(null)]);
    const current = toAnalyticsIndicator(cur);
    if (current.status !== 'OK') return current;
    const previous = prev ? toAnalyticsIndicator(prev) : null;
    if (previous && previous.status !== 'OK') return previous;
    return { status: 'OK', value: w.metric(current.value, previous ? previous.value : null) };
  }

  /** Requests CREATED in a range. A PENDING one already past its expiry is lapsed, never live (D-MKT-74/85). */
  private async cohort(tenantId: string, r: InstantRange, now: Date): Promise<RequestCohort> {
    const range = { gte: r.gte, lt: r.lt };
    const [byStatus, live] = await Promise.all([
      this.prisma.contactConfirmationRequest.groupBy({ by: ['status'], where: { tenantId, createdAt: range }, _count: { _all: true } }),
      this.prisma.contactConfirmationRequest.count({ where: { tenantId, createdAt: range, status: 'PENDING', expiresAt: { gt: now } } }),
    ]);
    const n = (s: string) => byStatus.find((g) => g.status === s)?._count._all ?? 0;
    const requested = byStatus.reduce((sum, g) => sum + g._count._all, 0);
    const confirmed = n('CONFIRMED');
    return {
      requested,
      confirmed,
      live,
      lapsed: requested - confirmed - live,
      confirmationRate: requested === 0 ? null : Math.round((confirmed / requested) * 1000) / 10,
    };
  }

  private async cohorts(ctx: MarketingContext, w: AnalyticsWindow): Promise<CaptationAnalytics['events']['requestCohort']> {
    const [current, previous] = await Promise.all([this.cohort(ctx.tenantId, w.current, w.now), w.previous ? this.cohort(ctx.tenantId, w.previous, w.now) : Promise.resolve(null)]);
    return { current, previous };
  }

  private async totals(tenantId: string, r: InstantRange): Promise<ImportTotalsView> {
    const a = await this.prisma.contactImport.aggregate({
      where: { tenantId, createdAt: { gte: r.gte, lt: r.lt } },
      _count: { _all: true },
      _sum: { totalRows: true, createdCount: true, matchedCount: true, duplicateInFileCount: true, invalidCount: true, conflictCount: true, suppressedCount: true, skippedCount: true },
    });
    const s = a._sum;
    return {
      imports: a._count._all,
      totalRows: s.totalRows ?? 0,
      created: s.createdCount ?? 0,
      matched: s.matchedCount ?? 0,
      duplicatesInFile: s.duplicateInFileCount ?? 0,
      invalid: s.invalidCount ?? 0,
      conflicts: s.conflictCount ?? 0,
      suppressed: s.suppressedCount ?? 0,
      skipped: s.skippedCount ?? 0,
    };
  }

  private async imports(ctx: MarketingContext, w: AnalyticsWindow): Promise<CaptationAnalytics['events']['imports']> {
    const [current, previous] = await Promise.all([this.totals(ctx.tenantId, w.current), w.previous ? this.totals(ctx.tenantId, w.previous) : Promise.resolve(null)]);
    return { status: 'OK', value: { current, previous } };
  }
}
