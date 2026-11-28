/**
 * V3.4-E1 — Idempotency key for ONE gastro QR request submit (see `gastroClaimRequestKeySchema`).
 * V3.4-E1 — Clave de idempotencia para UN submit de solicitud de QR gastro.
 *
 * `randomUUID` needs a secure context; `getRandomValues` also works on plain-http LAN dev.
 */
export function createGastroClaimRequestKey(): string {
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    if (typeof crypto.getRandomValues === 'function') {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    }
  }
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rand()}${rand()}`;
}
