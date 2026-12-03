import { RECIPIENTS_REQUESTS_PER_WINDOW, RECIPIENTS_ROWS_PER_HOUR, RECIPIENTS_WINDOW_MS } from '@yo-te-invito/shared';
import type { RateRule } from './rate-limit.types';

const MIN = 60_000;
const HOUR = 3_600_000;
const rule = (scope: string, limit: number, windowMs: number): RateRule => Object.freeze({ scope, limit, windowMs });

/**
 * M5-S2 — Every limit of the Marketing area in ONE place (D-MKT-46). Values of M4 are kept; the campaign scopes (M5) are new.
 * Todos los límites del área Marketing en un solo lugar.
 */
export const RATE_RULES = Object.freeze({
  // --- M4 (migrated from per-instance memory) ---
  CONTACTS_LIST: rule('mkt-list', 90, MIN),
  CONTACT_DETAIL: rule('mkt-detail', 40, MIN),
  CONTACTS_STATS: rule('mkt-stats', 20, MIN),
  SEGMENTS_READ: rule('mkt-seg-read', 60, MIN),
  SEGMENTS_WRITE: rule('mkt-seg-write', 20, MIN),
  SEGMENTS_PREVIEW: rule('mkt-seg-preview', 20, MIN),
  RECIPIENTS_REQUESTS: rule('mkt-rcp-req', RECIPIENTS_REQUESTS_PER_WINDOW, RECIPIENTS_WINDOW_MS),
  RECIPIENTS_ROWS: rule('mkt-rcp-rows', RECIPIENTS_ROWS_PER_HOUR, HOUR),
  // --- M5 campaigns ---
  // --- M7 analytics (D-MKT-81): one request per active tab; read-only ---
  ANALYTICS_READ: rule('mkt-analytics', 60, MIN),
  CAMPAIGN_READ: rule('mkt-cmp-read', 120, MIN),
  CAMPAIGN_WRITE: rule('mkt-cmp-write', 60, MIN),
  CAMPAIGN_AUDIENCE_PREVIEW: rule('mkt-cmp-aud', 30, 10 * MIN),
  CAMPAIGN_PREVIEW: rule('mkt-cmp-preview', 60, MIN),
  CAMPAIGN_CONFIRM: rule('mkt-cmp-confirm', 10, 10 * MIN),
  CAMPAIGN_CANCEL: rule('mkt-cmp-cancel', 20, 10 * MIN),
  CAMPAIGN_RESEND: rule('mkt-cmp-resend', 5, HOUR),
  CAMPAIGN_RESEND_RECIPIENTS: rule('mkt-cmp-resend-rows', 200, HOUR),
  TEMPLATE_WRITE: rule('mkt-tpl-write', 60, MIN),
  SENDER_WRITE: rule('mkt-snd-write', 20, MIN),
  PUBLICATION_SEARCH: rule('mkt-pub-search', 60, MIN),
  // --- M5.2 external contacts and imports (D-MKT-57); the per-user / per-tenant import limits are configurable by the operator: see the factories below ---
  EXTERNAL_CONTACT_WRITE: rule('mkt-ext-write', 60, MIN),
  IMPORT_READ: rule('mkt-imp-read', 120, MIN),
  IMPORT_VALIDATE: rule('mkt-imp-validate', 20, HOUR),
  IMPORT_REVIEW: rule('mkt-imp-review', 30, MIN),
  // --- M5.2-S3 double opt-in (D-MKT-61); public keys are hashed technical identifiers, never raw IPs or addresses ---
  DOI_PUBLIC_SIGNUP_IP: rule('doi-signup-ip', 10, HOUR),
  DOI_PUBLIC_PREVIEW_IP: rule('doi-preview-ip', 30, 10 * MIN),
  DOI_PUBLIC_CONFIRM_IP: rule('doi-confirm-ip', 20, 10 * MIN),
  /** Attempts on ONE token (anti guessing of the birth date), for its whole 48 h life. */
  DOI_TOKEN_ATTEMPTS: rule('doi-token', 5, 48 * HOUR),
  DOI_MARKETING_BATCH: rule('doi-mkt-batch', 10, HOUR),
  DOI_MARKETING_ROWS: rule('doi-mkt-rows', 400, HOUR),
  DOI_MARKETING_READ: rule('doi-mkt-read', 60, MIN),
  // --- public unsubscribe (technical, hashed key; best effort, see RateLimiterService.consumeBestEffort) ---
  /** Counts only INVALID tokens per hashed IP (anti-guessing): a VALID unsubscribe is never rate limited (it must not be lost). */
  PUBLIC_UNSUBSCRIBE_INVALID: rule('pub-unsub-invalid', 30, 10 * MIN),
});

/** Daily send budget window (sliding 24 h). The LIMIT is configured per tenant by the operator (default 0 = nothing is sent). */
export const SEND_BUDGET_SCOPE = 'mkt-send-budget';
export const SEND_BUDGET_WINDOW_MS = 24 * HOUR;
export const sendBudgetRule = (dailyBudget: number): RateRule => Object.freeze({ scope: SEND_BUDGET_SCOPE, limit: dailyBudget, windowMs: SEND_BUDGET_WINDOW_MS });

/** Imports confirmed per user per hour (operator-configurable, default 5; D-MKT-57). */
export const importConfirmRule = (perHour: number): RateRule => Object.freeze({ scope: 'mkt-imp-confirm', limit: perHour, windowMs: HOUR });
/** Rows imported per tenant per 24 h (cumulative tenant ceiling, operator-configurable). */
export const importTenantRowsRule = (rowsPerDay: number): RateRule => Object.freeze({ scope: 'mkt-imp-tenant-rows', limit: rowsPerDay, windowMs: 24 * HOUR });

/** Confirmation requests per identity per 24 h (operator-configurable, ceiling 3; keyed by a hash of the address). */
export const doiIdentityRule = (perDay: number): RateRule => Object.freeze({ scope: 'doi-identity', limit: perDay, windowMs: 24 * HOUR });
/** Global (per tenant) daily budget of confirmation requests: 0 = none is requested nor sent (default). */
export const doiBudgetRule = (dailyBudget: number): RateRule => Object.freeze({ scope: 'doi-budget', limit: dailyBudget, windowMs: 24 * HOUR });
