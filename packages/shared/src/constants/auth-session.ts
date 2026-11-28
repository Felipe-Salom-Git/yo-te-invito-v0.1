/**
 * V3.4-E3.2 — Constants for revocable auth sessions and rotating opaque refresh tokens.
 * Constantes para sesiones revocables y rotación segura de refresh tokens opacos.
 */

export const AUTH_CLIENT_TYPES = ['WEB', 'SCANNER'] as const;
export type AuthClientType = (typeof AUTH_CLIENT_TYPES)[number];

/** Short-lived API access token for web portals and discovery (15 minutes). */
export const WEB_ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/** Door shift access token for Scanner PWA so offline windows do not disrupt scanning (12 hours). */
export const SCANNER_ACCESS_TOKEN_TTL_SECONDS = 12 * 60 * 60;

/** Sliding inactivity timeout for web refresh sessions (7 days). */
export const WEB_REFRESH_IDLE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Non-extendable maximum session lifetime for web from initial login (30 days). */
export const WEB_SESSION_ABSOLUTE_TTL_SECONDS = 30 * 24 * 60 * 60;

/** Sliding inactivity timeout for scanner refresh sessions (7 days). */
export const SCANNER_REFRESH_IDLE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Non-extendable maximum session lifetime for scanner from initial login (14 days). */
export const SCANNER_SESSION_ABSOLUTE_TTL_SECONDS = 14 * 24 * 60 * 60;

/**
 * Overlap window (ms) in PostgreSQL allowing legitimate concurrent requests (tabs / instances)
 * carrying the just-rotated generation to receive sibling tokens without false reuse revocation.
 */
export const REFRESH_ROTATION_GRACE_MS = 10_000;

/** Maximum sibling refresh hashes allowed within one concurrent rotation burst. */
export const REFRESH_MAX_CONCURRENT_SIBLINGS = 5;

/** Maximum historical consumed SHA-256 hashes retained per session for deterministic replay detection. */
export const REFRESH_MAX_CONSUMED_HASHES = 32;

/** Client proactive refresh margin before `exp` (web: 2 min; scanner: 30 min). */
export const WEB_PROACTIVE_REFRESH_MARGIN_MS = 2 * 60 * 1000;
export const SCANNER_PROACTIVE_REFRESH_MARGIN_MS = 30 * 60 * 1000;

/**
 * Bounded transition sunset for pre-E3.2 JWTs without `sid` (7d legacy TTL + 1d deploy margin).
 * Always set `AUTH_LEGACY_JWT_UNTIL` explicitly in production `.env` to `<deploy_utc + 8d>`.
 */
export const DEFAULT_LEGACY_JWT_WITHOUT_SID_UNTIL_ISO = '2026-12-06T00:00:00.000Z';

/** Hard ceiling (8 days) from server start so clock skew or misconfiguration cannot leave legacy mode open indefinitely. */
export const MAX_LEGACY_TRANSITION_HORIZON_MS = 8 * 24 * 60 * 60 * 1000;

/** Maximum lifetime accepted for any legacy JWT without `sid` (7 days + 60 s clock skew). */
export const MAX_LEGACY_JWT_LIFETIME_SECONDS = 7 * 24 * 60 * 60 + 60;

export const AUTH_SESSION_REVOKE_REASONS = {
  LOGOUT: 'LOGOUT',
  PASSWORD_CHANGED: 'PASSWORD_CHANGED',
  PASSWORD_RESET: 'PASSWORD_RESET',
  USER_SUSPENDED: 'USER_SUSPENDED',
  USER_DELETED: 'USER_DELETED',
  SCANNER_DEACTIVATED: 'SCANNER_DEACTIVATED',
  TOKEN_REUSE: 'TOKEN_REUSE',
  MAX_LIFETIME_EXCEEDED: 'MAX_LIFETIME_EXCEEDED',
  IDLE_EXPIRED: 'IDLE_EXPIRED',
  ADMIN_REVOKED: 'ADMIN_REVOKED',
} as const;
export type AuthSessionRevokeReason =
  (typeof AUTH_SESSION_REVOKE_REASONS)[keyof typeof AUTH_SESSION_REVOKE_REASONS];

export const AUTH_REFRESH_ERROR_CODES = {
  INVALID_REFRESH_TOKEN: 'INVALID_REFRESH_TOKEN',
  REFRESH_EXPIRED: 'REFRESH_EXPIRED',
  SESSION_MAX_LIFETIME: 'SESSION_MAX_LIFETIME',
  SESSION_REVOKED: 'SESSION_REVOKED',
  REFRESH_TOKEN_REUSED: 'REFRESH_TOKEN_REUSED',
  USER_INACTIVE: 'USER_INACTIVE',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
} as const;
export type AuthRefreshErrorCode =
  (typeof AUTH_REFRESH_ERROR_CODES)[keyof typeof AUTH_REFRESH_ERROR_CODES];
