import { z } from 'zod';
import { CONSENT_CHANNELS, COMMERCIAL_PROMOTIONS_PURPOSE } from './consent-contract';

/**
 * M3-S4 (D-MKT-29) — ADMIN-only management of the commercial consent text versions. The tenant and the actor never come from
 * the body: they come from the authenticated ADMIN. A published version is immutable (exact text + sha-256).
 */
export const publishConsentTextBodySchema = z
  .object({
    channel: z.enum(CONSENT_CHANNELS).default('EMAIL'),
    purpose: z.literal(COMMERCIAL_PROMOTIONS_PURPOSE).default(COMMERCIAL_PROMOTIONS_PURPOSE),
    text: z.string().max(4000).refine((v) => v.trim() !== '', 'El texto no puede estar vacío'),
  })
  .strict();
export type PublishConsentTextBody = z.infer<typeof publishConsentTextBodySchema>;

export const consentTextListQuerySchema = z
  .object({
    channel: z.enum(CONSENT_CHANNELS).default('EMAIL'),
    purpose: z.literal(COMMERCIAL_PROMOTIONS_PURPOSE).default(COMMERCIAL_PROMOTIONS_PURPOSE),
  })
  .strict();
export type ConsentTextListQuery = z.infer<typeof consentTextListQuerySchema>;

/** Body of `PUT /me/consent/email`: the holder grants or revokes; nothing else is chosen by the client. */
export const meConsentEmailBodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('GRANT'), textVersionId: z.string().min(1).max(64) }).strict(),
  z.object({ action: z.literal('REVOKE') }).strict(),
]);
export type MeConsentEmailBody = z.infer<typeof meConsentEmailBodySchema>;
