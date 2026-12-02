import { calculateAge } from '../contacts/calendar-date';
import {
  MIN_COMMERCIAL_AGE,
  type ConsentChannel,
  type EffectiveConsentState,
} from './consent-contract';

/**
 * M2.1-S4 — Commercial eligibility (D-MKT-20, D-MKT-22). Pure decision over facts gathered by the service.
 * Elegibilidad comercial: decisión pura sobre hechos. Separa consentimiento, identidad, edad, contacto y cuenta.
 * Being eligible here does NOT activate any audience: no campaign consumes this yet (D-MKT-24).
 */

export const ELIGIBILITY_REASONS = [
  'CONTACT_NOT_FOUND',
  'CONTACT_UNAVAILABLE',
  'CHANNEL_UNAVAILABLE',
  'IDENTITY_MISSING',
  'IDENTITY_NOT_VERIFIED',
  'SUPPRESSED',
  'CONSENT_VOIDED_BY_SUPPRESSION',
  'NO_CONSENT',
  'CONSENT_PENDING',
  'CONSENT_REVOKED',
  'LEGACY_UNVERIFIED',
  'LEGACY_OPT_OUT_AFTER_GRANT',
  'AGE_UNKNOWN',
  'UNDER_MIN_AGE',
  'ACCOUNT_INACTIVE',
  'ROLE_EXCLUDED',
  'STAFF_ACCOUNT',
] as const;
export type EligibilityReason = (typeof ELIGIBILITY_REASONS)[number];

/** Reasons that are informational about the legacy system and do not by themselves explain an exclusion. */
export const INFORMATIONAL_REASONS: readonly EligibilityReason[] = ['LEGACY_UNVERIFIED'];

export interface EligibilityFacts {
  channel: ConsentChannel;
  /** Whether the channel can operate at all (WhatsApp: no provider and no phone verification yet). */
  channelOperational: boolean;
  contact: { exists: boolean; deletedAt: Date | null; anonymizedAt: Date | null; birthDate: string | null } | null;
  /** Active primary identity of the channel. */
  identity: { id: string; verified: boolean } | null;
  consent: EffectiveConsentState;
  /** Legacy `UserMarketingPreference` of the linked account (read only; it never grants anything). */
  legacy: { emailOptIn: boolean; emailOptOutAt: Date | null } | null;
  /** The account linked to the contact, if any. */
  account: { status: string; deletedAt: Date | null; role: string; hasStaffAccount: boolean; hasScannerAccount: boolean } | null;
  /** The linked account does not resolve in the tenant, or the account that backed the grant is gone (contact unlinked). */
  linkedAccountMissing: boolean;
  referenceDate?: Date;
}

export interface CommercialEligibilityResult {
  eligible: boolean;
  channel: ConsentChannel;
  contactId: string;
  identityId: string | null;
  /** Every failing condition (not just the first), in a stable order. Empty when eligible. */
  reasons: EligibilityReason[];
}

const EXCLUDED_ROLES = ['MARKETING', 'SCANNER'];

/** Pure evaluation. `eligible` only when there is NO reason at all. */
export function evaluateCommercialEligibility(contactId: string, facts: EligibilityFacts): CommercialEligibilityResult {
  const reasons: EligibilityReason[] = [];
  const add = (r: EligibilityReason) => {
    if (!reasons.includes(r)) reasons.push(r);
  };
  const result = (): CommercialEligibilityResult => ({
    eligible: reasons.length === 0,
    channel: facts.channel,
    contactId,
    identityId: facts.identity?.id ?? null,
    reasons,
  });

  if (!facts.contact) {
    add('CONTACT_NOT_FOUND');
    return result();
  }
  if (facts.contact.deletedAt || facts.contact.anonymizedAt) add('CONTACT_UNAVAILABLE');
  if (!facts.channelOperational) add('CHANNEL_UNAVAILABLE');

  // Identity
  if (!facts.identity) add('IDENTITY_MISSING');
  else if (!facts.identity.verified) add('IDENTITY_NOT_VERIFIED');

  // Consent (ledger only). A pending request or a legacy opt-in never enables anything.
  const c = facts.consent;
  if (c.suppressed) add('SUPPRESSED');
  if (c.voidedBySuppression) add('CONSENT_VOIDED_BY_SUPPRESSION');
  if (c.consent === 'REVOKED') add('CONSENT_REVOKED');
  // A pending request is never consent, but it must not void an existing grant either.
  if (c.pendingRequest && c.consent !== 'GRANTED') add('CONSENT_PENDING');
  if (c.consent === 'NOT_GRANTED' && !c.suppressed && !c.voidedBySuppression) add('NO_CONSENT');
  if (c.consent === 'GRANTED' && facts.legacy?.emailOptOutAt && c.grantEvent && facts.legacy.emailOptOutAt.getTime() > c.grantEvent.occurredAt.getTime()) {
    // An old-system unsubscribe made AFTER the new grant wins: bajas anteriores/paralelas no se pierden (D-MKT-24).
    add('LEGACY_OPT_OUT_AFTER_GRANT');
  }
  if (c.consent !== 'GRANTED' && facts.legacy?.emailOptIn) add('LEGACY_UNVERIFIED');

  // Age (D-MKT-20): complete birth date, never persisted, computed now.
  const age = calculateAge(facts.contact.birthDate, facts.referenceDate);
  if (age === null) add('AGE_UNKNOWN');
  else if (age < MIN_COMMERCIAL_AGE) add('UNDER_MIN_AGE');

  // Account
  if (facts.linkedAccountMissing) add('ACCOUNT_INACTIVE');
  if (facts.account) {
    if (facts.account.status !== 'ACTIVE' || facts.account.deletedAt) add('ACCOUNT_INACTIVE');
    if (EXCLUDED_ROLES.includes(facts.account.role) || facts.account.hasScannerAccount) add('ROLE_EXCLUDED');
    if (facts.account.hasStaffAccount) add('STAFF_ACCOUNT');
  }
  return result();
}
