import * as crypto from 'crypto';
import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { AUTH_LOGIN_ERROR_CODES } from '@yo-te-invito/shared';

/**
 * V3.4-E3.2 Security Hardening — Cryptographic Google OIDC `id_token` verifier (RS256 + JWKS).
 * Verificación criptográfica del `id_token` de Google OAuth (firma RSA-SHA256, `iss`, `aud`, `exp`,
 * `email_verified` y coincidencia exacta de email) antes de emitir sesiones `AuthSession`.
 */

const GOOGLE_JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000;
const JWKS_FETCH_TIMEOUT_MS = 5_000;
const CLOCK_SKEW_SECONDS = 30;

export type GoogleJwk = crypto.JsonWebKey & {
  kid?: string;
  alg?: string;
  kty?: string;
  use?: string;
};

type GoogleIdTokenHeader = {
  alg?: string;
  kid?: string;
  typ?: string;
};

type GoogleIdTokenPayload = {
  iss?: string;
  aud?: string | string[];
  sub?: string;
  email?: string;
  email_verified?: boolean | string;
  exp?: number;
  iat?: number;
};

export type GoogleJwksLoader = (forceRefresh?: boolean) => Promise<GoogleJwk[]>;

let cachedJwks: { keys: GoogleJwk[]; expiresAtMs: number } | null = null;

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

async function fetchGoogleJwksDefault(forceRefresh = false): Promise<GoogleJwk[]> {
  const nowMs = Date.now();
  if (!forceRefresh && cachedJwks && nowMs < cachedJwks.expiresAtMs) {
    return cachedJwks.keys;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), JWKS_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(GOOGLE_JWKS_URL, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Google JWKS HTTP ${res.status}`);
    }
    const data = (await res.json()) as { keys?: unknown };
    if (!Array.isArray(data.keys) || data.keys.length === 0) {
      throw new Error('Empty Google JWKS');
    }
    const keys = data.keys as GoogleJwk[];
    cachedJwks = { keys, expiresAtMs: nowMs + JWKS_CACHE_TTL_MS };
    return keys;
  } finally {
    clearTimeout(timeout);
  }
}

function rejectGoogleToken(message: string): never {
  throw new UnauthorizedException({
    code: AUTH_LOGIN_ERROR_CODES.UNAUTHORIZED,
    message,
  });
}

export async function verifyGoogleOAuthIdToken(params: {
  idToken: string;
  expectedEmail: string;
  expectedClientId?: string;
  nowMs?: number;
  jwksLoader?: GoogleJwksLoader;
}): Promise<{ sub: string; email: string }> {
  const clientId = (params.expectedClientId ?? process.env.GOOGLE_CLIENT_ID ?? '').trim();
  if (!clientId) {
    throw new ServiceUnavailableException({
      code: 'GOOGLE_AUTH_DISABLED',
      message: 'Google OAuth is not configured on this server',
    });
  }

  const raw = params.idToken?.trim() ?? '';
  const parts = raw.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    rejectGoogleToken('Invalid Google ID token format');
  }

  const header = decodeBase64UrlJson<GoogleIdTokenHeader>(parts[0]);
  const payload = decodeBase64UrlJson<GoogleIdTokenPayload>(parts[1]);
  if (!header || !payload || header.alg !== 'RS256' || !header.kid) {
    rejectGoogleToken('Unsupported Google ID token header');
  }

  const loader = params.jwksLoader ?? fetchGoogleJwksDefault;
  let keys: GoogleJwk[];
  try {
    keys = await loader(false);
  } catch {
    throw new ServiceUnavailableException({
      code: 'GOOGLE_JWKS_UNAVAILABLE',
      message: 'Unable to verify Google identity at this moment',
    });
  }

  let matchingJwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
  if (!matchingJwk && !params.jwksLoader) {
    try {
      keys = await loader(true);
      matchingJwk = keys.find((k) => k.kid === header.kid && k.kty === 'RSA');
    } catch {
      /* handled below */
    }
  }
  if (!matchingJwk) {
    rejectGoogleToken('Unknown Google signing key');
  }

  let signatureValid = false;
  try {
    const publicKey = crypto.createPublicKey({ key: matchingJwk, format: 'jwk' });
    const signedInput = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = Buffer.from(parts[2], 'base64url');
    signatureValid = crypto.verify('RSA-SHA256', signedInput, publicKey, signature);
  } catch {
    signatureValid = false;
  }
  if (!signatureValid) {
    rejectGoogleToken('Invalid Google ID token signature');
  }

  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  if (!payload.iss || !GOOGLE_ISSUERS.has(payload.iss)) {
    rejectGoogleToken('Invalid Google ID token issuer');
  }

  const audMatches = Array.isArray(payload.aud)
    ? payload.aud.includes(clientId)
    : payload.aud === clientId;
  if (!audMatches) {
    rejectGoogleToken('Google ID token audience mismatch');
  }

  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - CLOCK_SKEW_SECONDS) {
    rejectGoogleToken('Google ID token has expired');
  }
  if (typeof payload.iat === 'number' && payload.iat > nowSec + 60) {
    rejectGoogleToken('Invalid Google ID token issue time');
  }

  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  const tokenEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!emailVerified || !tokenEmail || !payload.sub) {
    rejectGoogleToken('Google account email is not verified');
  }

  if (tokenEmail !== params.expectedEmail.trim().toLowerCase()) {
    rejectGoogleToken('Google ID token email mismatch');
  }

  return { sub: payload.sub, email: tokenEmail };
}
