/**
 * M2.1-S4 — Retention and anonymization policy as a PURE contract (D-MKT-19).
 * Política de retención y anonimización: solo contrato puro. NADA lo ejecuta: no hay eliminaciones automáticas.
 *
 * The 12 and 24 months are PRODUCT decisions, not specific legal obligations; the policy needs legal review before
 * it is enabled with real data. MARKETING can neither delete nor anonymize contacts; ADMIN processes requests through
 * authorized, audited procedures (future).
 */

export const RETENTION_MONTHS_NO_ACCOUNT_NO_CONSENT = 12;
export const RETENTION_MONTHS_CONSENT_REVIEW = 24;

export interface RetentionFacts {
  anonymized: boolean;
  /** A holder's or authority's request to delete the data is open. */
  erasureRequested: boolean;
  /** The contact is linked to an active account. */
  hasActiveAccount: boolean;
  /** Effective commercial consent in the ledger. */
  hasCommercialConsent: boolean;
  /** A suppression/unsubscribe must keep being respected after anonymization (minimal record). */
  hasSuppression: boolean;
  /** Economic records (orders, settlements) exist: they keep their own legal retention. */
  hasEconomicRecords: boolean;
  /** Last relevant interaction (or creation when there is none). */
  lastRelevantActivityAt: Date;
}

export type RetentionAction =
  | 'ALREADY_ANONYMIZED'
  | 'PROCESS_ERASURE_REQUEST'
  | 'RETAIN'
  | 'REVIEW_FOR_ANONYMIZATION';

export interface RetentionAssessment {
  action: RetentionAction;
  /** When the next review/anonymization candidacy starts (null when it does not apply). */
  reviewDueAt: Date | null;
  /** Keep only the minimal information needed to honor the unsubscribe/suppression. */
  keepMinimalSuppressionRecord: boolean;
  /** Anonymize or suppress personal data, but economic records keep their own retention. */
  economicRetentionApplies: boolean;
  /** Always false: this contract recommends, it never deletes or anonymizes. */
  executes: false;
}

/** Calendar months added in UTC (day clamped to the target month length). */
export function addMonthsUtc(date: Date, months: number): Date {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1, date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}

export function classifyContactRetention(facts: RetentionFacts, now: Date): RetentionAssessment {
  const common = {
    keepMinimalSuppressionRecord: facts.hasSuppression,
    economicRetentionApplies: facts.hasEconomicRecords,
    executes: false as const,
  };
  if (facts.anonymized) return { ...common, action: 'ALREADY_ANONYMIZED', reviewDueAt: null };
  if (facts.erasureRequested) {
    // Suppression or anonymization, unless a legal retention obligation applies; a baja is always kept minimally.
    return { ...common, action: 'PROCESS_ERASURE_REQUEST', reviewDueAt: null, keepMinimalSuppressionRecord: true };
  }
  if (facts.hasActiveAccount) return { ...common, action: 'RETAIN', reviewDueAt: null };
  const months = facts.hasCommercialConsent ? RETENTION_MONTHS_CONSENT_REVIEW : RETENTION_MONTHS_NO_ACCOUNT_NO_CONSENT;
  const reviewDueAt = addMonthsUtc(facts.lastRelevantActivityAt, months);
  return { ...common, action: reviewDueAt.getTime() <= now.getTime() ? 'REVIEW_FOR_ANONYMIZATION' : 'RETAIN', reviewDueAt };
}
