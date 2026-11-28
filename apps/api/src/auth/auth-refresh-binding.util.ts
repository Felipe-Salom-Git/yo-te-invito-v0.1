import * as crypto from 'crypto';

/**
 * V3.4-E3.2 Security Hardening — Cryptographic `(sessionId, generation)` binding for opaque
 * refresh secrets + trusted reverse-proxy client IP extraction.
 * Vinculación criptográfica `(sessionId, generation)` mediante HMAC-SHA256 para evitar evasión de
 * detección de replay cuando `consumedHashes` rota más de 32 veces, manteniendo solo SHA-256 en DB.
 */

const NONCE_REGEX = /^[A-Za-z0-9_-]{32}$/;
const GEN_BASE36_REGEX = /^[0-9a-z]{1,6}$/;
const MAC_TAG_REGEX = /^[A-Za-z0-9_-]{22}$/;

function resolveJwtSecretForBinding(explicitSecret?: string): string {
  return explicitSecret ?? process.env.JWT_SECRET ?? 'dev-secret-change-in-production';
}

function deriveRefreshBindingKey(explicitSecret?: string): Buffer {
  const baseSecret = resolveJwtSecretForBinding(explicitSecret);
  return crypto.createHash('sha256').update(`yti:e32:rt-bind:v1:${baseSecret}`, 'utf8').digest();
}

function computeGenerationMacBase64Url(
  sessionId: string,
  genBase36: string,
  nonce: string,
  explicitSecret?: string,
): string {
  const key = deriveRefreshBindingKey(explicitSecret);
  const fullMac = crypto
    .createHmac('sha256', key)
    .update(`${sessionId}.${genBase36}.${nonce}`, 'utf8')
    .digest();
  return fullMac.subarray(0, 16).toString('base64url');
}

export function createAuthSessionId(): string {
  return `as_${crypto.randomBytes(16).toString('base64url')}`;
}

/**
 * Mints an opaque secret `<nonce32>_<genBase36>_<hmac22>` (56–61 chars, base64url-safe, zero dots).
 * PostgreSQL still stores ONLY `SHA-256(secret)` so a DB leak never reveals any usable token.
 */
export function createBoundOpaqueRefreshSecret(
  sessionId: string,
  generation: number,
  explicitSecret?: string,
): string {
  if (!Number.isInteger(generation) || generation < 1) {
    throw new Error(`Invalid refresh generation: ${generation}`);
  }
  const nonce = crypto.randomBytes(24).toString('base64url');
  const genBase36 = generation.toString(36);
  const mac = computeGenerationMacBase64Url(sessionId, genBase36, nonce, explicitSecret);
  return `${nonce}_${genBase36}_${mac}`;
}

/**
 * Returns the authenticated `generation` (`>= 1`) if `secret` carries a valid server HMAC for
 * `sessionId`; returns `null` for forged secrets or legacy unbound secrets.
 */
export function verifyBoundRefreshSecretGeneration(
  secret: string,
  sessionId: string,
  explicitSecret?: string,
): number | null {
  // Format: `<nonce32>_<genBase36(1..6)>_<mac22>` — note base64url itself may contain `_`,
  // so slice by exact fixed boundary positions rather than `indexOf('_')` / `lastIndexOf('_')`.
  if (secret.length < 56 || secret.length > 61) return null;
  const macSepIdx = secret.length - 23;
  if (secret[32] !== '_' || secret[macSepIdx] !== '_') return null;

  const nonce = secret.slice(0, 32);
  const genBase36 = secret.slice(33, macSepIdx);
  const macProvided = secret.slice(macSepIdx + 1);

  if (
    !NONCE_REGEX.test(nonce) ||
    !GEN_BASE36_REGEX.test(genBase36) ||
    !MAC_TAG_REGEX.test(macProvided)
  ) {
    return null;
  }

  const macExpected = computeGenerationMacBase64Url(sessionId, genBase36, nonce, explicitSecret);
  const bufA = Buffer.from(macProvided, 'utf8');
  const bufB = Buffer.from(macExpected, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }

  const parsedGen = Number.parseInt(genBase36, 36);
  if (!Number.isSafeInteger(parsedGen) || parsedGen < 1) {
    return null;
  }
  return parsedGen;
}

/**
 * Extracts client IP without trusting attacker-prepended leftmost `X-Forwarded-For` values.
 * Prefers `x-real-ip` (overwrite-set by Nginx `$remote_addr`), else the rightmost proxy hop
 * in `x-forwarded-for`, else `req.ip` / socket remoteAddress.
 */
export function extractTrustedClientIp(req: {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}): string | null {
  const realIpRaw = req.headers['x-real-ip'];
  const realIp = Array.isArray(realIpRaw) ? realIpRaw[0]?.trim() : realIpRaw?.trim();
  if (realIp) {
    return realIp.slice(0, 128);
  }

  const forwarded = req.headers['x-forwarded-for'];
  const rawChain =
    typeof forwarded === 'string'
      ? forwarded
      : Array.isArray(forwarded) && forwarded.length > 0
        ? forwarded[forwarded.length - 1]
        : undefined;

  if (rawChain) {
    const parts = rawChain
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost) {
      return rightmost.slice(0, 128);
    }
  }

  const direct = (req.ip ?? req.socket?.remoteAddress ?? '').trim();
  return direct ? direct.slice(0, 128) : null;
}
