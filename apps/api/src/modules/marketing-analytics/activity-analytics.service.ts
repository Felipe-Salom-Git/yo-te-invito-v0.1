import { Injectable } from '@nestjs/common';
import type { ActivityAnalytics, CountItem, EventMetric } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { AnalyticsWindow, InstantRange } from './analytics-window.service';

const ENTITY_LABELS: Record<string, string> = { event: 'Eventos', gastro: 'Gastronomía', rental: 'Rentals', excursion: 'Actividades', hotel: 'Hoteles', discount: 'Descuentos' };

/**
 * M7-S2 (D-MKT-82) — Aggregated platform activity from records that already exist and are authorized: favorites, expected events, follows,
 * discount and coupon requests/redemptions and reviews. ONLY tenant-wide counts: no identifier, no amount, no breakdown by producer or
 * venue (private operating data), and no tickets/orders (they carry amounts and producer data). No new tracking: nothing is inferred
 * from insufficient data (the session renewal date is not activity). Actividad agregada de la plataforma, sin desglose por productor.
 */
@Injectable()
export class ActivityAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async analytics(ctx: MarketingContext, w: AnalyticsWindow): Promise<ActivityAnalytics> {
    const t = ctx.tenantId;
    const range = (r: InstantRange) => ({ gte: r.gte, lt: r.lt });
    // `null` previous = no comparison available; the metric helper turns it into a plain value.
    const both = async (count: (r: InstantRange) => Promise<number>): Promise<EventMetric> => w.metric(await count(w.current), w.previous ? await count(w.previous) : null);

    const favorites = await both((r) => this.prisma.userFavorite.count({ where: { tenantId: t, createdAt: range(r) } }));
    const byEntity = await this.prisma.userFavorite.groupBy({ by: ['entityType'], where: { tenantId: t, createdAt: range(w.current) }, _count: { _all: true }, orderBy: { entityType: 'asc' } });
    const entityItems: CountItem[] = byEntity
      .map((g) => ({ key: String(g.entityType), label: ENTITY_LABELS[String(g.entityType)] ?? String(g.entityType), count: g._count._all }))
      .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

    const claims = async (model: 'gastroDiscountClaim' | 'activityCouponClaim') => {
      const base = model === 'gastroDiscountClaim' ? { tenantId: t, type: 'PUBLIC_REQUEST' as const } : { tenantId: t };
      const table = this.prisma[model] as unknown as { count: (a: { where: object }) => Promise<number> };
      return {
        requested: await both((r) => table.count({ where: { ...base, createdAt: range(r) } })),
        used: await both((r) => table.count({ where: { ...base, usedAt: range(r) } })),
        requestedWithAccount: await both((r) => table.count({ where: { ...base, userId: { not: null }, createdAt: range(r) } })),
      };
    };

    return {
      favorites: { status: 'OK', value: { total: favorites, byEntity: entityItems } },
      expectedEvents: { status: 'OK', value: await both((r) => this.prisma.userExpectedEvent.count({ where: { tenantId: t, createdAt: range(r) } })) },
      follows: {
        status: 'OK',
        value: await both(async (r) => (await this.prisma.userProducerFollow.count({ where: { tenantId: t, createdAt: range(r) } })) + (await this.prisma.userGastroFollow.count({ where: { tenantId: t, createdAt: range(r) } }))),
      },
      gastroDiscounts: { status: 'OK', value: await claims('gastroDiscountClaim') },
      activityCoupons: { status: 'OK', value: await claims('activityCouponClaim') },
      reviews: { status: 'OK', value: await both((r) => this.prisma.review.count({ where: { tenantId: t, hiddenFromPublic: false, createdAt: range(r) } })) },
      unavailable: [
        { key: 'activeUsers', label: 'Usuarios activos', reason: 'La renovación de sesión no es una medida fiable de actividad.' },
        { key: 'ticketsOrders', label: 'Entradas y órdenes', reason: 'Incluyen importes y datos operativos de productores, que Marketing no puede ver.' },
        { key: 'byProducer', label: 'Desglose por productor o local', reason: 'Son datos operativos privados de cada productor o gastronómico.' },
        { key: 'excursionsOperational', label: 'Operación de excursiones y rentals', reason: 'Son registros operativos privados; solo se muestran interacciones públicas agregadas.' },
      ],
    };
  }
}
