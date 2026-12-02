import type { MarketingRecipientStatus } from './lifecycle';

/**
 * M5-S3 (D-MKT-42) — Retry policy and outcome classification of a send attempt, PURE. Priority: recover from failures and from
 * UNCERTAIN results (accepting the residual risk of duplicates), but never retry what the provider accepted, never retry a
 * confirmed permanent rejection of the recipient, never loop forever, and NEVER suppress a contact because of OUR problems
 * (authentication, configuration, provider or quota). Política de reintentos y clasificación del resultado de un intento.
 */
export interface RetryPolicy {
  /** Total attempts per recipient, the first one included. */
  maxAttempts: number;
  baseDelayMs: number;
  factor: number;
  maxDelayMs: number;
  /** After `scheduledAt + deliveryWindowMs` nothing is attempted any more. */
  deliveryWindowMs: number;
}

/** Conservative values for local development; the operator can change them with the environment (bounded). */
export const DEFAULT_RETRY_POLICY: Readonly<RetryPolicy> = Object.freeze({
  maxAttempts: 3,
  baseDelayMs: 300_000,
  factor: 4,
  maxDelayMs: 6 * 3_600_000,
  deliveryWindowMs: 48 * 3_600_000,
});

function bounded(raw: string | undefined, min: number, max: number, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/** Reads the configurable limits (MARKETING_EMAIL_MAX_ATTEMPTS, _RETRY_BASE_SECONDS, _RETRY_FACTOR, _RETRY_MAX_SECONDS, _DELIVERY_WINDOW_HOURS). Out-of-range values fall back to the defaults. */
export function parseRetryPolicy(env: Record<string, string | undefined>): RetryPolicy {
  const d = DEFAULT_RETRY_POLICY;
  const maxAttempts = bounded(env.MARKETING_EMAIL_MAX_ATTEMPTS, 1, 6, d.maxAttempts);
  const baseDelayMs = bounded(env.MARKETING_EMAIL_RETRY_BASE_SECONDS, 30, 3_600, d.baseDelayMs / 1000) * 1000;
  const factor = bounded(env.MARKETING_EMAIL_RETRY_FACTOR, 2, 6, d.factor);
  const maxDelayMs = Math.max(baseDelayMs, bounded(env.MARKETING_EMAIL_RETRY_MAX_SECONDS, 60, 86_400, d.maxDelayMs / 1000) * 1000);
  const deliveryWindowMs = bounded(env.MARKETING_EMAIL_DELIVERY_WINDOW_HOURS, 1, 72, d.deliveryWindowMs / 3_600_000) * 3_600_000;
  return { maxAttempts, baseDelayMs, factor, maxDelayMs, deliveryWindowMs };
}

/** Delay before the attempt that follows `attemptsMade` attempts (1 → base, 2 → base·factor, …), capped. */
export function retryDelayMs(policy: RetryPolicy, attemptsMade: number): number {
  const n = Math.max(1, attemptsMade);
  return Math.min(policy.baseDelayMs * policy.factor ** (n - 1), policy.maxDelayMs);
}

/** What the mail provider told us (additive field of the provider result; `UNKNOWN` when it cannot tell). */
export const SEND_FAILURE_KINDS = ['RECIPIENT_REJECTED', 'AUTH', 'CONFIG', 'QUOTA', 'TEMPORARY', 'CONNECTION', 'TIMEOUT', 'UNKNOWN'] as const;
export type SendFailureKind = (typeof SEND_FAILURE_KINDS)[number];

export const SEND_RESULTS = ['ACCEPTED', 'TEMPORARY', 'PERMANENT_RECIPIENT', 'PERMANENT_PROVIDER', 'UNCERTAIN', 'INTERRUPTED'] as const;
export type SendResult = (typeof SEND_RESULTS)[number];

export type ProviderOutcome = { ok: true } | { ok: false; kind: SendFailureKind };

export function classifySendOutcome(outcome: ProviderOutcome): SendResult {
  if (outcome.ok) return 'ACCEPTED';
  switch (outcome.kind) {
    case 'RECIPIENT_REJECTED':
      return 'PERMANENT_RECIPIENT';
    case 'AUTH':
    case 'CONFIG':
    case 'QUOTA':
      return 'PERMANENT_PROVIDER';
    case 'TEMPORARY':
    case 'CONNECTION':
      // the connection or the command failed before the message was handed over: nothing was accepted
      return 'TEMPORARY';
    default:
      // TIMEOUT / UNKNOWN: we cannot know whether the provider accepted it
      return 'UNCERTAIN';
  }
}

export interface AttemptDecision {
  status: MarketingRecipientStatus;
  lastResult: SendResult;
  failureCode: string | null;
  nextAttemptAt: number | null;
  /** Only a CONFIRMED permanent rejection of the recipient may become a HARD_BOUNCE suppression. */
  suppressHardBounce: boolean;
}

/**
 * Decision after one attempt. `attemptsMade` includes the attempt just finished. `deadline` = scheduledAt + deliveryWindow.
 * ACCEPTED is final; a permanent recipient rejection is final; the rest is retried while attempts and the window allow.
 */
export function decideAfterAttempt(input: { policy: RetryPolicy; result: SendResult; attemptsMade: number; now: number; deadline: number; failureCode?: string | null }): AttemptDecision {
  const { policy, result, attemptsMade, now, deadline } = input;
  const code = input.failureCode ?? null;
  if (result === 'ACCEPTED') return { status: 'SENT', lastResult: result, failureCode: null, nextAttemptAt: null, suppressHardBounce: false };
  if (result === 'PERMANENT_RECIPIENT') return { status: 'FAILED', lastResult: result, failureCode: code ?? 'RECIPIENT_REJECTED', nextAttemptAt: null, suppressHardBounce: true };
  const nextAt = now + retryDelayMs(policy, attemptsMade);
  const canRetry = attemptsMade < policy.maxAttempts && nextAt <= deadline;
  // An UNCERTAIN result keeps its explicit status (so it is never mistaken for a confirmed failure) even when it is exhausted.
  const status: MarketingRecipientStatus = result === 'UNCERTAIN' || result === 'INTERRUPTED' ? 'UNCERTAIN' : canRetry ? 'PENDING' : 'FAILED';
  return { status, lastResult: result, failureCode: code, nextAttemptAt: canRetry ? nextAt : null, suppressHardBounce: false };
}
