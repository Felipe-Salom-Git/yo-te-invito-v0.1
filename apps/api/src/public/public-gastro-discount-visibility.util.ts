import type { Prisma } from '@prisma/client';

/**
 * Single source of truth for "which gastro discounts are publicly listed".
 * Fuente única de "qué descuentos gastro se listan públicamente".
 *
 * Used by the ficha (`listDiscounts`) and by the map summary so both always agree.
 * Lo usan la ficha y el resumen del mapa para que siempre coincidan.
 */
export function publicGastroDiscountsVisibleWhere(
  tenantId: string,
  todayStart: Date,
): Prisma.GastroDiscountWhereInput {
  return {
    tenantId,
    visibility: 'PUBLIC',
    status: { in: ['APPROVED', 'ACTIVE'] },
    archivedAt: null,
    OR: [
      { validityMode: 'WEEKLY_RECURRING' },
      { validTo: { gte: todayStart } },
      { validTo: null, discountDate: { gte: todayStart } },
    ],
  };
}
