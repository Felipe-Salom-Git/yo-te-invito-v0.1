import { createHmac, createHash } from 'node:crypto';

/**
 * M5-S4 (D-MKT-47) — Unsubscribe token of a campaign recipient. The token is DERIVED (HMAC-SHA256 of the recipient id with a
 * server secret): every retry of every attempt re-computes the SAME link, and the raw token is NEVER stored — only its sha-256
 * is (unique, looked up by hash). 64 hex characters, the same shape as the legacy tokens, so the existing page and the existing
 * public route keep working. Without the secret a token cannot be forged from a recipient id.
 * Token de baja derivado por HMAC; solo se guarda su hash.
 */
export function deriveUnsubscribeToken(secret: string, recipientId: string): string {
  return createHmac('sha256', secret).update(`mkt-unsub:v1:${recipientId}`).digest('hex');
}

export const hashUnsubscribeToken = (token: string): string => createHash('sha256').update(token).digest('hex');

export function buildUnsubscribeUrl(webBaseUrl: string, token: string): string {
  return `${webBaseUrl.replace(/\/$/, '')}/baja-promos?token=${encodeURIComponent(token)}`;
}

/** The public API URL that answers the one-click POST (same idempotent route as the page uses). */
export function buildOneClickUrl(apiBaseUrl: string, token: string): string {
  return `${apiBaseUrl.replace(/\/$/, '')}/public/marketing/unsubscribe?token=${encodeURIComponent(token)}`;
}

/**
 * RFC 2369 / RFC 8058 headers. `List-Unsubscribe-Post` is only meaningful with an https URL in `List-Unsubscribe`; whether the
 * mailbox providers honour it also depends on SPF/DKIM/DMARC of the sending domain, which is NOT verified here (NV).
 */
export function listUnsubscribeHeaders(oneClickUrl: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${oneClickUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}

/** Stable Message-ID of a recipient (reused by every retry). It does NOT guarantee deduplication by the provider. */
export function messageIdFor(messageKey: string, senderAddress: string): string {
  const domain = senderAddress.split('@')[1] ?? 'invalid.local';
  return `<${messageKey}@${domain}>`;
}
