import { Injectable } from '@nestjs/common';
import {
  AGE_RANGES,
  ANALYTICS_TOP_CITIES,
  MARKETING_CANDIDATE_LIMIT,
  birthDateBoundsForAgeRange,
  calendarDateToDbDate,
  normalizeCity,
  protectSmallGroups,
  todayCalendarDate,
  type AnalyticsIndicator,
  type DemographicsAnalytics,
  type Distribution,
  type DistributionBucket,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { AnalyticsWindow } from './analytics-window.service';

const OTHER_CITIES_KEY = 'OTHER_CITIES';

/**
 * M7-S2 (D-MKT-82/83) — Aggregated demographics from the data that really exists: `Contact.birthDate` (age ranges) and
 * `Contact.city` (free text, normalized). There is NO gender or province field and nothing is inferred from names, emails or cities.
 * Everything is computed with database aggregates (counts and a group-by): no contact row is loaded. Groups under the minimum size
 * are merged and hidden (`protectSmallGroups`). The age is derived at the reference date and never stored.
 * Demografía agregada: rangos etarios y ciudad; género y provincia no existen como dato.
 */
@Injectable()
export class DemographicsAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async analytics(ctx: MarketingContext, w: AnalyticsWindow): Promise<DemographicsAnalytics> {
    const live = { tenantId: ctx.tenantId, deletedAt: null, anonymizedAt: null };
    const total = await this.prisma.contact.count({ where: live });
    const [ageRanges, cities] = await Promise.all([this.ages(live, total, w), this.cities(live, total)]);
    return {
      total,
      ageRanges,
      cities,
      gender: { status: 'UNAVAILABLE', reason: 'La plataforma no registra el género de los contactos y no se infiere de nombres ni de otros datos.' },
      province: { status: 'UNAVAILABLE', reason: 'La provincia no se registra en los contactos y no se infiere de la ciudad.' },
    };
  }

  private async ages(live: object, total: number, w: AnalyticsWindow): Promise<AnalyticsIndicator<Distribution>> {
    const today = todayCalendarDate(w.now);
    const db = (d: string | undefined) => (d === undefined ? undefined : calendarDateToDbDate(d));
    const between = (min: number | undefined, max: number | undefined) => {
      const b = birthDateBoundsForAgeRange(min, max, today);
      return { ...(b.lte ? { lte: db(b.lte) } : {}), ...(b.gt ? { gt: db(b.gt) } : {}) };
    };
    const count = (birthDate: object) => this.prisma.contact.count({ where: { ...live, birthDate } });
    const [withBirthDate, under, ...ranges] = await Promise.all([
      this.prisma.contact.count({ where: { ...live, birthDate: { not: null } } }),
      count(between(undefined, 17)),
      ...AGE_RANGES.map((r) => count(between(r.min, Number.isFinite(r.max) ? r.max : undefined))),
    ]);
    const buckets: DistributionBucket[] = AGE_RANGES.map((r, i) => ({ key: r.key, label: r.label, count: ranges[i] }));
    // Contacts under 18 are never broken down by age: they join the «unknown/hidden» side of the protection.
    const unknown = total - withBirthDate + under;
    return { status: 'OK', value: protectSmallGroups(buckets, unknown) };
  }

  private async cities(live: object, total: number): Promise<AnalyticsIndicator<Distribution>> {
    const groups = await this.prisma.contact.groupBy({ by: ['city'], where: { ...live, city: { not: null } }, _count: { _all: true }, orderBy: { city: 'asc' }, take: MARKETING_CANDIDATE_LIMIT + 1 });
    if (groups.length > MARKETING_CANDIDATE_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };
    const merged = new Map<string, { label: string; count: number }>();
    for (const g of groups) {
      const city = normalizeCity(g.city);
      if (!city) continue;
      const prev = merged.get(city.key);
      merged.set(city.key, { label: city.label, count: (prev?.count ?? 0) + g._count._all });
    }
    const all = [...merged.entries()].map(([key, v]) => ({ key, label: v.label, count: v.count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
    const counted = all.reduce((s, b) => s + b.count, 0);
    const protectedDist = protectSmallGroups(all, total - counted);
    const top = protectedDist.buckets.slice(0, ANALYTICS_TOP_CITIES);
    const rest = protectedDist.buckets.slice(ANALYTICS_TOP_CITIES).reduce((s, b) => s + b.count, 0);
    const buckets = rest > 0 ? [...top, { key: OTHER_CITIES_KEY, label: 'Otras ciudades', count: rest }] : top;
    return { status: 'OK', value: { ...protectedDist, buckets } };
  }
}
