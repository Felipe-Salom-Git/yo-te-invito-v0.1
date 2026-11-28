import { Injectable } from '@nestjs/common';
import {
  GASTRO_MAP_DEFAULT_LIMIT,
  getGastroDiscountLocalDayBounds,
  isValidGastroMapCoordinate,
  toGastroMapImageUrl,
  type GastroMapDiscountSummary,
  type GastroMapPoint,
  type GastroMapSubcategory,
  type PublicGastroMapQuery,
  type PublicGastroMapResponse,
} from '@yo-te-invito/shared';
import { PrismaService } from '../prisma/prisma.service';
import { publicGastroDiscountsVisibleWhere } from './public-gastro-discount-visibility.util';

/** Same visibility as the canonical public ficha (`getById`): ACTIVE + public event. */
function publishedProfilesWhere(tenantId: string) {
  return { tenantId, status: 'ACTIVE' as const, publicEventId: { not: null } };
}

/**
 * V3.4-E2 — Lightweight public map feed.
 * Feed público liviano del mapa gastronómico.
 *
 * Constant number of queries (count × 2, profiles × 1, discounts × 1) regardless of the number
 * of locals: no per-restaurant lookups (no N+1). Subcategories and tags come nested in the same
 * profile query. Filtering by city/subcategory/tag happens in the browser over this one payload.
 * Cantidad de consultas constante (sin N+1). Los filtros se aplican en el navegador.
 */
@Injectable()
export class PublicGastroMapService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: PublicGastroMapQuery): Promise<PublicGastroMapResponse> {
    const { tenantId } = query;
    const limit = query.limit ?? GASTRO_MAP_DEFAULT_LIMIT;
    const base = publishedProfilesWhere(tenantId);
    const withCoordinates = { ...base, geoLat: { not: null }, geoLng: { not: null } };

    const [publishedTotal, withCoordinatesTotal, rows] = await Promise.all([
      this.prisma.gastroProfile.count({ where: base }),
      this.prisma.gastroProfile.count({ where: withCoordinates }),
      this.prisma.gastroProfile.findMany({
        where: withCoordinates,
        select: {
          id: true,
          displayName: true,
          bannerUrl: true,
          logoUrl: true,
          address: true,
          city: true,
          province: true,
          geoLat: true,
          geoLng: true,
          ratingAvg: true,
          ratingCount: true,
          subcategory: { select: { id: true, name: true, isActive: true } },
          publicEvent: {
            select: {
              eventSubcategories: {
                select: {
                  isPrimary: true,
                  subcategory: { select: { id: true, name: true, isActive: true } },
                },
              },
              eventTags: {
                select: { tag: { select: { id: true, name: true, slug: true, isActive: true } } },
              },
            },
          },
        },
        orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
        take: limit + 1,
      }),
    ]);

    const truncated = rows.length > limit;
    const window = truncated ? rows.slice(0, limit) : rows;
    const valid = window.filter((r) => isValidGastroMapCoordinate(r.geoLat, r.geoLng));
    const invalidInWindow = window.length - valid.length;
    const discountsByProfile = await this.loadDiscountSummaries(
      tenantId,
      valid.map((r) => r.id),
    );

    const data: GastroMapPoint[] = valid.map((r) => ({
      id: r.id,
      name: r.displayName,
      imageUrl: toGastroMapImageUrl(r.bannerUrl) ?? toGastroMapImageUrl(r.logoUrl),
      address: r.address?.trim() || null,
      city: r.city?.trim() || null,
      province: r.province?.trim() || null,
      lat: r.geoLat as number,
      lng: r.geoLng as number,
      subcategories: this.resolveSubcategories(r),
      tags: (r.publicEvent?.eventTags ?? [])
        .filter((t) => t.tag.isActive)
        .map((t) => ({ id: t.tag.id, name: t.tag.name, slug: t.tag.slug }))
        .sort((a, b) => a.name.localeCompare(b.name, 'es')),
      ratingAvg: r.ratingAvg != null && r.ratingAvg > 0 && r.ratingCount > 0 ? r.ratingAvg : null,
      ratingCount: r.ratingCount,
      discounts: discountsByProfile.get(r.id) ?? { activeCount: 0, highlight: null },
    }));

    return {
      data,
      withoutCoordinates: Math.max(0, publishedTotal - withCoordinatesTotal) + invalidInWindow,
      truncated,
    };
  }

  /** Multi-subcategory (G2) first; legacy single FK only as fallback. Inactive ones are hidden. */
  private resolveSubcategories(r: {
    subcategory: { id: string; name: string; isActive: boolean } | null;
    publicEvent: {
      eventSubcategories: Array<{
        isPrimary: boolean;
        subcategory: { id: string; name: string; isActive: boolean };
      }>;
    } | null;
  }): GastroMapSubcategory[] {
    const junction = (r.publicEvent?.eventSubcategories ?? []).filter((s) => s.subcategory.isActive);
    if (junction.length > 0) {
      return [...junction]
        .sort((a, b) =>
          a.isPrimary !== b.isPrimary
            ? a.isPrimary
              ? -1
              : 1
            : a.subcategory.name.localeCompare(b.subcategory.name, 'es'),
        )
        .map((s) => ({
          id: s.subcategory.id,
          name: s.subcategory.name,
          ...(s.isPrimary ? { isPrimary: true } : {}),
        }));
    }
    if (r.subcategory?.isActive) {
      return [{ id: r.subcategory.id, name: r.subcategory.name, isPrimary: true }];
    }
    return [];
  }

  /** One query for every local on the map; grouped in memory. */
  private async loadDiscountSummaries(
    tenantId: string,
    profileIds: string[],
  ): Promise<Map<string, GastroMapDiscountSummary>> {
    const out = new Map<string, GastroMapDiscountSummary>();
    if (profileIds.length === 0) return out;
    const { start: todayStart } = getGastroDiscountLocalDayBounds();
    const rows = await this.prisma.gastroDiscount.findMany({
      where: {
        ...publicGastroDiscountsVisibleWhere(tenantId, todayStart),
        gastroProfileId: { in: profileIds },
      },
      select: { gastroProfileId: true, displayTitle: true, type: true, value: true },
      orderBy: [{ discountDate: 'asc' }, { id: 'asc' }],
    });
    for (const d of rows) {
      if (!d.gastroProfileId) continue;
      const current = out.get(d.gastroProfileId) ?? { activeCount: 0, highlight: null };
      current.activeCount += 1;
      // Highlight = first discount with a real benefit; never invent one.
      if (!current.highlight && Number.isFinite(d.value) && d.value > 0) {
        current.highlight = { title: d.displayTitle?.trim() || null, type: d.type, value: d.value };
      }
      out.set(d.gastroProfileId, current);
    }
    return out;
  }
}
