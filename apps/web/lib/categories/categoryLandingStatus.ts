/**
 * V3.4-E3.1 — What the category landing shows below the hero: rails, skeletons, an error with
 * retry, or the empty message. A failed request must never read as "no content".
 * Qué muestra la landing de categoría: un pedido fallido nunca se presenta como «sin contenido».
 */
export type CategoryLandingStatus = 'ready' | 'loading' | 'error' | 'empty';

export interface CategoryLandingStatusInput {
  /** Sections that are loading or have items (already filtered by the hook). */
  visibleSectionCount: number;
  isLoading: boolean;
  /** Any enabled rail query ended in error (after React Query retries). */
  hasError: boolean;
  /** Other eligible content on the same page (e.g. the gastro discounts rail). */
  hasOtherContent: boolean;
}

export function resolveCategoryLandingStatus(input: CategoryLandingStatusInput): CategoryLandingStatus {
  if (input.visibleSectionCount > 0) return 'ready';
  if (input.isLoading) return 'loading';
  if (input.hasError) return 'error';
  if (input.hasOtherContent) return 'ready';
  return 'empty';
}

export const CATEGORY_LANDING_ERROR_MESSAGE = 'No se pudo cargar el contenido de esta categoría.';
export const CATEGORY_LANDING_RETRY_LABEL = 'Reintentar';
