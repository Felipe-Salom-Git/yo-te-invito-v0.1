import { Injectable } from '@nestjs/common';
import {
  eventMetric,
  rangeInstants,
  resolveAnalyticsPeriod,
  type AnalyticsCategory,
  type AnalyticsEnvelope,
  type AnalyticsPeriod,
  type AnalyticsQuery,
  type EventMetric,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';

/** Most rows an event series may read; above it the series is «not computable» (never partial). */
export const SERIES_ROW_LIMIT = 50_000;

export interface InstantRange {
  gte: Date;
  lt: Date;
}

/** Everything a category service needs to know about the requested period. */
export interface AnalyticsWindow {
  tenantId: string;
  now: Date;
  period: AnalyticsPeriod;
  current: InstantRange;
  /** `null` when there is not enough history for a faithful comparison. */
  previous: InstantRange | null;
  dataSince: Date | null;
  /** Wraps a result in the common envelope. */
  envelope<T>(category: AnalyticsCategory, data: T): AnalyticsEnvelope<T>;
  /** Event metric with the comparison only when it is available. */
  metric(current: number, previous: number | null): EventMetric;
}

/**
 * M7-S2 (D-MKT-84) — Builds the period window. The comparison with the equivalent previous period is offered ONLY when the tenant's
 * base already existed at the start of that period (the first contact is the proxy of «since when there is data»): a period that
 * began before the data existed would show a fake growth. Stocks never use it.
 * La comparación solo se ofrece si el período anterior empezó cuando ya había datos.
 */
@Injectable()
export class AnalyticsWindowService {
  constructor(private readonly prisma: PrismaService) {}

  async open(ctx: MarketingContext, query: AnalyticsQuery, now: Date = new Date()): Promise<AnalyticsWindow> {
    const period = resolveAnalyticsPeriod(query, now);
    const first = await this.prisma.contact.findFirst({ where: { tenantId: ctx.tenantId }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } });
    const dataSince = first?.createdAt ?? null;
    const current = rangeInstants(period);
    const prevRange = rangeInstants(period.previous);
    const comparable = dataSince !== null && dataSince.getTime() <= prevRange.gte.getTime();
    const previous = comparable ? prevRange : null;
    return {
      tenantId: ctx.tenantId,
      now,
      period,
      current,
      previous,
      dataSince,
      metric: (cur, prev) => eventMetric(cur, previous ? prev : null),
      envelope: (category, data) => ({
        generatedAt: now.toISOString(),
        category,
        period: { preset: period.preset, from: period.from, to: period.to, days: period.days, timeZone: period.timeZone, granularity: period.granularity },
        comparison: comparable
          ? { available: true, from: period.previous.from, to: period.previous.to }
          : { available: false, reason: dataSince === null ? 'NO_DATA' : 'INSUFFICIENT_HISTORY', dataSince: dataSince ? dataSince.toISOString() : null },
        data,
      }),
    };
  }
}
