import { Prisma } from '@prisma/client';

/**
 * V3.4-E1 — Anti-abuse cap per normalized email (the public claim endpoint accepts guests and any
 * email, so without it one inbox could be flooded). Technical protection, NOT a commercial quota:
 * in-memory, short window, independent of historical requests.
 * V3.4-E1 — Tope antiabuso por email normalizado (protección técnica, no cupo comercial).
 */
export const GASTRO_CLAIM_EMAIL_RATE_MAX = 20;
export const GASTRO_CLAIM_EMAIL_RATE_WINDOW_MS = 15 * 60 * 1000;

export const GASTRO_CLAIM_RATE_LIMITED_MESSAGE =
  'Hiciste muchas solicitudes de QR seguidas. Esperá unos minutos e intentá de nuevo.';

/**
 * True when `err` is the P2002 of `(discountId, email, requestKey)`: two concurrent submits with
 * the same idempotency key, where the other one already created the claim.
 */
export function isRequestKeyUniqueViolation(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') {
    return false;
  }
  const target = (err.meta as { target?: unknown } | undefined)?.target;
  if (Array.isArray(target)) return target.includes('requestKey');
  if (typeof target === 'string') return /requestKey/i.test(target);
  return false;
}
