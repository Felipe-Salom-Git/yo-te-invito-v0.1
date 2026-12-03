import { Injectable } from '@nestjs/common';
import { MARKETING_CANDIDATE_LIMIT, buildSeries, type AnalyticsIndicator, type ContactsAnalytics, type SeriesPoint } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { ResolvedContacts } from '../marketing-contacts/marketing-contacts.service';
import { MarketingContactsService } from '../marketing-contacts/marketing-contacts.service';
import { MarketingStatsService } from '../marketing-contacts/marketing-stats.service';
import { SERIES_ROW_LIMIT, type AnalyticsWindow, type InstantRange } from './analytics-window.service';

const ORDER = { sort: 'createdAt', direction: 'desc' } as const;

export const toAnalyticsIndicator = (r: ResolvedContacts): AnalyticsIndicator<number> =>
  r.complete ? { status: 'OK', value: r.total } : { status: 'NOT_COMPUTABLE', reason: r.reason, limit: r.limit };

const inRange = (at: Date | null, r: InstantRange): boolean => at !== null && at.getTime() >= r.gte.getTime() && at.getTime() < r.lt.getTime();

/**
 * M7-S2 — Contact analytics (D-MKT-81/84). Stocks reuse the CRM filters (`resolve`) so a number matches the list it would open; events
 * are counted by date in the period. Nothing is inferred from names or emails and no personal value leaves the server.
 * Métricas de contactos: stocks con los filtros del CRM; eventos por fecha en el período.
 */
@Injectable()
export class ContactsAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: MarketingContactsService,
    private readonly stats: MarketingStatsService,
  ) {}

  async analytics(ctx: MarketingContext, w: AnalyticsWindow): Promise<ContactsAnalytics> {
    const live = { tenantId: ctx.tenantId, deletedAt: null, anonymizedAt: null };
    const created = (r: InstantRange) => this.prisma.contact.count({ where: { ...live, createdAt: { gte: r.gte, lt: r.lt } } });
    const linked = (r: InstantRange) => this.prisma.contact.count({ where: { ...live, linkedUserId: { not: null }, linkedAt: { gte: r.gte, lt: r.lt } } });

    const [total, registered, external, eligible, newNow, newPrev, linkedNow, linkedPrev] = await Promise.all([
      this.prisma.contact.count({ where: live }),
      this.prisma.contact.count({ where: { ...live, linkedUserId: { not: null } } }),
      this.contacts.resolve(ctx.tenantId, { population: 'EXTERNAL' }, ORDER, 0, 0, w.now),
      this.contacts.resolve(ctx.tenantId, { eligibleEmail: true }, ORDER, 0, 0, w.now),
      created(w.current),
      w.previous ? created(w.previous) : Promise.resolve(null),
      linked(w.current),
      w.previous ? linked(w.previous) : Promise.resolve(null),
    ]);

    const eligibleInd = toAnalyticsIndicator(eligible);
    const notEligible: AnalyticsIndicator<number> =
      eligibleInd.status === 'OK' ? { status: 'OK', value: Math.max(0, total - eligibleInd.value) } : eligibleInd;

    return {
      stock: {
        total,
        registered,
        external: toAnalyticsIndicator(external),
        eligibleEmail: eligibleInd,
        notEligibleEmail: notEligible,
        bySource: await this.stats.sources(ctx.tenantId, live, total),
        activeContacts: {
          status: 'UNAVAILABLE',
          reason: 'No existe una definición fiable de contacto activo: la última renovación de sesión no es actividad. Se diferirá hasta contar con un dato de actividad autorizado.',
        },
      },
      events: {
        newContacts: w.metric(newNow, newPrev),
        newRegistrations: w.metric(linkedNow, linkedPrev),
        convertedExternal: await this.converted(ctx, w),
        newContactsSeries: await this.series(live, w),
      },
    };
  }

  /** External contacts that got an account in the period: the capture BEFORE `linkedAt` is the evidence (D-MKT-73); not attributed to campaigns. */
  private async converted(ctx: MarketingContext, w: AnalyticsWindow): Promise<ContactsAnalytics['events']['convertedExternal']> {
    const all = await this.contacts.resolve(ctx.tenantId, { population: 'CONVERTED' }, ORDER, 0, MARKETING_CANDIDATE_LIMIT + 1, w.now);
    if (!all.complete) return { status: 'NOT_COMPUTABLE', reason: all.reason, limit: all.limit };
    const count = (r: InstantRange) => all.rows.filter((c) => inRange(c.linkedAt, r)).length;
    return { status: 'OK', value: w.metric(count(w.current), w.previous ? count(w.previous) : null) };
  }

  private async series(live: object, w: AnalyticsWindow): Promise<AnalyticsIndicator<SeriesPoint[]>> {
    const rows = await this.prisma.contact.findMany({
      where: { ...live, createdAt: { gte: w.current.gte, lt: w.current.lt } },
      select: { createdAt: true },
      take: SERIES_ROW_LIMIT + 1,
    });
    if (rows.length > SERIES_ROW_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'PERIOD_VOLUME_EXCEEDED', limit: SERIES_ROW_LIMIT };
    return { status: 'OK', value: buildSeries(w.period, w.period.granularity, rows.map((r) => r.createdAt)) };
  }
}
