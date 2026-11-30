import { z } from 'zod';

/**
 * V3.4-E2 — Public gastro map contract.
 * Contrato público del mapa gastronómico: solo lo mínimo para dibujar pins y la tarjeta.
 *
 * One point = one GastroProfile (local). Never one point per subcategory.
 * Un punto = un GastroProfile (local). Nunca un punto por subcategoría.
 *
 * Never carries owner data, contact data, agreements, gallery arrays or `data:` images.
 * Nunca incluye datos del dueño, contacto, acuerdos, galerías ni imágenes `data:`.
 */

export const GASTRO_MAP_DEFAULT_LIMIT = 500;
export const GASTRO_MAP_MAX_LIMIT = 1000;

export const publicGastroMapQuerySchema = z.object({
  tenantId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(GASTRO_MAP_MAX_LIMIT).optional(),
});
export type PublicGastroMapQuery = z.infer<typeof publicGastroMapQuerySchema>;

export const gastroMapSubcategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  isPrimary: z.boolean().optional(),
});
export type GastroMapSubcategory = z.infer<typeof gastroMapSubcategorySchema>;

export const gastroMapTagSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
});
export type GastroMapTag = z.infer<typeof gastroMapTagSchema>;

/** Public discount summary — no agreement / commission / settlement data. */
export const gastroMapDiscountSummarySchema = z.object({
  activeCount: z.number().int().nonnegative(),
  highlight: z
    .object({
      title: z.string().nullable(),
      type: z.string(),
      value: z.number(),
    })
    .nullable(),
});
export type GastroMapDiscountSummary = z.infer<typeof gastroMapDiscountSummarySchema>;

export const gastroMapPointSchema = z.object({
  /** GastroProfile.id — also the canonical `/gastronomicos/:id` public id. */
  id: z.string(),
  name: z.string(),
  imageUrl: z.string().nullable(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  province: z.string().nullable(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  subcategories: z.array(gastroMapSubcategorySchema),
  tags: z.array(gastroMapTagSchema),
  ratingAvg: z.number().nullable(),
  ratingCount: z.number().int().nonnegative(),
  discounts: gastroMapDiscountSummarySchema,
});
export type GastroMapPoint = z.infer<typeof gastroMapPointSchema>;

export const publicGastroMapResponseSchema = z.object({
  data: z.array(gastroMapPointSchema),
  /** Total published locals that were skipped because they have no valid coordinates. */
  withoutCoordinates: z.number().int().nonnegative(),
  /** True when the server cut the list at `limit`. */
  truncated: z.boolean(),
});
export type PublicGastroMapResponse = z.infer<typeof publicGastroMapResponseSchema>;

/**
 * A coordinate is usable only when both axes are finite numbers inside the WGS84 range.
 * `(0, 0)` is treated as "unset" (Gulf of Guinea) — it is the classic default of broken geocoders.
 * Una coordenada solo sirve si ambos ejes son finitos y están en rango; (0,0) se trata como "sin dato".
 */
export function isValidGastroMapCoordinate(
  lat: number | null | undefined,
  lng: number | null | undefined,
): lat is number {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

/** Only absolute http(s) images travel in the map payload (never `data:` blobs). */
export function toGastroMapImageUrl(value: string | null | undefined): string | null {
  const url = value?.trim();
  if (!url) return null;
  return /^https?:\/\//i.test(url) ? url : null;
}

/**
 * Cover shown for a local on the map: the canonical `GastroProfile.bannerUrl` only.
 * Never the logo, the gallery or avatars (the UI renders a placeholder when this is null).
 * Portada del local en el mapa: solo `bannerUrl`; sin fallback al logo.
 */
export function resolveGastroMapCoverUrl(bannerUrl: string | null | undefined): string | null {
  return toGastroMapImageUrl(bannerUrl);
}
