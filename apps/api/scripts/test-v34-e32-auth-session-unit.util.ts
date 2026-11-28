/**
 * V3.4-E3.2 — Unit assertions for opaque refresh token cryptography, multi-instance rotation
 * state machine, replay detection, non-extendable max lifetime, and legacy `sid`-less transition.
 * Pruebas unitarias de criptografía de refresh opaco, rotación concurrente, replay y transición legacy.
 *
 * Run: pnpm --filter api run test:v34-e32-auth-unit
 */
import { createSign, generateKeyPairSync } from 'node:crypto';
import { MAX_LEGACY_TRANSITION_HORIZON_MS } from '@yo-te-invito/shared';
import { verifyGoogleOAuthIdToken, type GoogleJwk } from '../src/auth/auth-google-id-token.util';
import { resolveValidatedJwtSecret } from '../src/auth/auth.module';
import {
  createAuthSessionId,
  createBoundOpaqueRefreshSecret,
  extractTrustedClientIp,
  verifyBoundRefreshSecretGeneration,
} from '../src/auth/auth-refresh-binding.util';
import { isDevAuthHeaderAllowed } from '../src/auth/auth-request-user.util';
import {
  computeSlidingExpiresAt,
  createOpaqueRefreshSecret,
  evaluateRefreshRotationState,
  formatOpaqueRefreshToken,
  hashRefreshSecret,
  isLegacyJwtWithoutSidAllowed,
  parseOpaqueRefreshToken,
  resolveLegacyJwtWithoutSidSunsetMs,
  timingSafeHashEquals,
  timingSafeHashListIncludes,
  type StoredRotationState,
} from '../src/auth/auth-session.util';
import { SlidingWindowRateLimiter } from '../src/auth/auth-verify-email.util';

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
  assert(
    !isLegacyJwtWithoutSidAllowed({
      iat: beforeSunsetSec + 300,
      exp: beforeSunsetSec + 3900,
      userSessionsRevokedAt: null,
      nowMs: beforeSunsetSec * 1000,
      sunsetMs,
    }),
    'legacy JWT without sid rejects future-dated iat (> now + 60s)',
  );

  // 7. SEC-E32-10: 8-day hard horizon ceiling on AUTH_LEGACY_JWT_UNTIL
  const prevUntil = process.env.AUTH_LEGACY_JWT_UNTIL;
  try {
    process.env.AUTH_LEGACY_JWT_UNTIL = '2099-01-01T00:00:00.000Z';
    const fakeBootMs = Date.parse('2026-11-28T00:00:00.000Z');
    assert(
      resolveLegacyJwtWithoutSidSunsetMs(fakeBootMs) === fakeBootMs + MAX_LEGACY_TRANSITION_HORIZON_MS,
      'far-future AUTH_LEGACY_JWT_UNTIL is hard-clamped to <= 8 days from server start',
    );
  } finally {
    if (prevUntil === undefined) delete process.env.AUTH_LEGACY_JWT_UNTIL;
    else process.env.AUTH_LEGACY_JWT_UNTIL = prevUntil;
  }

  // 8. SEC-E32-02: 36-rotation consumedHashes eviction attack defeated via HMAC generation binding
  const bindKey = 'unit-test-hmac-secret-at-least-32-chars!!';
  const boundSid = createAuthSessionId();
  const r1BoundSecret = createBoundOpaqueRefreshSecret(boundSid, 1, bindKey);
  const r1Hash = hashRefreshSecret(r1BoundSecret);
  let evictState: StoredRotationState = {
    generation: 1,
    tokenHash: r1Hash,
    activeGenerationHashes: [r1Hash],
    previousGeneration: 0,
    previousHashes: [],
    graceUntilMs: null,
    consumedHashes: [],
  };
  let curSecret = r1BoundSecret;
  for (let step = 0; step < 36; step += 1) {
    const nextGen = evictState.generation + 1;
    const nextSecret = createBoundOpaqueRefreshSecret(boundSid, nextGen, bindKey);
    const nextHash = hashRefreshSecret(nextSecret);
    const curHash = hashRefreshSecret(curSecret);
    const curGen = verifyBoundRefreshSecretGeneration(curSecret, boundSid, bindKey);
    const stepEval = evaluateRefreshRotationState({
      state: evictState,
      incomingSecretHash: curHash,
      nextSecretHash: nextHash,
      nowMs: 1_000_000 + step * 15_000,
      graceWindowMs: 10_000,
      authenticatedSecretGeneration: curGen,
    });
    assert(stepEval.kind === 'rotate_next_generation', `eviction rotation step ${step + 1} -> G=${nextGen}`);
    evictState = stepEval.nextState;
    curSecret = nextSecret;
  }
  assert(
    evictState.generation === 37 && !evictState.consumedHashes.includes(r1Hash),
    'after 36 rotations, G=1 hash was evicted from 32-element consumedHashes ring buffer',
  );
  const replayedGen1 = verifyBoundRefreshSecretGeneration(r1BoundSecret, boundSid, bindKey);
  assert(replayedGen1 === 1, 'HMAC binding cryptographically authenticates R_1 as generation=1');
  const evictedReplay = evaluateRefreshRotationState({
    state: evictState,
    incomingSecretHash: r1Hash,
    nextSecretHash: hashRefreshSecret(createBoundOpaqueRefreshSecret(boundSid, 38, bindKey)),
    nowMs: 2_000_000,
    graceWindowMs: 10_000,
    authenticatedSecretGeneration: replayedGen1,
  });
  assert(
    evictedReplay.kind === 'revoke_token_reuse',
    'replaying R_1 after >32 rotations STILL triggers TOKEN_REUSE revocation despite consumedHashes eviction',
  );
  // Fuzz 500 random bound secrets (covering `_` inside base64url nonce and MAC) + tampered MAC check
  for (let i = 1; i <= 500; i += 1) {
    const fuzzSecret = createBoundOpaqueRefreshSecret(boundSid, i, bindKey);
    if (verifyBoundRefreshSecretGeneration(fuzzSecret, boundSid, bindKey) !== i) {
      throw new Error(`FAIL: bound secret fuzz failed at generation=${i} (${fuzzSecret})`);
    }
  }
  console.log('OK: 500-iteration fuzz of base64url bound secrets (including `_` chars in nonce/MAC) verified 100%');
  // Forged secret claiming generation=1 with invalid HMAC must NOT revoke victim session (DoS immunity)
  const forgedSecret = `${r1BoundSecret.slice(0, 32)}_1_${r1BoundSecret.slice(-22).endsWith('A') ? 'B' : 'A'}${'A'.repeat(21)}`;
  assert(
    verifyBoundRefreshSecretGeneration(forgedSecret, boundSid, bindKey) === null,
    'forged refresh secret with tampered HMAC fails generation authentication',
  );
  const forgedEval = evaluateRefreshRotationState({
    state: evictState,
    incomingSecretHash: hashRefreshSecret(forgedSecret),
    nextSecretHash: hashRefreshSecret(createBoundOpaqueRefreshSecret(boundSid, 38, bindKey)),
    nowMs: 2_000_000,
    graceWindowMs: 10_000,
    authenticatedSecretGeneration: verifyBoundRefreshSecretGeneration(forgedSecret, boundSid, bindKey),
  });
  assert(
    forgedEval.kind === 'reject_invalid_secret',
    'forged refresh secret rejects with 401 without revoking victim session',
  );

  // 9. SEC-E32-04 & SEC-E32-05: fail-closed X-Dev-User-Id, JWT_SECRET guard, XFF & bounded rate limiter
  assert(
    !isDevAuthHeaderAllowed({ NODE_ENV: 'production', DEV_AUTH_ENABLED: 'true' }),
    'X-Dev-User-Id is unconditionally disabled in NODE_ENV=production even if DEV_AUTH_ENABLED=true',
  );
  assert(
    !isDevAuthHeaderAllowed({ NODE_ENV: 'staging' }) && !isDevAuthHeaderAllowed({}),
    'X-Dev-User-Id fails closed when NODE_ENV is unset or staging without explicit opt-in',
  );
  assert(isDevAuthHeaderAllowed({ NODE_ENV: 'development' }), 'X-Dev-User-Id works in NODE_ENV=development');

  let shortSecretRejected = false;
  try {
    resolveValidatedJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'too-short' });
  } catch {
    shortSecretRejected = true;
  }
  assert(shortSecretRejected, 'production boot rejects missing/weak JWT_SECRET (<32 chars)');
  assert(
    resolveValidatedJwtSecret({
      NODE_ENV: 'production',
      JWT_SECRET: '0123456789abcdef0123456789abcdef-strong-prod-secret',
    }).length >= 32,
    'production boot accepts strong >=32-char JWT_SECRET',
  );

  assert(
    extractTrustedClientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 198.51.100.77' } }) === '198.51.100.77',
    'extractTrustedClientIp ignores attacker-prepended leftmost X-Forwarded-For hop',
  );
  assert(
    extractTrustedClientIp({
      headers: { 'x-real-ip': '203.0.113.5', 'x-forwarded-for': '1.2.3.4, 198.51.100.77' },
    }) === '203.0.113.5',
    'extractTrustedClientIp prioritizes X-Real-IP from reverse proxy',
  );

  const boundedLimiter = new SlidingWindowRateLimiter(3, 60_000, () => 5_000_000, 100);
  for (let i = 0; i < 450; i += 1) {
    boundedLimiter.consume(`spoof-ip-${i}`);
  }
  assert(
    boundedLimiter.bucketCount <= 100,
    `SlidingWindowRateLimiter enforces hard maxBuckets memory cap (size=${boundedLimiter.bucketCount})`,
  );
}

async function runAsyncSecurityChecks() {
  // 10. SEC-E32-01: Cryptographic Google OIDC RS256 id_token verification
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pubJwk = publicKey.export({ format: 'jwk' }) as { n: string; e: string };
  const testKid = 'google-test-kid-1';
  const jwks: GoogleJwk[] = [{ kid: testKid, kty: 'RSA', alg: 'RS256', use: 'sig', n: pubJwk.n, e: pubJwk.e }];
  const b64u = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const signGoogleJwt = (payload: object, tamper = false) => {
    const signingInput = `${b64u({ alg: 'RS256', typ: 'JWT', kid: testKid })}.${b64u(payload)}`;
    const signer = createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const sig = signer.sign(privateKey).toString('base64url');
    return `${signingInput}.${tamper ? `${sig.slice(0, -4)}XXXX` : sig}`;
  };

  const nowSec = 1_760_000_000;
  const clientId = '123456789-test.apps.googleusercontent.com';

  const prevGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  let disabledErr = false;
  try {
    delete process.env.GOOGLE_CLIENT_ID;
    await verifyGoogleOAuthIdToken({
      idToken: 'a.b.c',
      expectedEmail: 'admin@e32.test',
      expectedClientId: '',
      jwksLoader: async () => jwks,
    });
  } catch (e: unknown) {
    disabledErr = (e as { status?: number })?.status === 503;
  } finally {
    if (prevGoogleClientId !== undefined) process.env.GOOGLE_CLIENT_ID = prevGoogleClientId;
  }
  assert(disabledErr, 'POST /auth/google fails closed (503) when GOOGLE_CLIENT_ID is not configured');

  for (const [label, token, expectedEmail] of [
    [
      'tampered RS256 signature',
      signGoogleJwt(
        {
          iss: 'https://accounts.google.com',
          aud: clientId,
          sub: 'g-1',
          email: 'admin@e32.test',
          email_verified: true,
          iat: nowSec - 10,
          exp: nowSec + 300,
        },
        true,
      ),
      'admin@e32.test',
    ],
    [
      'wrong aud clientId',
      signGoogleJwt({
        iss: 'https://accounts.google.com',
        aud: 'evil-app.apps.googleusercontent.com',
        sub: 'g-1',
        email: 'admin@e32.test',
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 300,
      }),
      'admin@e32.test',
    ],
    [
      'expired id_token',
      signGoogleJwt({
        iss: 'https://accounts.google.com',
        aud: clientId,
        sub: 'g-1',
        email: 'admin@e32.test',
        email_verified: true,
        iat: nowSec - 900,
        exp: nowSec - 120,
      }),
      'admin@e32.test',
    ],
    [
      'unverified Google email',
      signGoogleJwt({
        iss: 'https://accounts.google.com',
        aud: clientId,
        sub: 'g-1',
        email: 'admin@e32.test',
        email_verified: false,
        iat: nowSec - 10,
        exp: nowSec + 300,
      }),
      'admin@e32.test',
    ],
    [
      'mismatched victim email vs id_token email',
      signGoogleJwt({
        iss: 'https://accounts.google.com',
        aud: clientId,
        sub: 'g-1',
        email: 'attacker@gmail.com',
        email_verified: true,
        iat: nowSec - 10,
        exp: nowSec + 300,
      }),
      'admin@e32.test',
    ],
  ] as const) {
    let rejected401 = false;
    try {
      await verifyGoogleOAuthIdToken({
        idToken: token,
        expectedEmail,
        expectedClientId: clientId,
        nowMs: nowSec * 1000,
        jwksLoader: async () => jwks,
      });
    } catch (e: unknown) {
      rejected401 = (e as { status?: number })?.status === 401;
    }
    assert(rejected401, `Google OIDC verifier rejects ${label} with 401`);
  }

  const validGoogleClaims = await verifyGoogleOAuthIdToken({
    idToken: signGoogleJwt({
      iss: 'https://accounts.google.com',
      aud: clientId,
      sub: 'google-sub-999',
      email: 'Admin@E32.test',
      email_verified: true,
      iat: nowSec - 10,
      exp: nowSec + 300,
    }),
    expectedEmail: 'admin@e32.test',
    expectedClientId: clientId,
    nowMs: nowSec * 1000,
    jwksLoader: async () => jwks,
  });
  assert(
    validGoogleClaims.email === 'admin@e32.test' && validGoogleClaims.sub === 'google-sub-999',
    'Google OIDC verifier accepts genuine RS256-signed Google id_token matching audience and email',
  );

  console.log('\nALL V3.4 E3.2 AUTH UNIT ASSERTIONS PASSED.');
}

run();
runAsyncSecurityChecks().catch((err) => {
  console.error(err);
  process.exit(1);
});
