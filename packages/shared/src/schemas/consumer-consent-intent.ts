import { z } from 'zod';

/**
 * M3-S2 — Commercial consent INTENT captured at sign-up (D-MKT-26). It is never a consent: the holder must confirm it
 * from an authenticated session after verifying the email. Only EMAIL exists (WhatsApp is disabled, D-MKT-3).
 * Intención de consentimiento del registro: nunca es un consentimiento; se confirma después de verificar el email.
 */
export const commercialConsentIntentSchema = z
  .object({
    email: z.object({ textVersionId: z.string().min(1).max(64) }).strict().optional(),
  })
  .strict();
export type CommercialConsentIntentInput = z.infer<typeof commercialConsentIntentSchema>;

/** Intent lifetime: at most 30 days (D-MKT-26). */
export const CONSENT_INTENT_TTL_DAYS = 30;
export const CONSENT_INTENT_STATUSES = ['PENDING', 'CONFIRMED', 'EXPIRED', 'INVALIDATED'] as const;
export type ConsentIntentStatus = (typeof CONSENT_INTENT_STATUSES)[number];
