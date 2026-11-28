/**
 * V3.4-E2 — Why the Google map cannot be drawn (pure, so it is testable without a browser).
 * Por qué no se puede dibujar el mapa de Google (puro, testeable sin navegador).
 *
 * `missing-key`: NEXT_PUBLIC_GOOGLE_MAPS_API_KEY is not configured.
 * `load-error`: the shared loader failed (blocked network, invalid key, quota...).
 * In both cases the page keeps working through the accessible list of locals.
 */
export type GastroMapUnavailableReason = 'missing-key' | 'load-error';

export function resolveGastroMapUnavailableReason(input: {
  hasApiKey: boolean;
  loadError: string | null;
}): GastroMapUnavailableReason | null {
  if (!input.hasApiKey) return 'missing-key';
  if (input.loadError) return 'load-error';
  return null;
}
