/**
 * M2-S3 — Phone normalization to E.164 with `libphonenumber-js` (D-MKT-18).
 * Exposed as the subpath `@yo-te-invito/shared/phone` (NOT from the package index) so the web bundle does not
 * pull the library in unless a page imports it on purpose.
 *
 * A phone is NEVER enough to merge two contacts (people share numbers): this module only normalizes.
 * A country is never guessed: a national-format number needs an explicit `defaultCountry`.
 * El país nunca se infiere en silencio: un número en formato nacional exige `defaultCountry` explícito.
 */
import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export type PhoneNormalizationError = 'EMPTY' | 'COUNTRY_REQUIRED' | 'INVALID_COUNTRY' | 'UNPARSEABLE' | 'INVALID_NUMBER';

export type PhoneNormalizationResult =
  | { ok: true; e164: string; country: string | null }
  | { ok: false; error: PhoneNormalizationError };

const COUNTRY_RE = /^[A-Z]{2}$/;

/**
 * - International input (`+…` or `00…`) is parsed without a default country.
 * - Anything else requires `defaultCountry` (ISO 3166-1 alpha-2); without it → `COUNTRY_REQUIRED`.
 * - The number must be valid for its country (`isValid`), not just well-formed.
 */
export function normalizePhone(input: unknown, defaultCountry?: string | null): PhoneNormalizationResult {
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, error: 'EMPTY' };
  let raw = input.trim();
  if (raw.length > 40) return { ok: false, error: 'UNPARSEABLE' };
  if (/^00[1-9]/.test(raw)) raw = `+${raw.slice(2)}`;
  const international = raw.startsWith('+');
  let country: CountryCode | undefined;
  if (!international) {
    if (defaultCountry === undefined || defaultCountry === null || defaultCountry === '') {
      return { ok: false, error: 'COUNTRY_REQUIRED' };
    }
    if (!COUNTRY_RE.test(defaultCountry)) return { ok: false, error: 'INVALID_COUNTRY' };
    country = defaultCountry as CountryCode;
  }
  let parsed;
  try {
    parsed = parsePhoneNumberFromString(raw, country);
  } catch {
    return { ok: false, error: 'UNPARSEABLE' };
  }
  if (!parsed) return { ok: false, error: 'UNPARSEABLE' };
  if (!parsed.isValid()) return { ok: false, error: 'INVALID_NUMBER' };
  return { ok: true, e164: parsed.number, country: parsed.country ?? null };
}
