/**
 * M5.2-S3 — Contracts of the operational double opt-in (D-MKT-60, D-MKT-61). Strict bodies; public responses are UNIFORM (they never
 * tell whether an address exists, is suppressed, was already subscribed or is under age). Nothing here carries a token in a response.
 * Contratos del doble opt-in operativo; las respuestas públicas son uniformes.
 */
import { z } from 'zod';
import { COMMERCIAL_PROMOTIONS_PURPOSE } from './consent-contract';

export const DOI_TOKEN_BYTES = 32;
/** Lifetime ceiling of a confirmation link (the operator can lower it, never raise it). */
export const DOI_MAX_TTL_HOURS = 48;
export const DOI_DEFAULT_PER_IDENTITY_PER_DAY = 3;
/** Contacts a single Marketing call may ask to confirm. */
export const DOI_MAX_BATCH = 200;
export const DOI_SOURCE_CHANNELS = { REQUEST: 'DOI_REQUEST', CONFIRM: 'DOI_CONFIRM' } as const;

/** Opaque 256-bit token, base64url (43 chars). */
export const doiTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** Public, voluntary subscription request: the visitor asks to receive commercial emails (NOT consent yet). */
export const publicSubscriptionBodySchema = z
  .object({
    email: z.string().trim().min(3).max(320),
    firstName: z.string().trim().max(100).optional(),
    /** Explicit request: the box is never pre-checked. */
    requestConfirmation: z.literal(true),
  })
  .strict();
export type PublicSubscriptionBody = z.infer<typeof publicSubscriptionBodySchema>;

export const confirmationPreviewBodySchema = z.object({ token: doiTokenSchema }).strict();
export type ConfirmationPreviewBody = z.infer<typeof confirmationPreviewBodySchema>;

/** The holder's explicit action: birth date (real, 18+), the exact text version seen and the acceptance. */
export const confirmationConfirmBodySchema = z
  .object({
    token: doiTokenSchema,
    textVersionId: z.string().trim().min(1).max(64),
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    accept: z.literal(true),
  })
  .strict();
export type ConfirmationConfirmBody = z.infer<typeof confirmationConfirmBodySchema>;

export const requestConfirmationsBodySchema = z
  .object({
    importId: z.string().trim().min(1).max(64),
    /** How many covered contacts to ask in this call (the server also caps it). */
    limit: z.number().int().min(1).max(DOI_MAX_BATCH).default(DOI_MAX_BATCH),
  })
  .strict();
export type RequestConfirmationsBody = z.infer<typeof requestConfirmationsBodySchema>;

export const confirmationSummaryQuerySchema = z.object({ importId: z.string().trim().min(1).max(64) }).strict();
export type ConfirmationSummaryQuery = z.infer<typeof confirmationSummaryQuerySchema>;

/**
 * Input of `ConsentService.confirmDoubleOptIn`: deliberately NARROW. There is no `proof`, no `actor`, no free channel or source: the only
 * thing that can be written through it is the holder's e-mail confirmation of a request the ledger already knows (D-MKT-60).
 */
export const confirmDoubleOptInInputSchema = z
  .object({
    tenantId: z.string().min(1).max(64),
    contactId: z.string().min(1).max(64),
    identityId: z.string().min(1).max(64),
    channel: z.literal('EMAIL'),
    purpose: z.literal(COMMERCIAL_PROMOTIONS_PURPOSE),
    sourceChannel: z.literal(DOI_SOURCE_CHANNELS.CONFIRM),
    sourceEntityType: z.literal('ContactConfirmationRequest'),
    sourceEntityId: z.string().min(1).max(128),
    requestKey: z.string().min(8).max(128),
    textVersionId: z.string().min(1).max(64),
  })
  .strict();
export type ConfirmDoubleOptInInput = z.infer<typeof confirmDoubleOptInInputSchema>;

// --- responses ---
export interface PublicSubscriptionResponse {
  /** Always the same, whatever happened (anti-enumeration). */
  status: 'RECEIVED';
}

export type ConfirmationPreviewResponse =
  | { valid: true; text: { textVersionId: string; version: number; text: string } }
  /** Invalid, expired, used or unusable for ANY reason: indistinguishable. */
  | { valid: false };

export type ConfirmationConfirmResponse =
  | { status: 'CONFIRMED' }
  /** The wording changed since the person saw it: they must read and accept the new text. */
  | { status: 'TEXT_CHANGED'; text: { textVersionId: string; version: number; text: string } }
  /** Any other reason (invalid link, expired, under 18, suppression, already used…): one generic answer. */
  | { status: 'NOT_COMPLETED' };

export type ConfirmationSkipReason =
  | 'NOT_COVERED'
  | 'NO_ACTIVE_EMAIL'
  | 'ALREADY_GRANTED'
  | 'REVOKED'
  | 'SUPPRESSED'
  | 'RESTRICTED_ACCOUNT'
  | 'UNAVAILABLE'
  | 'PENDING'
  | 'DAILY_LIMIT'
  | 'BUDGET'
  | 'ERROR';

export interface RequestConfirmationsResult {
  importId: string;
  considered: number;
  requested: number;
  skipped: Partial<Record<ConfirmationSkipReason, number>>;
  /** Covered contacts still without a request after this call. */
  remaining: number;
}

export interface ConfirmationSummaryView {
  importId: string;
  evidenceReviewStatus: 'NOT_REQUIRED' | 'PENDING' | 'APPROVED' | 'REJECTED';
  /** `false` while the evidence is not APPROVED: nothing can be requested. */
  canRequest: boolean;
  /** `false` when the double opt-in emails are disabled by configuration (generic; no budget is exposed). */
  sendingAvailable: boolean;
  covered: number;
  pending: number;
  confirmed: number;
  expired: number;
  invalidated: number;
  notRequested: number;
}
