/**
 * M3-S2 — Shared contract for the personal data of a consumer account (D-MKT-25).
 * Exposed as the subpath `@yo-te-invito/shared/consumer-profile` (NOT from the package index) because it uses
 * `libphonenumber-js`: the registration pages and the API import it on purpose, the rest of the web bundle does not.
 * Contrato compartido de los datos personales de un consumidor; lo usan el frontend y el backend con las mismas reglas.
 *
 * The age is DERIVED (`calculateAge`) and never persisted. The minimum age (18) is enforced only when asked
 * (`enforceMinAge`): new registrations require it; editing an existing profile never blocks an account for its age.
 */
import { MIN_COMMERCIAL_AGE } from '../consent/consent-contract';
import { CONSUMER_PROFILE_FIELD_NAMES, type ConsumerProfileFieldName } from '../consent/consumer-profile-fields';
import { calculateAge, validateBirthDate } from './calendar-date';
import { normalizePhone } from './phone';

export const CONSUMER_DEFAULT_PHONE_COUNTRY = 'AR';
export const CONSUMER_NAME_MAX = 100;
export const CONSUMER_CITY_MIN = 2;
export const CONSUMER_CITY_MAX = 120;

export const CONSUMER_PROFILE_FIELDS = CONSUMER_PROFILE_FIELD_NAMES;
export type ConsumerProfileField = ConsumerProfileFieldName;

export type ConsumerProfileErrorCode =
  | 'REQUIRED'
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'PHONE_INVALID'
  | 'PHONE_COUNTRY_REQUIRED'
  | 'DATE_INVALID'
  | 'DATE_FUTURE'
  | 'DATE_TOO_OLD'
  | 'UNDER_MIN_AGE';

export interface ConsumerProfileFieldError {
  field: ConsumerProfileField;
  code: ConsumerProfileErrorCode;
}

/** User-facing messages (es-AR); the same text for the form and for the API error. */
export const CONSUMER_PROFILE_ERROR_MESSAGES: Record<ConsumerProfileErrorCode, string> = {
  REQUIRED: 'Este dato es obligatorio.',
  TOO_SHORT: 'Es demasiado corto.',
  TOO_LONG: 'Es demasiado largo.',
  PHONE_INVALID: 'Ingresá un teléfono válido, por ejemplo +54 9 11 2345 6789.',
  PHONE_COUNTRY_REQUIRED: 'Ingresá el teléfono con el código de país (por ejemplo +54).',
  DATE_INVALID: 'Ingresá una fecha de nacimiento válida (día, mes y año).',
  DATE_FUTURE: 'La fecha de nacimiento no puede ser futura.',
  DATE_TOO_OLD: 'Ingresá una fecha de nacimiento válida.',
  UNDER_MIN_AGE: `Tenés que ser mayor de ${MIN_COMMERCIAL_AGE} años para registrarte.`,
};

export interface ConsumerProfileInput {
  firstName?: unknown;
  lastName?: unknown;
  phone?: unknown;
  city?: unknown;
  dateOfBirth?: unknown;
}

export interface ConsumerProfileValue {
  firstName?: string;
  lastName?: string;
  /** E.164. */
  phone?: string;
  city?: string;
  /** `YYYY-MM-DD`. */
  dateOfBirth?: string;
}

export interface ConsumerProfileOptions {
  /** `true`: every field is mandatory (registration). `false`: only the provided fields are validated (edit). */
  requireAll: boolean;
  /** `true`: reject a birth date younger than {@link MIN_COMMERCIAL_AGE} (new registrations only). */
  enforceMinAge: boolean;
  /** Test hook: fixed reference day (`YYYY-MM-DD`). */
  referenceDate?: string;
  defaultPhoneCountry?: string;
}

export type ConsumerProfileResult =
  | { ok: true; value: ConsumerProfileValue }
  | { ok: false; errors: ConsumerProfileFieldError[] };

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
}

/**
 * Validates and normalizes. Provided-but-invalid values are REJECTED (never silently dropped).
 * `undefined` = not provided; with `requireAll` it is an error, otherwise the field is simply left out.
 */
export function validateConsumerProfile(input: ConsumerProfileInput, options: ConsumerProfileOptions): ConsumerProfileResult {
  const errors: ConsumerProfileFieldError[] = [];
  const value: ConsumerProfileValue = {};
  const err = (field: ConsumerProfileField, code: ConsumerProfileErrorCode) => errors.push({ field, code });

  for (const field of ['firstName', 'lastName'] as const) {
    const raw = input[field];
    if (raw === undefined) {
      if (options.requireAll) err(field, 'REQUIRED');
      continue;
    }
    const t = cleanText(raw);
    if (!t) err(field, 'REQUIRED');
    else if (t.length > CONSUMER_NAME_MAX) err(field, 'TOO_LONG');
    else value[field] = t;
  }

  if (input.city === undefined) {
    if (options.requireAll) err('city', 'REQUIRED');
  } else {
    const t = cleanText(input.city);
    if (!t) err('city', 'REQUIRED');
    else if (t.length < CONSUMER_CITY_MIN) err('city', 'TOO_SHORT');
    else if (t.length > CONSUMER_CITY_MAX) err('city', 'TOO_LONG');
    else value.city = t;
  }

  if (input.phone === undefined) {
    if (options.requireAll) err('phone', 'REQUIRED');
  } else {
    const p = normalizePhone(input.phone, options.defaultPhoneCountry ?? CONSUMER_DEFAULT_PHONE_COUNTRY);
    if (p.ok) value.phone = p.e164;
    else if (p.error === 'EMPTY') err('phone', 'REQUIRED');
    else if (p.error === 'COUNTRY_REQUIRED') err('phone', 'PHONE_COUNTRY_REQUIRED');
    else err('phone', 'PHONE_INVALID');
  }

  if (input.dateOfBirth === undefined) {
    if (options.requireAll) err('dateOfBirth', 'REQUIRED');
  } else if (input.dateOfBirth === '' || input.dateOfBirth === null) {
    err('dateOfBirth', 'REQUIRED');
  } else {
    const v = validateBirthDate(input.dateOfBirth, options.referenceDate);
    if (!v.ok) {
      err('dateOfBirth', v.error === 'FUTURE_DATE' ? 'DATE_FUTURE' : v.error === 'BEFORE_MIN_DATE' ? 'DATE_TOO_OLD' : 'DATE_INVALID');
    } else if (options.enforceMinAge && (calculateAge(v.value, options.referenceDate) ?? 0) < MIN_COMMERCIAL_AGE) {
      err('dateOfBirth', 'UNDER_MIN_AGE');
    } else {
      value.dateOfBirth = v.value;
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value };
}
