import * as crypto from 'crypto';
import {
  DEFAULT_LEGACY_JWT_WITHOUT_SID_UNTIL_ISO,
  MAX_LEGACY_JWT_LIFETIME_SECONDS,
  MAX_LEGACY_TRANSITION_HORIZON_MS,
  REFRESH_MAX_CONCURRENT_SIBLINGS,
  REFRESH_MAX_CONSUMED_HASHES,
  REFRESH_ROTATION_GRACE_MS,
  SCANNER_ACCESS_TOKEN_TTL_SECONDS,
  SCANNER_REFRESH_IDLE_TTL_SECONDS,
  SCANNER_SESSION_ABSOLUTE_TTL_SECONDS,
  WEB_ACCESS_TOKEN_TTL_SECONDS,
  WEB_REFRESH_IDLE_TTL_SECONDS,
  WEB_SESSION_ABSOLUTE_TTL_SECONDS,
  type AuthClientType,
} from '@yo-te-invito/shared';

/**
 * V3.4-E3.2 — Pure helpers for opaque refresh token hashing, multi-instance rotation
 * state evaluation, non-extendable max lifetime, and bounded legacy `sid`-less transition.
 * Utilidades puras para hashing SHA-256, rotación multi-instancia y transición legacy acotada.
 */

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
const REFRESH_SECRET_REGEX = /^[A-Za-z0-9_-]{32,128}$/;
const SHA256_HEX_REGEX = /^[0-9a-f]{64}$/;

export type ParsedOpaqueRefreshToken = {
  sessionId: string;
  secret: string;
  secretHash: string;
};

export type SessionTtlConfig = {
  accessTtlSeconds: number;
  idleTtlMs: number;
  absoluteTtlMs: number;
  graceWindowMs: number;
};

export type StoredRotationState = {
  generation: number;
  tokenHash: string;
  activeGenerationHashes: string[];
  previousGeneration: number | null;
  previousHashes: string[];
  consumedHashes: string[];
  graceUntilMs: number | null;
};

export type NextRotationState = StoredRotationState;

export type RefreshRotationDecision =
  | { kind: 'rotate_next_generation'; nextState: NextRotationState }
  | { kind: 'issue_concurrent_sibling'; nextState: NextRotationState }
  | { kind: 'revoke_token_reuse' }
  | { kind: 'reject_invalid_secret' };

export function createOpaqueRefreshSecret(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashRefreshSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

export function formatOpaqueRefreshToken(sessionId: string, secret: string): string {
  return `${sessionId}.${secret}`;
}

/**
 * Parses `<sessionId>.<secret>` without ever logging or echoing the secret.
 * Returns `null` on malformed tokens (e.g. an access JWT mistakenly sent to `/auth/refresh`).
 */
export function parseOpaqueRefreshToken(rawToken: unknown): ParsedOpaqueRefreshToken | null {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0 || trimmed.indexOf('.', dotIndex + 1) !== -1) {
    return null;
  }
  const sessionId = trimmed.slice(0, dotIndex);
  const secret = trimmed.slice(dotIndex + 1);
  if (!SESSION_ID_REGEX.test(sessionId) || !REFRESH_SECRET_REGEX.test(secret)) {
    return null;
  }
  return {
    sessionId,
    secret,
    secretHash: hashRefreshSecret(secret),
  };
}

export function normalizeStoredHashList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && SHA256_HEX_REGEX.test(item)) {
      result.push(item);
    }
  }
  return result;
}

export function timingSafeHashEquals(aHex: string, bHex: string): boolean {
  if (!SHA256_HEX_REGEX.test(aHex) || !SHA256_HEX_REGEX.test(bHex)) return false;
  const bufA = Buffer.from(aHex, 'hex');
  const bufB = Buffer.from(bHex, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Constant-pass scan across a bounded SHA-256 hex list without early return. */
export function timingSafeHashListIncludes(list: readonly string[], targetHex: string): boolean {
  if (!SHA256_HEX_REGEX.test(targetHex)) return false;
  let matched = false;
  for (const candidate of list) {
    if (timingSafeHashEquals(candidate, targetHex)) {
      matched = true;
    }
  }
  return matched;
}

function appendBoundedUniqueHashes(
  existing: readonly string[],
  incoming: readonly string[],
  maxItems: number,
): string[] {
  const merged = [...existing];
  for (const h of incoming) {
    if (SHA256_HEX_REGEX.test(h) && !merged.includes(h)) {
      merged.push(h);
    }
  }
  return merged.length > maxItems ? merged.slice(merged.length - maxItems) : merged;
}

/**
 * Evaluates a single locked `AuthSession` refresh attempt across multiple server instances:
 * - Active generation -> rotates `G -> G + 1` and opens bounded grace window for `G`.
 * - Previous generation inside grace & sibling cap -> issues sibling in `G + 1` (no false reuse!).
 * - Consumed generation OR previous generation past grace/cap -> revokes session (`TOKEN_REUSE`).
 * - Unknown secret hash (never issued for this `sid`) -> rejects without revoking victim session.
 */
export function evaluateRefreshRotationState(params: {
  state: StoredRotationState;
  incomingSecretHash: string;
  nextSecretHash: string;
  siblingSecretHash?: string;
  nowMs: number;
  authenticatedSecretGeneration?: number | null;
  graceWindowMs?: number;
  maxConcurrentSiblings?: number;
  maxConsumedHashes?: number;
}): RefreshRotationDecision {
  const {
    state,
    incomingSecretHash,
    nextSecretHash,
    siblingSecretHash,
    nowMs,
    authenticatedSecretGeneration = null,
    graceWindowMs = REFRESH_ROTATION_GRACE_MS,
    maxConcurrentSiblings = REFRESH_MAX_CONCURRENT_SIBLINGS,
    maxConsumedHashes = REFRESH_MAX_CONSUMED_HASHES,
  } = params;

  const activeSet =
    state.activeGenerationHashes.length > 0 ? state.activeGenerationHashes : [state.tokenHash];
  const inActive = timingSafeHashListIncludes(activeSet, incomingSecretHash);
  const inPrevious = timingSafeHashListIncludes(state.previousHashes, incomingSecretHash);
  const inConsumed = timingSafeHashListIncludes(state.consumedHashes, incomingSecretHash);

  if (inActive) {
    const nextConsumed = appendBoundedUniqueHashes(
      state.consumedHashes,
      state.previousHashes,
      maxConsumedHashes,
    );
    return {
      kind: 'rotate_next_generation',
      nextState: {
        generation: state.generation + 1,
        tokenHash: nextSecretHash,
        activeGenerationHashes: [nextSecretHash],
        previousGeneration: state.generation,
        previousHashes: [...activeSet],
        consumedHashes: nextConsumed,
        graceUntilMs: nowMs + graceWindowMs,
      },
    };
  }

  if (inPrevious) {
    const withinGrace = state.graceUntilMs !== null && nowMs <= state.graceUntilMs;
    const withinSiblingCap = activeSet.length < maxConcurrentSiblings;
    if (withinGrace && withinSiblingCap) {
      const effectiveSiblingHash = siblingSecretHash ?? nextSecretHash;
      return {
        kind: 'issue_concurrent_sibling',
        nextState: {
          generation: state.generation,
          tokenHash: effectiveSiblingHash,
          activeGenerationHashes: [...activeSet, effectiveSiblingHash],
          previousGeneration: state.previousGeneration,
          previousHashes: [...state.previousHashes],
          consumedHashes: [...state.consumedHashes],
          graceUntilMs: state.graceUntilMs,
        },
      };
    }
    return { kind: 'revoke_token_reuse' };
  }

  if (inConsumed) {
    return { kind: 'revoke_token_reuse' };
  }

  // Cryptographic fallback: if HMAC proves this secret was genuinely minted for this `sessionId`
  // at an older generation that rotated past `consumedHashes` (e.g. >32 attacker rotations),
  // deterministically revoke the compromised session while keeping forged secrets DoS-safe.
  if (
    typeof authenticatedSecretGeneration === 'number' &&
    authenticatedSecretGeneration >= 1 &&
    authenticatedSecretGeneration < state.generation
  ) {
    return { kind: 'revoke_token_reuse' };
  }

  return { kind: 'reject_invalid_secret' };
}

function readBoundedPositiveIntEnv(envKey: string, fallback: number, min: number, max: number): number {
  const raw = process.env[envKey]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return fallback;
  return Math.floor(parsed);
}

export function resolveSessionTtls(clientType: AuthClientType): SessionTtlConfig {
  const graceWindowMs = readBoundedPositiveIntEnv(
    'AUTH_REFRESH_GRACE_MS',
    REFRESH_ROTATION_GRACE_MS,
    1_000,
    60_000,
  );
  if (clientType === 'SCANNER') {
    const accessTtlSeconds = readBoundedPositiveIntEnv(
      'AUTH_SCANNER_ACCESS_TTL_SECONDS',
      SCANNER_ACCESS_TOKEN_TTL_SECONDS,
      60,
      24 * 60 * 60,
    );
    const idleSeconds = readBoundedPositiveIntEnv(
      'AUTH_SCANNER_REFRESH_IDLE_SECONDS',
      SCANNER_REFRESH_IDLE_TTL_SECONDS,
      300,
      30 * 24 * 60 * 60,
    );
    const absoluteSeconds = readBoundedPositiveIntEnv(
      'AUTH_SCANNER_SESSION_ABSOLUTE_SECONDS',
      SCANNER_SESSION_ABSOLUTE_TTL_SECONDS,
      600,
      60 * 24 * 60 * 60,
    );
    return {
      accessTtlSeconds,
      idleTtlMs: idleSeconds * 1000,
      absoluteTtlMs: absoluteSeconds * 1000,
      graceWindowMs,
    };
  }

  const accessTtlSeconds = readBoundedPositiveIntEnv(
    'AUTH_WEB_ACCESS_TTL_SECONDS',
    WEB_ACCESS_TOKEN_TTL_SECONDS,
    60,
    24 * 60 * 60,
  );
  const idleSeconds = readBoundedPositiveIntEnv(
    'AUTH_WEB_REFRESH_IDLE_SECONDS',
    WEB_REFRESH_IDLE_TTL_SECONDS,
    300,
    60 * 24 * 60 * 60,
  );
  const absoluteSeconds = readBoundedPositiveIntEnv(
    'AUTH_WEB_SESSION_ABSOLUTE_SECONDS',
    WEB_SESSION_ABSOLUTE_TTL_SECONDS,
    600,
    90 * 24 * 60 * 60,
  );
  return {
    accessTtlSeconds,
    idleTtlMs: idleSeconds * 1000,
    absoluteTtlMs: absoluteSeconds * 1000,
    graceWindowMs,
  };
}

/** Sliding expiration capped strictly by `absoluteExpiresAt` (never extends max lifetime). */
export function computeSlidingExpiresAt(
  nowMs: number,
  idleTtlMs: number,
  absoluteExpiresAt: Date,
): Date {
  return new Date(Math.min(nowMs + idleTtlMs, absoluteExpiresAt.getTime()));
}

const PROCESS_BOOT_MS = Date.now();

export function resolveLegacyJwtWithoutSidSunsetMs(referenceBootMs = PROCESS_BOOT_MS): number {
  const raw = process.env.AUTH_LEGACY_JWT_UNTIL?.trim() || DEFAULT_LEGACY_JWT_WITHOUT_SID_UNTIL_ISO;
  const parsed = Date.parse(raw);
  const configuredMs = Number.isFinite(parsed)
    ? parsed
    : Date.parse(DEFAULT_LEGACY_JWT_WITHOUT_SID_UNTIL_ISO);
  // Hard-clamp to at most 8 days from server start so neither a misconfigured far-future date
  // nor a workstation-vs-VPS clock offset can leave `sid`-less acceptance open for months.
  return Math.min(configuredMs, referenceBootMs + MAX_LEGACY_TRANSITION_HORIZON_MS);
}

/**
 * Strictly bounded acceptance for pre-E3.2 JWTs without `sid`:
 * 1) Must be before `resolveLegacyJwtWithoutSidSunsetMs()` (explicit ISO cutoff AND <= 8d horizon).
 * 2) Must carry numeric `iat` & `exp` with `iat <= now + 60s` and `(exp - iat) <= 7d + 60s`.
 * 3) Must NOT precede `User.sessionsRevokedAt` (so password change / logout / admin revoke still kills it!).
 */
export function isLegacyJwtWithoutSidAllowed(params: {
  iat?: number;
  exp?: number;
  userSessionsRevokedAt: Date | null;
  nowMs?: number;
  sunsetMs?: number;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  const sunsetMs = params.sunsetMs ?? resolveLegacyJwtWithoutSidSunsetMs();
  if (nowMs >= sunsetMs) return false;
  if (typeof params.iat !== 'number' || typeof params.exp !== 'number') return false;
  if (params.exp <= params.iat) return false;
  if (params.iat * 1000 > nowMs + 60_000) return false;
  if (params.exp - params.iat > MAX_LEGACY_JWT_LIFETIME_SECONDS) return false;
  if (params.userSessionsRevokedAt) {
    if (params.iat * 1000 <= params.userSessionsRevokedAt.getTime()) {
      return false;
    }
  }
  return true;
}
