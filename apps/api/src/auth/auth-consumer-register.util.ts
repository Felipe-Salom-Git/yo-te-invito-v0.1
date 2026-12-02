import { BadRequestException } from '@nestjs/common';
import { AUTH_REGISTER_ERROR_CODES } from '@yo-te-invito/shared';
import {
  CONSUMER_PROFILE_ERROR_MESSAGES,
  validateConsumerProfile,
  type ConsumerProfileFieldError,
  type ConsumerProfileInput,
  type ConsumerProfileValue,
} from '@yo-te-invito/shared/consumer-profile';

/**
 * M3-S2 — Server-side rules of the public CONSUMER registration (D-MKT-25). Pure helpers: the age is validated here (the
 * form only anticipates it) and the tenant is never taken from the client (D-MKT-25, M3-S1 §8).
 * Reglas del registro público de consumidores, validadas en el servidor.
 */
export const AUTH_DEFAULT_TENANT_ID = 'tenant-demo';

/** The public registration only runs on the server's default tenant: any other value from the client is rejected. */
export function resolveRegisterTenantId(requested: string | undefined | null): string {
  if (requested !== undefined && requested !== null && requested !== AUTH_DEFAULT_TENANT_ID) {
    throw new BadRequestException({
      code: AUTH_REGISTER_ERROR_CODES.TENANT_NOT_ALLOWED,
      message: 'El tenant indicado no está permitido para el registro público.',
    });
  }
  return AUTH_DEFAULT_TENANT_ID;
}

export function toProfileErrorPayload(errors: ConsumerProfileFieldError[]) {
  return {
    code: AUTH_REGISTER_ERROR_CODES.PROFILE_INVALID,
    message: 'Revisá los datos del formulario.',
    // `details` MUST be an array: the global exception filter drops any other shape.
    details: errors.map((e) => ({ field: e.field, path: [e.field], code: e.code, message: CONSUMER_PROFILE_ERROR_MESSAGES[e.code] })),
  };
}

/** New consumer: every personal field is mandatory and the holder must be at least 18 (validated with the shared contract). */
export function validateNewConsumerProfile(input: ConsumerProfileInput, referenceDate?: string): ConsumerProfileValue {
  const result = validateConsumerProfile(input, { requireAll: true, enforceMinAge: true, referenceDate });
  if (!result.ok) throw new BadRequestException(toProfileErrorPayload(result.errors));
  return result.value;
}

/** `preferences` JSON of a new consumer: same keys the portal already reads (`city`, `preferredCity(ies)`, `dateOfBirth`). */
export function buildConsumerPreferences(profile: ConsumerProfileValue): Record<string, unknown> {
  return {
    city: profile.city,
    preferredCity: profile.city,
    preferredCities: [profile.city],
    dateOfBirth: profile.dateOfBirth,
  };
}
