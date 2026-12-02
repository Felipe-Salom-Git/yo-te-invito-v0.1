/**
 * M2-S3/S4 — Reusable contract for the centralized contact base (D-MKT-13..18).
 * Internal service contract only: NO endpoint uses it in M2. Registration (M3), "Completá tu perfil" and the future
 * Activities/Rentals forms will build a `ContactCaptureInput` and call the same service.
 * Contrato interno reutilizable; en M2 ningún endpoint ni flujo existente lo usa.
 *
 * Nothing here carries consent: contacts are NOT campaign-eligible (D-MKT-15; consent is M2.1).
 */
import { z } from 'zod';
import { CONTACT_ACQUISITION_SOURCES, CONTACT_CAPTURE_BASES, CONTACT_EVIDENCE_KINDS, EXTERNAL_CAPTURE_CHANNELS, EXTERNAL_CAPTURE_KINDS } from './external-contacts';

/** Kinds a caller may record when capturing a contact (the `ACCOUNT_*` kinds are reserved for the link service). */
export const CONTACT_CAPTURE_KINDS = ['PROFILE_CAPTURE', 'ACTIVITY_INQUIRY', 'RENTAL_INQUIRY', 'GENERIC_CAPTURE', ...EXTERNAL_CAPTURE_KINDS] as const;
export const CONTACT_ACCOUNT_KINDS = ['ACCOUNT_LINK', 'ACCOUNT_SYNC'] as const;
/** Channels a caller may use when capturing (`ACCOUNT` is reserved for the link service). */
export const CONTACT_CAPTURE_CHANNELS = ['REGISTRATION', 'PROFILE', 'ACTIVITY_FORM', 'RENTAL_FORM', 'OTHER', ...EXTERNAL_CAPTURE_CHANNELS] as const;
export const CONTACT_ACCOUNT_CHANNEL = 'ACCOUNT' as const;

export type ContactCaptureKind = (typeof CONTACT_CAPTURE_KINDS)[number];
export type ContactCaptureChannel = (typeof CONTACT_CAPTURE_CHANNELS)[number];

/** Names of the person fields an interaction can report as applied / ignored (never their values). */
export const CONTACT_PERSON_FIELDS = ['fullName', 'email', 'phone', 'city', 'birthDate'] as const;
export type ContactPersonField = (typeof CONTACT_PERSON_FIELDS)[number];

export const CONTACT_LINK_METHOD_VERIFIED_ACCOUNT_EMAIL = 'VERIFIED_ACCOUNT_EMAIL' as const;

/** Upper bound of active phone identities per contact: anonymous captures cannot pile numbers onto a person. */
export const MAX_ACTIVE_PHONE_IDENTITIES = 5;

export const CONTACT_FULL_NAME_MAX = 200;
export const CONTACT_CITY_MAX = 120;

const keyChars = /^[A-Za-z0-9_\-:.]+$/;

/** Raw (not yet normalized) person data. All fields optional: the model admits incomplete data. */
export const contactPersonInputSchema = z
  .object({
    fullName: z.string().max(400).nullish(),
    email: z.string().max(320).nullish(),
    phone: z.string().max(60).nullish(),
    city: z.string().max(300).nullish(),
    /** `YYYY-MM-DD` calendar date. */
    birthDate: z.string().max(10).nullish(),
  })
  .strict();
export type ContactPersonInput = z.infer<typeof contactPersonInputSchema>;

/**
 * Input of the capture service. `tenantId` must come from the server (never from a client body).
 * At least an email or a phone is required: a contact without any identity cannot be deduplicated or reached.
 */
export const contactCaptureInputSchema = z
  .object({
    tenantId: z.string().min(1).max(64),
    kind: z.enum(CONTACT_CAPTURE_KINDS),
    channel: z.enum(CONTACT_CAPTURE_CHANNELS),
    /** Idempotency key chosen by the caller (e.g. a UUID per submission). Unique per tenant and channel. */
    requestKey: z.string().min(8).max(128).regex(keyChars),
    sourceEntityType: z
      .string()
      .max(64)
      .regex(/^[A-Za-z][A-Za-z0-9_]*$/)
      .nullish(),
    sourceEntityId: z.string().max(128).regex(keyChars).nullish(),
    /** Authenticated actor, when there is one. Must belong to `tenantId`. */
    actorUserId: z.string().min(1).max(64).nullish(),
    /** ISO 3166-1 alpha-2 used ONLY to parse national-format phones. Never inferred. */
    defaultPhoneCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullish(),
    person: contactPersonInputSchema,
    /** M5.2 (D-MKT-58): declared provenance of THIS event. A declaration by an employee is not consent nor proof of it. */
    provenance: z
      .object({
        declaredSource: z.enum(CONTACT_ACQUISITION_SOURCES),
        captureBasis: z.enum(CONTACT_CAPTURE_BASES),
        evidenceKind: z.enum(CONTACT_EVIDENCE_KINDS).nullish(),
      })
      .strict()
      .nullish(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasEmail = typeof value.person.email === 'string' && value.person.email.trim() !== '';
    const hasPhone = typeof value.person.phone === 'string' && value.person.phone.trim() !== '';
    if (!hasEmail && !hasPhone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['person'], message: 'EMAIL_OR_PHONE_REQUIRED' });
    }
  });
export type ContactCaptureInput = z.infer<typeof contactCaptureInputSchema>;

/** Input of the account-sync/link service (`User` ↔ `Contact`). `tenantId` from the server. */
export const contactAccountSyncInputSchema = z
  .object({
    tenantId: z.string().min(1).max(64),
    userId: z.string().min(1).max(64),
    requestKey: z.string().min(8).max(128).regex(keyChars),
    defaultPhoneCountry: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullish(),
  })
  .strict();
export type ContactAccountSyncInput = z.infer<typeof contactAccountSyncInputSchema>;

export type ContactCaptureOutcome = 'CONTACT_CREATED' | 'CONTACT_MATCHED' | 'CONTACT_MATCHED_RESTRICTED';
export type ContactAccountOutcome = 'ACCOUNT_LINKED' | 'ACCOUNT_SYNCED';

export type ContactCaptureResult =
  | {
      status: 'OK';
      outcome: ContactCaptureOutcome;
      contactId: string;
      /** `true` when the request key was already processed: nothing was written this time. */
      replayed: boolean;
      appliedFields: ContactPersonField[];
      ignoredFields: ContactPersonField[];
      /** Other contacts of the tenant sharing the phone. Informational (internal review); never merged. */
      possibleDuplicateContactIds: string[];
    }
  | { status: 'BLOCKED_CONTACT_UNAVAILABLE' };

export type ContactAccountIneligibleReason =
  | 'USER_NOT_FOUND'
  | 'USER_INACTIVE'
  | 'ROLE_EXCLUDED'
  | 'STAFF_ACCOUNT'
  | 'EMAIL_MISSING'
  | 'EMAIL_INVALID'
  | 'EMAIL_NOT_VERIFIED';

export type ContactAccountSyncResult =
  | {
      status: 'OK';
      outcome: ContactAccountOutcome;
      contactId: string;
      changed: boolean;
      appliedFields: ContactPersonField[];
      ignoredFields: ContactPersonField[];
    }
  | { status: 'NOT_ELIGIBLE'; reason: ContactAccountIneligibleReason }
  | { status: 'CONFLICT'; reason: 'EMAIL_OWNED_BY_OTHER_CONTACT' | 'CONTACT_LINKED_TO_OTHER_USER' }
  | { status: 'BLOCKED_CONTACT_UNAVAILABLE' };

/** Stable codes of the errors the services throw (a future controller maps them to HTTP). */
export type ContactErrorCode =
  | 'INVALID_INPUT'
  | 'TENANT_NOT_FOUND'
  | 'ACTOR_TENANT_MISMATCH'
  | 'IDEMPOTENCY_CONFLICT'
  | 'CONCURRENCY_EXHAUSTED';
