import {
  CONSUMER_PROFILE_ERROR_MESSAGES,
  validateConsumerProfile,
  type ConsumerProfileField,
} from '@yo-te-invito/shared/consumer-profile';
import { ApiClientError } from '@/lib/api/client';

/**
 * M3-S2 — Client side of the consumer sign-up rules. It uses the SAME shared contract as the API
 * (`@yo-te-invito/shared/consumer-profile`): the form only anticipates the answer, the server decides (age >= 18).
 */
export type ConsumerFieldErrors = Partial<Record<Exclude<ConsumerProfileField, 'firstName' | 'lastName'>, string>>;

export type ConsumerStepValidation =
  | { ok: true; phone: string; dateOfBirth: string; city: string }
  | { ok: false; errors: ConsumerFieldErrors };

export function validateConsumerStep(input: { phone: string; dateOfBirth: string; city: string }): ConsumerStepValidation {
  const result = validateConsumerProfile(
    { phone: input.phone, dateOfBirth: input.dateOfBirth, city: input.city },
    { requireAll: true, enforceMinAge: true },
  );
  if (result.ok) {
    return { ok: true, phone: result.value.phone as string, dateOfBirth: result.value.dateOfBirth as string, city: result.value.city as string };
  }
  const errors: ConsumerFieldErrors = {};
  for (const e of result.errors) {
    if (e.field === 'phone' || e.field === 'dateOfBirth' || e.field === 'city') errors[e.field] = CONSUMER_PROFILE_ERROR_MESSAGES[e.code];
  }
  return { ok: false, errors };
}

/** Field errors reported by the API (`PROFILE_INVALID`); `null` when the error is something else. */
export function profileErrorsFromApi(err: unknown): ConsumerFieldErrors | null {
  if (!(err instanceof ApiClientError)) return null;
  const body = err.body && typeof err.body === 'object' ? (err.body as Record<string, unknown>) : null;
  if (body?.code !== 'PROFILE_INVALID') return null;
  const fields = (body.details as { fields?: Array<{ field?: string; message?: string }> } | undefined)?.fields;
  if (!Array.isArray(fields)) return null;
  const out: ConsumerFieldErrors = {};
  for (const f of fields) {
    if ((f.field === 'phone' || f.field === 'dateOfBirth' || f.field === 'city') && typeof f.message === 'string') out[f.field] = f.message;
  }
  return Object.keys(out).length > 0 ? out : null;
}
