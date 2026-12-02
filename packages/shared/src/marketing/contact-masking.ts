/**
 * M4-S2 (D-MKT-32) — Masking of personal data for list responses. Applied in the BACKEND: the list payload never carries the
 * complete email or phone. Enmascarado en backend: el payload del listado nunca contiene el dato completo.
 */

/** `juan.perez@dominio.com` → `j***@dominio.com`. Returns `null` for anything that is not an email-looking value. */
export function maskEmail(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const at = value.lastIndexOf('@');
  if (at < 1 || at === value.length - 1) return null;
  return `${value.slice(0, 1)}***${value.slice(at)}`;
}

/** `+5491155554567` → `+••••••4567` (only the last 4 digits remain). Returns `null` when too short to mask safely. */
export function maskPhone(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 8) return null;
  return `+${'•'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}
