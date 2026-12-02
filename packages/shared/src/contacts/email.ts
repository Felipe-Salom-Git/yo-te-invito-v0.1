/**
 * M2-S3 — Email normalization for the contacts identity. Same rule as `auth.service` (trim + lowercase);
 * deliberately NO provider-specific folding (dots, `+tag`): two different addresses are never merged on a guess.
 * Misma regla que `auth.service`; sin plegado específico de proveedor.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+$/;

export const MAX_EMAIL_LENGTH = 254;

/** Normalized email or `null` when the input is not a plausible address. */
export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const value = input.trim().toLowerCase();
  if (value.length === 0 || value.length > MAX_EMAIL_LENGTH) return null;
  if (!EMAIL_RE.test(value)) return null;
  const [local, domain] = value.split('@');
  if (
    local.length > 64 ||
    !domain.includes('.') ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('..')
  ) {
    return null;
  }
  return value;
}
