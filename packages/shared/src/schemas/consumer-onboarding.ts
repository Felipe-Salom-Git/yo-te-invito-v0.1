import { z } from 'zod';
import { commercialConsentIntentSchema } from './consumer-consent-intent';
import { signupLegalAcceptanceSchema } from './me-legal';

/**
 * M3-S2 — Google onboarding for NEW consumer accounts (D-MKT-27). The identity (email) never comes from this body:
 * it comes from the ticket issued after the Google `id_token` was verified. Personal data is validated again on the
 * server with `@yo-te-invito/shared/consumer-profile`.
 * La identidad sale del ticket (id_token verificado), nunca del cuerpo.
 */
export const GOOGLE_ONBOARDING_TICKET_TTL_MINUTES = 15;
export const googleOnboardingTicketSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const googleOnboardingCompleteRequestSchema = z
  .object({
    ticket: googleOnboardingTicketSchema,
    firstName: z.string().max(200),
    lastName: z.string().max(200),
    phone: z.string().max(40),
    city: z.string().max(200),
    dateOfBirth: z.string().max(10),
    signupLegalAcceptance: signupLegalAcceptanceSchema,
    commercialConsent: commercialConsentIntentSchema.optional(),
  })
  .strict();
export type GoogleOnboardingCompleteRequest = z.infer<typeof googleOnboardingCompleteRequestSchema>;

/** `POST /auth/google` answer for an account that does not exist yet: no user and no session were created. */
export const googleOnboardingRequiredResponseSchema = z.object({
  onboardingRequired: z.literal(true),
  ticket: googleOnboardingTicketSchema,
  email: z.string().email(),
});
export type GoogleOnboardingRequiredResponse = z.infer<typeof googleOnboardingRequiredResponseSchema>;

export const googleOnboardingCompleteResponseSchema = z.object({ completed: z.literal(true) });
export type GoogleOnboardingCompleteResponse = z.infer<typeof googleOnboardingCompleteResponseSchema>;
