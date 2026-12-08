import {
  CONSUMER_PROFILE_ERROR_MESSAGES,
  validateConsumerProfile,
  type ConsumerProfileField,
} from '@yo-te-invito/shared/consumer-profile';

/**
 * M3-S2 — Client side of the consumer sign-up rules. It uses the SAME shared contract as the API
 * (`@yo-te-invito/shared/consumer-profile`): the form only anticipates the answer, the server decides (age >= 18).
 *
 * HOTFIX-01: the contract requires ALL fields (`requireAll`), so the names of step 1 must be passed too. Every failure is
 * returned with an explanation: errors of the fields shown in this step (`errors`), errors of step 1 (`accountErrors`)
 * and, as a last resort, a general message (`general`). A failed validation never comes back without any of them.
 */
export type ConsumerFieldErrors = Partial<Record<Exclude<ConsumerProfileField, 'firstName' | 'lastName'>, string>>;
export type ConsumerAccountErrors = Partial<Record<'firstName' | 'lastName', string>>;

/** Shown when a validation error cannot be tied to a visible field. */
export const CONSUMER_STEP_GENERAL_ERROR = 'Revisá los datos ingresados e intentá de nuevo.';

export type ConsumerStepValidation =
  | { ok: true; phone: string; dateOfBirth: string; city: string }
  | { ok: false; errors: ConsumerFieldErrors; accountErrors: ConsumerAccountErrors; general?: string };

export function validateConsumerStep(input: {
  firstName: string;
  lastName: string;
  phone: string;
  dateOfBirth: string;
  city: string;
}): ConsumerStepValidation {
  const result = validateConsumerProfile(
    { firstName: input.firstName, lastName: input.lastName, phone: input.phone, dateOfBirth: input.dateOfBirth, city: input.city },
    { requireAll: true, enforceMinAge: true },
  );
  if (result.ok) {
    return { ok: true, phone: result.value.phone as string, dateOfBirth: result.value.dateOfBirth as string, city: result.value.city as string };
  }
  const errors: ConsumerFieldErrors = {};
  const accountErrors: ConsumerAccountErrors = {};
  let general: string | undefined;
  for (const e of result.errors) {
    const message = CONSUMER_PROFILE_ERROR_MESSAGES[e.code];
    if (e.field === 'phone' || e.field === 'dateOfBirth' || e.field === 'city') errors[e.field] = message;
    else if (e.field === 'firstName' || e.field === 'lastName') accountErrors[e.field] = message;
    else general = CONSUMER_STEP_GENERAL_ERROR;
  }
  return { ok: false, errors, accountErrors, ...(general ? { general } : {}) };
}
