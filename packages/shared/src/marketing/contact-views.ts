import type { ConsentChannel } from '../consent/consent-contract';
import type { EligibilityReason } from '../consent/eligibility-contract';
import type { ConsentDisplayStatus } from './contact-filters';

/**
 * M4-S2 — Response shapes of the Marketing contacts API. The frontend only RENDERS these: eligibility, reasons and consent
 * statuses are decided in the backend (D-MKT-32); nothing here is a rule to be re-implemented in the UI.
 */

/** Display status of the consent of ONE channel. Precedence: SUPPRESSED > REVOKED > GRANTED > PENDING > LEGACY_UNVERIFIED > NONE. */
export function deriveConsentDisplayStatus(input: {
  consent: 'NOT_GRANTED' | 'GRANTED' | 'REVOKED';
  suppressed: boolean;
  pending: boolean;
  reasons: readonly EligibilityReason[];
}): ConsentDisplayStatus {
  if (input.suppressed) return 'SUPPRESSED';
  if (input.consent === 'REVOKED') return 'REVOKED';
  if (input.consent === 'GRANTED') return 'GRANTED';
  if (input.pending) return 'PENDING';
  if (input.reasons.includes('LEGACY_UNVERIFIED')) return 'LEGACY_UNVERIFIED';
  return 'NONE';
}

export type CalculationState = { complete: true } | { complete: false; reason: 'CANDIDATE_LIMIT_EXCEEDED'; limit: number };

export interface ChannelEligibilityView {
  channel: ConsentChannel;
  eligible: boolean;
  consentStatus: ConsentDisplayStatus;
  reasons: EligibilityReason[];
}

export interface ContactListItem {
  id: string;
  fullName: string | null;
  city: string | null;
  age: number | null;
  createdAt: string;
  /** `sourceChannel` of the first interaction; `null` = no data (never invented). */
  origin: string | null;
  hasAccount: boolean;
  emailMasked: string | null;
  phoneMasked: string | null;
  emailVerified: boolean;
  email: ChannelEligibilityView;
  whatsapp: ChannelEligibilityView;
}

export interface ContactListResponse {
  calculation: CalculationState;
  items: ContactListItem[];
  /** `null` when the calculation could not be completed (never `0` as a stand-in). */
  total: number | null;
  page: number;
  limit: number;
  hasMore: boolean;
}

export interface ContactIdentityView {
  id: string;
  type: 'EMAIL' | 'PHONE';
  value: string;
  isPrimary: boolean;
  verified: boolean;
  verifiedAt: string | null;
  retired: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface ContactChannelDetail extends ChannelEligibilityView {
  /** A registration intention is waiting for the holder's confirmation (never a consent). */
  pendingIntent: boolean;
  /** Legacy opt-in of the linked account (informational; it never grants anything). `null` = no legacy record. */
  legacyOptIn: boolean | null;
  grantedAt: string | null;
  suppressed: boolean;
}

export interface ContactInteractionView {
  id: string;
  kind: string;
  sourceChannel: string;
  sourceEntityType: string | null;
  outcome: string;
  appliedFields: string[];
  ignoredFields: string[];
  occurredAt: string;
}

export interface ContactDetail {
  id: string;
  fullName: string | null;
  city: string | null;
  birthDate: string | null;
  age: number | null;
  createdAt: string;
  linkedAt: string | null;
  origin: string | null;
  lastInteractionAt: string | null;
  hasAccount: boolean;
  dataTrust: { fullName: 'CAPTURED' | 'ACCOUNT' | null; city: 'CAPTURED' | 'ACCOUNT' | null; birthDate: 'CAPTURED' | 'ACCOUNT' | null };
  identities: ContactIdentityView[];
  channels: { email: ContactChannelDetail; whatsapp: ContactChannelDetail };
  interactions: ContactInteractionView[];
}

export interface ContactHistoryResponse {
  items: ContactInteractionView[];
  page: number;
  limit: number;
  hasMore: boolean;
}

export type Indicator<T> =
  | { status: 'OK'; value: T }
  | { status: 'NOT_COMPUTABLE'; reason: 'CANDIDATE_LIMIT_EXCEEDED'; limit: number }
  | { status: 'UNAVAILABLE'; reason: string };

export interface MarketingContactStats {
  generatedAt: string;
  /** Contacts captured in the base. NOT the number of registered users (the link is lazy and has no backfill). */
  totalContacts: number;
  newLast30Days: number;
  linkedToAccount: number;
  withoutAccount: number;
  /** `source: null` groups contacts without interactions («sin dato»). */
  sources: Array<{ source: string | null; count: number }>;
  eligibleEmail: Indicator<number>;
  withoutConsentEmail: Indicator<number>;
  revokedEmail: Indicator<number>;
  upcomingBirthdaysEligibleEmail: Indicator<number>;
  whatsapp: { status: 'UNAVAILABLE'; reason: string };
}
