import type { ConsentChannel } from '../consent/consent-contract';
import type { EligibilityReason } from '../consent/eligibility-contract';
import type { ConsentDisplayStatus, ContactConfirmationState, ContactPopulation } from './contact-filters';

/** Provenance of a personal data point of a contact (precedence ACCOUNT > SUBJECT_DECLARED > CAPTURED; D-MKT-60/62). */
export type ContactDataTrustValue = 'CAPTURED' | 'SUBJECT_DECLARED' | 'ACCOUNT';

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
  /** M5.3: REGISTERED / EXTERNAL / CONVERTED, or `null` = no account and no external capture (e.g. captured by another flow). */
  population: ContactPopulation | null;
  /** M5.3: state of the double opt-in request (from the request table, not the ledger). */
  confirmation: ContactConfirmationState;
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
  /** M5.3: same derivations as the list (the label always equals the filter that selects the contact). */
  population: ContactPopulation | null;
  confirmation: ContactConfirmationState;
  dataTrust: { fullName: ContactDataTrustValue | null; city: ContactDataTrustValue | null; birthDate: ContactDataTrustValue | null };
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
  sources: Indicator<Array<{ source: string | null; count: number }>>;
  eligibleEmail: Indicator<number>;
  withoutConsentEmail: Indicator<number>;
  revokedEmail: Indicator<number>;
  upcomingBirthdaysEligibleEmail: Indicator<number>;
  whatsapp: { status: 'UNAVAILABLE'; reason: string };
}

/** Segment as shown to the team. Counts are NOT part of it: they are computed on demand (`SegmentPreview`). */
export interface SegmentView {
  id: string;
  name: string;
  description: string | null;
  filtersVersion: number;
  /** `null` when the stored filters no longer satisfy the current contract (the segment cannot be used until edited). */
  filters: import('./contact-filters').ContactFilters | null;
  createdAt: string;
  updatedAt: string;
  /** Snapshot taken at creation: it survives the suspension or deletion of the creator account. */
  createdBy: { role: 'ADMIN' | 'MARKETING'; name: string | null; isYou: boolean };
  /** ADMIN edits any segment; MARKETING only the ones it created (D-MKT-33). Enforced again by the server. */
  canEdit: boolean;
}

export interface SegmentListResponse {
  items: SegmentView[];
}

/** Counts of a dynamic segment, computed now. `null` = the calculation could not be completed (never `0` as a stand-in). */
export interface SegmentPreview {
  segmentId: string;
  generatedAt: string;
  calculation: CalculationState;
  /** Contacts that match the filters. */
  matching: number | null;
  /** Contacts that match AND are commercially eligible for Email today. */
  eligibleEmail: number | null;
}

/** Eligible recipients (Email). `total` = eligible; `matchingTotal` = contacts matching the filters, eligible or not. */
export interface RecipientsResponse extends ContactListResponse {
  channel: 'EMAIL';
  segmentId: string | null;
  matchingTotal: number | null;
}
