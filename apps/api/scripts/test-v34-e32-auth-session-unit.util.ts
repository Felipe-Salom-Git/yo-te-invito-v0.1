/**
 * V3.4-E3.2 — Unit assertions for opaque refresh token cryptography, multi-instance rotation
 * state machine, replay detection, non-extendable max lifetime, and legacy `sid`-less transition.
 * Pruebas unitarias de criptografía de refresh opaco, rotación concurrente, replay y transición legacy.
 *
 * Run: pnpm --filter api run test:v34-e32-auth-unit
 */
import {
  computeSlidingExpiresAt,
  createOpaqueRefreshSecret,
  evaluateRefreshRotationState,
  formatOpaqueRefreshToken,
  hashRefreshSecret,
  isLegacyJwtWithoutSidAllowed,
  parseOpaqueRefreshToken,
  timingSafeHashEquals,
  timingSafeHashListIncludes,
  type StoredRotationState,
} from '../src/auth/auth-session.util';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    throw new Error(`FAIL: ${msg}`);
  }
  console.log(`OK: ${msg}`);
}

function run() {
  // 1. Opaque token creation, hashing & strict parsing
  const secret1 = createOpaqueRefreshSecret();
  const secret2 = createOpaqueRefreshSecret();
  assert(secret1 !== secret2 && secret1.length >= 43, 'opaque refresh secrets are high-entropy random');

  const rawToken = formatOpaqueRefreshToken('cm1session0001abc', secret1);
  const parsed = parseOpaqueRefreshToken(rawToken);
  assert(parsed !== null, 'valid <sessionId>.<secret> parses cleanly');
  assert(parsed.sessionId === 'cm1session0001abc', 'parsed sessionId matches');
  assert(parsed.secretHash === hashRefreshSecret(secret1), 'parsed secretHash is deterministic SHA-256 hex');
  assert(/^[0-9a-f]{64}$/.test(parsed.secretHash), 'secretHash is 64-char hex (never raw token)');
  assert(!parsed.secretHash.includes(secret1), 'hash never contains raw secret');

  // Reject malformed inputs & JWTs mistakenly passed to /auth/refresh (Condition #2)
  const fakeJwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.signaturepart000000000000000000000';
  assert(parseOpaqueRefreshToken(fakeJwt) === null, 'JWT (2 dots) is strictly rejected by refresh parser');
  assert(parseOpaqueRefreshToken('') === null, 'empty string rejected');
  assert(parseOpaqueRefreshToken('only-one-segment-without-dot') === null, 'dotless token rejected');
  assert(parseOpaqueRefreshToken('short.secret') === null, 'short secret rejected');
  assert(parseOpaqueRefreshToken(null) === null, 'null rejected');

  // Timing-safe comparisons
  const h1 = hashRefreshSecret(secret1);
  const h2 = hashRefreshSecret(secret2);
  assert(timingSafeHashEquals(h1, h1) && !timingSafeHashEquals(h1, h2), 'timingSafeHashEquals works accurately');
  assert(timingSafeHashListIncludes([h2, h1], h1), 'timingSafeHashListIncludes finds matching hash');
  assert(!timingSafeHashListIncludes([h2], h1), 'timingSafeHashListIncludes rejects non-matching hash');

  // 2. Multi-instance concurrency + replay state machine
  const t0 = 1_700_000_000_000;
  const initialState: StoredRotationState = {
    generation: 1,
    tokenHash: h1,
    activeGenerationHashes: [h1],
    previousGeneration: null,
    previousHashes: [],
    consumedHashes: [],
    graceUntilMs: null,
  };

  // Tab A / Instance 1 rotates G1 -> G2
  const rot1 = evaluateRefreshRotationState({
    state: initialState,
    incomingSecretHash: h1,
    nextSecretHash: h2,
    nowMs: t0,
    graceWindowMs: 10_000,
  });
  assert(rot1.kind === 'rotate_next_generation', 'active generation rotates to G=2');
  assert(
    rot1.nextState.generation === 2 &&
      rot1.nextState.previousGeneration === 1 &&
      rot1.nextState.previousHashes.includes(h1) &&
      rot1.nextState.activeGenerationHashes.includes(h2),
    'G=2 state records h1 in previousHashes and h2 in activeGenerationHashes',
  );

  // Tab B / Instance 2 arrives 150ms later with h1 (inside 10s grace window!)
  const h2Sibling = hashRefreshSecret(createOpaqueRefreshSecret());
  const rotSibling = evaluateRefreshRotationState({
    state: rot1.nextState,
    incomingSecretHash: h1,
    nextSecretHash: h2Sibling,
    nowMs: t0 + 150,
    graceWindowMs: 10_000,
  });
  assert(
    rotSibling.kind === 'issue_concurrent_sibling',
    'concurrent request within grace issues sibling without false reuse revocation',
  );
  assert(
    rotSibling.nextState.generation === 2 &&
      rotSibling.nextState.activeGenerationHashes.length === 2 &&
      rotSibling.nextState.activeGenerationHashes.includes(h2) &&
      rotSibling.nextState.activeGenerationHashes.includes(h2Sibling),
    'both Instance 1 (h2) and Instance 2 (h2Sibling) tokens remain valid in activeGenerationHashes',
  );

  // Forged random secret with same sessionId -> rejected WITHOUT revoking victim session
  const forgedHash = hashRefreshSecret(createOpaqueRefreshSecret());
  const forgedAttempt = evaluateRefreshRotationState({
    state: rotSibling.nextState,
    incomingSecretHash: forgedHash,
    nextSecretHash: hashRefreshSecret(createOpaqueRefreshSecret()),
    nowMs: t0 + 500,
  });
  assert(
    forgedAttempt.kind === 'reject_invalid_secret',
    'unknown secret hash rejects with 401 without revoking victim session (DoS protection)',
  );

  // Replay of h1 AFTER grace window expires -> REVOKE TOKEN REUSE!
  const replayAfterGrace = evaluateRefreshRotationState({
    state: rotSibling.nextState,
    incomingSecretHash: h1,
    nextSecretHash: hashRefreshSecret(createOpaqueRefreshSecret()),
    nowMs: t0 + 10_001,
  });
  assert(
    replayAfterGrace.kind === 'revoke_token_reuse',
    'reusing previous generation hash after grace window triggers TOKEN_REUSE revocation',
  );

  // Suppose instead Instance 2 rotates h2Sibling -> G=3 at t0 + 500ms (still inside original 10s!)
  const h3 = hashRefreshSecret(createOpaqueRefreshSecret());
  const rot2 = evaluateRefreshRotationState({
    state: rotSibling.nextState,
    incomingSecretHash: h2Sibling,
    nextSecretHash: h3,
    nowMs: t0 + 500,
  });
  assert(rot2.kind === 'rotate_next_generation' && rot2.nextState.generation === 3, 'h2Sibling rotates cleanly to G=3');
  assert(rot2.nextState.consumedHashes.includes(h1), 'h1 moves into consumedHashes as soon as G=3 is minted');

  // Attacker replays h1 at t0 + 600ms -> IMMEDIATELY detected via consumedHashes even < 10s!
  const replayConsumed = evaluateRefreshRotationState({
    state: rot2.nextState,
    incomingSecretHash: h1,
    nextSecretHash: hashRefreshSecret(createOpaqueRefreshSecret()),
    nowMs: t0 + 600,
  });
  assert(
    replayConsumed.kind === 'revoke_token_reuse',
    'replaying consumed G=1 hash after G=3 rotation immediately revokes session',
  );

  // Sibling burst cap enforcement
  let burstState = rot1.nextState;
  for (let i = 0; i < 4; i += 1) {
    const step = evaluateRefreshRotationState({
      state: burstState,
      incomingSecretHash: h1,
      nextSecretHash: hashRefreshSecret(createOpaqueRefreshSecret()),
      nowMs: t0 + 50,
      maxConcurrentSiblings: 5,
    });
    assert(step.kind === 'issue_concurrent_sibling', `sibling #${i + 2} within cap=5 allowed`);
    burstState = step.nextState;
  }
  const overCap = evaluateRefreshRotationState({
    state: burstState,
    incomingSecretHash: h1,
    nextSecretHash: hashRefreshSecret(createOpaqueRefreshSecret()),
    nowMs: t0 + 60,
    maxConcurrentSiblings: 5,
  });
  assert(overCap.kind === 'revoke_token_reuse', 'exceeding sibling burst cap triggers TOKEN_REUSE revocation');

  // 3. Non-extendable absoluteExpiresAt cap
  const abs = new Date(t0 + 2_000);
  const capped = computeSlidingExpiresAt(t0 + 1_000, 7 * 86_400_000, abs);
  assert(capped.getTime() === abs.getTime(), 'sliding expiresAt never exceeds absoluteExpiresAt');

  // 4. Bounded legacy JWT without `sid` transition
  const sunsetMs = Date.parse('2026-12-15T00:00:00.000Z');
  const beforeSunsetSec = Math.floor((sunsetMs - 2 * 86_400_000) / 1000);
  assert(
    isLegacyJwtWithoutSidAllowed({
      iat: beforeSunsetSec - 3600,
      exp: beforeSunsetSec + 86_400,
      userSessionsRevokedAt: null,
      nowMs: beforeSunsetSec * 1000,
      sunsetMs,
    }),
    'legacy 7d JWT without sid is accepted before sunset when unrevoked',
  );
  assert(
    !isLegacyJwtWithoutSidAllowed({
      iat: beforeSunsetSec - 3600,
      exp: beforeSunsetSec + 86_400,
      userSessionsRevokedAt: null,
      nowMs: sunsetMs,
      sunsetMs,
    }),
    'legacy JWT without sid is strictly rejected at/after sunset (no permanent bypass)',
  );
  assert(
    !isLegacyJwtWithoutSidAllowed({
      iat: beforeSunsetSec,
      exp: beforeSunsetSec + 30 * 86_400,
      userSessionsRevokedAt: null,
      nowMs: beforeSunsetSec * 1000,
      sunsetMs,
    }),
    'forged long-lived (>7d) JWT without sid is rejected even before sunset',
  );
  assert(
    !isLegacyJwtWithoutSidAllowed({
      iat: beforeSunsetSec,
      exp: beforeSunsetSec + 3600,
      userSessionsRevokedAt: new Date(beforeSunsetSec * 1000),
      nowMs: (beforeSunsetSec + 10) * 1000,
      sunsetMs,
    }),
    'legacy JWT without sid is immediately rejected when User.sessionsRevokedAt >= iat',
  );

  console.log('\nALL V3.4 E3.2 AUTH UNIT ASSERTIONS PASSED.');
}

run();
