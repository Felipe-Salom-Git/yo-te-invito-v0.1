/**
 * M5-S2 (D-MKT-46) — Contracts of the distributed rate limiter.
 * Contratos del limitador distribuido.
 */

/** A named limit. `limit` is expressed in COST units per sliding window (a request costs 1; a page of rows costs its row count). */
export interface RateRule {
  /** Stable operation name; it is part of the key, so rules never share counters. */
  readonly scope: string;
  readonly limit: number;
  readonly windowMs: number;
}

/** Who is being limited. The tenant is ALWAYS part of the key (isolation); `subject` is a user id, or a hashed technical key. */
export interface RateSubject {
  readonly tenantId: string;
  readonly subject: string;
}

export interface StoreConsumeResult {
  readonly allowed: boolean;
  /** Cost units used in the window after this call (when allowed) or before it (when rejected). */
  readonly used: number;
  readonly retryAfterMs: number;
  /** Unique id of this reservation inside the window (sorted-set member). */
  readonly member: string;
  /** Store clock (ms) at which the reservation was recorded. */
  readonly at: number;
}

/** Atomic sliding-window store. The Redis implementation is the production one; the memory store is for tests / explicit local development. */
export interface RateLimitStore {
  consume(key: string, limit: number, windowMs: number, cost: number): Promise<StoreConsumeResult>;
  /** Removes a reservation (an operation that failed after consuming must not charge the user). */
  release(key: string, member: string): Promise<void>;
  /** Replaces a reservation's cost by the real one (e.g. fewer rows delivered than reserved). */
  settle(key: string, member: string, at: number, actualCost: number, windowMs: number): Promise<void>;
  close?(): Promise<void>;
}

export interface Reservation {
  readonly key: string;
  readonly member: string;
  readonly at: number;
  readonly cost: number;
  readonly windowMs: number;
}

export type RateDecision =
  | { ok: true; reservation: Reservation; used: number }
  /** The limit was reached. */
  | { ok: false; reason: 'LIMITED'; retryAfterSeconds: number }
  /** The limiter itself cannot answer (Redis down / not configured): sensitive operations MUST be blocked (fail closed). */
  | { ok: false; reason: 'UNAVAILABLE' };
