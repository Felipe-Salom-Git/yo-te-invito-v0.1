/**
 * V3.4-E2 — View model of the card shown when a pin (or a list row) is selected.
 * Modelo de la tarjeta del local seleccionado. Pura: se prueba sin React ni Google.
 *
 * Nothing is invented: no rating without votes, no discount chip without a real benefit.
 * Nada se inventa: sin valoración si no hay votos, sin descuento si no hay beneficio real.
 */
import {
  resolveGastroSubcategoryNames,
  truncateSubcategoryChips,
  type GastroMapPoint,
} from '@yo-te-invito/shared';
import { GASTRO_CARD_SUBCATEGORY_MAX_MOBILE } from '../../home/gastroCardChipLimits';
import { buildPublicGastroCanonicalPath } from '../../share/gastroLocationShare';
import { formatGastroDiscountBenefit } from '../discount-status-ui';
import { formatPublicLocationDisplay } from '../../maps/public-location';

export const GASTRO_MAP_CARD_MAX_TAGS = 2;

/** Same default tenant the public pages assume when no `?tenantId` is present. */
const DEFAULT_PUBLIC_TENANT_ID = 'tenant-demo';

/**
 * Canonical ficha path (`/gastronomicos/:id`, shared with G9 share links). The tenant query is
 * only added for non-default tenants, exactly like `getContentDetailHref`.
 */
export function buildGastroMapCardHref(profileId: string, tenantId?: string): string {
  const path = buildPublicGastroCanonicalPath(profileId);
  if (!tenantId || tenantId === DEFAULT_PUBLIC_TENANT_ID) return path;
  return `${path}?tenantId=${encodeURIComponent(tenantId)}`;
}

export type GastroMapCardModel = {
  id: string;
  name: string;
  imageUrl: string | null;
  /** Canonical public ficha of THIS local (`/gastronomicos/:id`). */
  href: string;
  /** "Calle 123 · Ciudad" (city/province are not repeated inside the street). */
  locationLine: string | null;
  subcategories: { visible: string[]; hiddenCount: number };
  tags: string[];
  rating: { avg: number; count: number } | null;
  discount: { count: number; benefit: string | null; title: string | null } | null;
};

export function buildGastroMapCardModel(point: GastroMapPoint, tenantId?: string): GastroMapCardModel {
  const { streetLine } = formatPublicLocationDisplay({
    address: point.address,
    city: point.city,
    province: point.province,
  });
  const locationLine = [streetLine, point.city?.trim() || null].filter(Boolean).join(' · ') || null;

  const names = resolveGastroSubcategoryNames({ subcategories: point.subcategories });
  const hasRating = point.ratingAvg != null && point.ratingAvg > 0 && point.ratingCount > 0;
  const benefit = point.discounts.highlight
    ? formatGastroDiscountBenefit({
        type: point.discounts.highlight.type as 'PERCENT' | 'FIXED',
        value: point.discounts.highlight.value,
      })
    : null;

  return {
    id: point.id,
    name: point.name,
    imageUrl: point.imageUrl,
    href: buildGastroMapCardHref(point.id, tenantId),
    locationLine,
    subcategories: truncateSubcategoryChips(names, GASTRO_CARD_SUBCATEGORY_MAX_MOBILE),
    tags: point.tags.slice(0, GASTRO_MAP_CARD_MAX_TAGS).map((t) => t.name),
    rating: hasRating ? { avg: point.ratingAvg as number, count: point.ratingCount } : null,
    discount:
      point.discounts.activeCount > 0
        ? {
            count: point.discounts.activeCount,
            benefit,
            title: point.discounts.highlight?.title ?? null,
          }
        : null,
  };
}

export function formatGastroMapDiscountLabel(
  discount: NonNullable<GastroMapCardModel['discount']>,
): string {
  if (discount.count > 1) return `${discount.count} descuentos`;
  return discount.benefit ? `Descuento ${discount.benefit}` : 'Descuento disponible';
}
