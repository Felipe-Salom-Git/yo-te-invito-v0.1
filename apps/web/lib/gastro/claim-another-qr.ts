/**
 * V3.4-E1 — "Request another QR" link for a public discount claim (no per-email cap anymore).
 * V3.4-E1 — Enlace «Solicitar otro QR» para un claim público (ya no hay tope por email).
 *
 * Courtesies are never requestable by the recipient, so they get no link.
 */
export const REQUEST_ANOTHER_QR_LABEL = 'Solicitar otro QR de este descuento';

export function resolveRequestAnotherQrHref(claim: {
  type?: string | null;
  discountId?: string | null;
}): string | null {
  if (claim.type !== 'PUBLIC_REQUEST' || !claim.discountId?.trim()) return null;
  return `/descuentos/${encodeURIComponent(claim.discountId)}`;
}
