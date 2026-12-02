import type { ContactConfirmationState, ContactPopulation } from '@yo-te-invito/shared';

/**
 * M5.3 (D-MKT-73, D-MKT-74) — PURE derivations shared by the list, the filters and the indicators, so the label of a contact and
 * the filter that selects it can never disagree. No I/O, no clock of its own. Derivaciones puras de población y confirmación.
 */

/** Most specific population of a contact. `null` = no account and no external capture (it came through another flow). */
export function derivePopulation(input: { linkedUserId: string | null; linkedAt: Date | null; firstExternalAt: Date | null }): ContactPopulation | null {
  if (input.linkedUserId) {
    // CONVERTED needs evidence: an external capture strictly BEFORE the link. Without it the contact is simply registered.
    if (input.firstExternalAt && input.linkedAt && input.firstExternalAt < input.linkedAt) return 'CONVERTED';
    return 'REGISTERED';
  }
  return input.firstExternalAt ? 'EXTERNAL' : null;
}

export interface ConfirmationRequestLike {
  status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'INVALIDATED';
  expiresAt: Date;
}

/**
 * State of the double opt-in confirmation of a contact from its REQUESTS (never from the ledger's «pending»):
 * CONFIRMED beats PENDING (live request) beats EXPIRED (lapsed, invalidated or past its expiry) beats NOT_REQUESTED.
 */
export function deriveConfirmation(requests: readonly ConfirmationRequestLike[], now: Date): ContactConfirmationState {
  if (requests.some((r) => r.status === 'CONFIRMED')) return 'CONFIRMED';
  if (requests.some((r) => r.status === 'PENDING' && r.expiresAt > now)) return 'PENDING';
  if (requests.length > 0) return 'EXPIRED';
  return 'NOT_REQUESTED';
}
