import { z } from 'zod';

/**
 * M2.1 — Contracts of the centralized commercial consent ledger (D-MKT-19..24).
 * Contratos del libro centralizado de consentimientos comerciales. Sin IP, user agent, tokens ni payloads libres.
 */

export const CONSENT_CHANNELS = ['EMAIL', 'WHATSAPP'] as const;
export type ConsentChannel = (typeof CONSENT_CHANNELS)[number];

export const CONSENT_ACTIONS = ['REQUESTED', 'GRANTED', 'REVOKED', 'SUPPRESSED', 'SUPPRESSION_LIFTED', 'REQUEST_INVALIDATED'] as const;
export type ConsentAction = (typeof CONSENT_ACTIONS)[number];

/** MARKETING is deliberately not an actor type: it can never write to the ledger (D-MKT-21). */
export const CONSENT_ACTOR_TYPES = ['SUBJECT', 'ADMIN', 'SYSTEM'] as const;
export type ConsentActorType = (typeof CONSENT_ACTOR_TYPES)[number];

/** Proof that the holder himself performed the grant. ADMIN/SYSTEM can never provide it. */
export const CONSENT_SUBJECT_PROOFS = ['ACCOUNT_SESSION', 'DOUBLE_OPT_IN'] as const;
export type ConsentSubjectProof = (typeof CONSENT_SUBJECT_PROOFS)[number];

export const COMMERCIAL_PROMOTIONS_PURPOSE = 'COMMERCIAL_PROMOTIONS';
/** D-MKT-20: minimum age (in completed years) for commercial communications and new public registrations. */
export const MIN_COMMERCIAL_AGE = 18;

/** Operational / administrative suppression reasons (structured codes, never free text). An unsubscribe by the holder is a REVOCATION, not a suppression. */
export const SUPPRESSION_REASON_CODES = [
  'ADMIN_DO_NOT_CONTACT',
  'HARD_BOUNCE',
  'SPAM_COMPLAINT',
  'LEGAL_REQUEST',
  'DATA_ERASURE_REQUEST',
] as const;
export type SuppressionReasonCode = (typeof SUPPRESSION_REASON_CODES)[number];

export const SUPPRESSION_LIFT_REASON_CODES = ['SUPPRESSION_ERROR', 'SUBJECT_REQUEST_VERIFIED', 'LEGAL_REVIEW_CLEARED'] as const;
export type SuppressionLiftReasonCode = (typeof SUPPRESSION_LIFT_REASON_CODES)[number];

export type ConsentErrorCode =
  | 'INVALID_INPUT'
  | 'TENANT_NOT_FOUND'
  | 'CONTACT_NOT_FOUND'
  | 'CONTACT_UNAVAILABLE'
  | 'IDENTITY_NOT_FOUND'
  | 'IDENTITY_NOT_VERIFIED'
  | 'TEXT_VERSION_NOT_FOUND'
  | 'TEXT_VERSION_SUPERSEDED'
  | 'ACTOR_NOT_ALLOWED'
  | 'ACTOR_TENANT_MISMATCH'
  | 'SUBJECT_PROOF_REQUIRED'
  | 'PROOF_NOT_SUPPORTED'
  | 'CHANNEL_UNAVAILABLE'
  | 'SUPPRESSED'
  | 'NO_SUPPRESSION_TO_LIFT'
  | 'NOTHING_TO_REVOKE'
  | 'NO_PENDING_REQUEST'
  | 'IDEMPOTENCY_CONFLICT'
  | 'CONCURRENCY_EXHAUSTED';

const codeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,63}$/);
const idSchema = z.string().min(1).max(64);

const baseSchema = z.object({
  tenantId: idSchema,
  contactId: idSchema,
  channel: z.enum(CONSENT_CHANNELS),
  purpose: codeSchema.default(COMMERCIAL_PROMOTIONS_PURPOSE),
  /** Where the action comes from (e.g. `ACCOUNT_PROFILE`); a code, not free text. */
  sourceChannel: codeSchema,
  sourceEntityType: z.string().min(1).max(64).nullish(),
  sourceEntityId: z.string().min(1).max(128).nullish(),
  /** Idempotency key (server-bound by the caller, see docs/modules/contacts.md). */
  requestKey: z.string().min(8).max(128),
  /** Identity concerned; when omitted the contact's active primary identity of the channel is used. */
  identityId: idSchema.nullish(),
});

/** The holder (or his site form) asks for consent: PENDING, never an authorization. */
export const requestConsentInputSchema = baseSchema.extend({ textVersionId: idSchema }).strict();
export type RequestConsentInput = z.input<typeof requestConsentInputSchema>;

/** Explicit grant by the holder with proof. `actorUserId` is the authenticated account for `ACCOUNT_SESSION`. */
export const grantConsentInputSchema = baseSchema
  .extend({
    textVersionId: idSchema,
    proof: z.enum(CONSENT_SUBJECT_PROOFS),
    actorUserId: idSchema.nullish(),
  })
  .strict();
export type GrantConsentInput = z.input<typeof grantConsentInputSchema>;

/** Voluntary revocation by the holder (or recorded by an ADMIN on his verified request). */
export const revokeConsentInputSchema = baseSchema
  .extend({
    actorType: z.enum(['SUBJECT', 'ADMIN']),
    actorUserId: idSchema.nullish(),
  })
  .strict();
export type RevokeConsentInput = z.input<typeof revokeConsentInputSchema>;

/** Administrative / operational suppression of a contact on a channel. Never lifted by a new grant. */
export const suppressConsentInputSchema = baseSchema
  .extend({
    actorType: z.enum(CONSENT_ACTOR_TYPES),
    actorUserId: idSchema.nullish(),
    reasonCode: z.enum(SUPPRESSION_REASON_CODES),
  })
  .strict();
export type SuppressConsentInput = z.input<typeof suppressConsentInputSchema>;

/** Authorized lifting of a suppression: ADMIN only. It grants NO consent. */
export const liftSuppressionInputSchema = baseSchema
  .extend({
    actorUserId: idSchema,
    reasonCode: z.enum(SUPPRESSION_LIFT_REASON_CODES),
  })
  .strict();
export type LiftSuppressionInput = z.input<typeof liftSuppressionInputSchema>;

export type ConsentRecordResult =
  | { status: 'OK'; eventId: string; action: ConsentAction; streamSeq: number; replayed: boolean }
  | { status: 'NOOP'; reason: 'ALREADY_SUPPRESSED' | 'ALREADY_REVOKED' | 'ALREADY_GRANTED' | 'NOTHING_TO_REVOKE' };

/** Facts of a ledger event needed to derive the effective state (no personal data). */
export interface ConsentEventFacts {
  id: string;
  identityId: string;
  action: ConsentAction;
  streamSeq: number;
  occurredAt: Date;
  subjectProof: ConsentSubjectProof | null;
  textVersionId: string | null;
}

export type EffectiveConsent = 'NOT_GRANTED' | 'GRANTED' | 'REVOKED';

export interface EffectiveConsentState {
  consent: EffectiveConsent;
  /** A request is waiting for confirmation: NEVER enables communications. */
  pendingRequest: boolean;
  /** A suppression is in force for the contact on the channel (all identities). */
  suppressed: boolean;
  /** A grant exists but a later suppression voided it (lifting the suppression does not revive it). */
  voidedBySuppression: boolean;
  /** The event backing `GRANTED` (evidence), if any. */
  grantEvent: Pick<ConsentEventFacts, 'id' | 'occurredAt' | 'subjectProof' | 'textVersionId' | 'streamSeq'> | null;
}

/**
 * Derives the effective consent state of an identity from the events of its (tenant, contact, channel) stream.
 * Precedence (D-MKT-21): suppression in force > last consent-bearing event (GRANTED/REVOKED) of the identity.
 * A grant is only effective when it is LATER than the last suppression; a pending request never counts.
 * `events` must be the whole stream of the contact+channel (suppression is per contact, consent per identity).
 */
export function deriveEffectiveConsent(events: readonly ConsentEventFacts[], identityId: string | null): EffectiveConsentState {
  const stream = [...events].sort((a, b) => a.streamSeq - b.streamSeq);

  let lastSuppressionEvent: ConsentEventFacts | null = null; // last SUPPRESSED or SUPPRESSION_LIFTED
  let lastSuppressedSeq = 0;
  for (const e of stream) {
    if (e.action === 'SUPPRESSED') {
      lastSuppressedSeq = e.streamSeq;
      lastSuppressionEvent = e;
    } else if (e.action === 'SUPPRESSION_LIFTED') {
      lastSuppressionEvent = e;
    }
  }
  const suppressed = lastSuppressionEvent?.action === 'SUPPRESSED';

  let lastConsent: ConsentEventFacts | null = null; // last GRANTED / REVOKED of the identity
  let pendingRequest = false;
  for (const e of stream) {
    if (identityId === null || e.identityId !== identityId) continue;
    if (e.action === 'GRANTED' || e.action === 'REVOKED') {
      lastConsent = e;
      pendingRequest = false;
    } else if (e.action === 'REQUESTED') {
      pendingRequest = true;
    } else if (e.action === 'REQUEST_INVALIDATED') {
      pendingRequest = false;
    }
  }

  if (lastConsent?.action === 'REVOKED') {
    return { consent: 'REVOKED', pendingRequest, suppressed, voidedBySuppression: false, grantEvent: null };
  }
  if (lastConsent?.action === 'GRANTED') {
    const voided = lastConsent.streamSeq < lastSuppressedSeq;
    if (voided || suppressed) {
      return { consent: 'NOT_GRANTED', pendingRequest, suppressed, voidedBySuppression: voided, grantEvent: null };
    }
    const { id, occurredAt, subjectProof, textVersionId, streamSeq } = lastConsent;
    return { consent: 'GRANTED', pendingRequest, suppressed, voidedBySuppression: false, grantEvent: { id, occurredAt, subjectProof, textVersionId, streamSeq } };
  }
  return { consent: 'NOT_GRANTED', pendingRequest, suppressed, voidedBySuppression: false, grantEvent: null };
}

/**
 * Contract of the FUTURE double opt-in (D-MKT-23). Documentation as code: nothing here is operational — there are no
 * endpoints, emails or token tables in M2.1, and a `DOUBLE_OPT_IN` grant is rejected until they exist.
 */
export const DOUBLE_OPT_IN_TOKEN_REQUIREMENTS = {
  /** CSPRNG token of at least this many bits; only its hash is stored, never the token. */
  minEntropyBits: 256,
  storeOnlyHash: true,
  singleUse: true,
  /** Mandatory expiry; the TTL is fixed when it is implemented (proposal: ≤ 72 h). */
  mandatoryExpiry: true,
  /** The token is bound to all of these; a mismatch invalidates it. */
  boundTo: ['tenantId', 'contactId', 'identityId', 'channel', 'purpose', 'textVersionId'],
  idempotentConfirmation: true,
  /** Uniform responses: confirming or requesting must not reveal whether a contact exists. */
  antiEnumeration: true,
  rateLimitAndAbuseControl: true,
  /** A new request invalidates previous pending ones (`REQUEST_INVALIDATED`). */
  invalidatesPreviousRequests: true,
  /** A pending request never enables commercial communications; GRANTED exists only after confirmation. */
  pendingNeverEnables: true,
} as const;

/** What a future confirmation component must hand to the ledger after validating a token (not used yet). */
export interface DoubleOptInConfirmation {
  tenantId: string;
  contactId: string;
  identityId: string;
  channel: ConsentChannel;
  purpose: string;
  textVersionId: string;
  requestEventId: string;
  confirmedAt: Date;
}
