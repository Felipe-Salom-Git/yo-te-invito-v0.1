/**
 * M3-S4 — Shapes returned to the authenticated CONSUMER about his own profile completion and commercial consent.
 * They never carry data of other people, ledger events, suppression reasons or personal values (only field NAMES and the age).
 */
import type { ConsumerProfileFieldName } from './consumer-profile-fields';

export interface ProfileCompletionStatus {
  /** 0..100 over the five personal fields. The commercial consent is NEVER part of it. */
  percent: number;
  complete: boolean;
  fields: Array<{ field: ConsumerProfileFieldName; complete: boolean }>;
  missing: ConsumerProfileFieldName[];
  /** Completed years, derived from the birth date on every call (never persisted); `null` without a valid birth date. */
  age: number | null;
  reminder: {
    /** `false` when the profile is complete or the reminder was postponed ("Ahora no"). */
    visible: boolean;
    snoozedUntil: string | null;
  };
}

export type MeConsentStatus = 'NOT_GRANTED' | 'GRANTED' | 'REVOKED';

export interface MeConsentState {
  /** Current text of the e-mail consent; `null` when none is published (the card is hidden). */
  email: { textVersionId: string; version: number; text: string } | null;
  whatsapp: { available: false };
  status: MeConsentStatus;
  /** `true` when the consent in force was given to the CURRENT text. */
  grantedCurrentText: boolean;
  /** The holder can grant now (verified e-mail, linked contact, a published text and no administrative restriction). */
  canGrant: boolean;
  /** An intent captured at sign-up that still waits for the explicit confirmation. */
  pendingIntent: { confirmable: boolean; expiresAt: string } | null;
  /** Informational ONLY: the legacy subscription is never imported as consent and never pre-checks anything. */
  legacyOptIn: boolean;
}

export type MeConsentActionResult =
  | { status: 'GRANTED' | 'ALREADY_GRANTED' | 'REVOKED' | 'NOTHING_TO_REVOKE' }
  | { status: 'CONFIRMED' }
  | { status: 'NO_INTENT' | 'EXPIRED' | 'TEXT_CHANGED' | 'INVALIDATED' | 'UNAVAILABLE' };
