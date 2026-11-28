/**
 * V3.4-E3 — Explicit cache policy for every API response.
 * `private`: no shared cache (proxy/CDN) may store a response, so nothing can leak across users or
 * tenants. `no-cache`: the browser may keep it but must revalidate (ETag → 304), so public content
 * is never served stale. A route can still override it with its own `Cache-Control`.
 * Política explícita: sin cachés compartidas y siempre revalidado (ETag/304).
 */
export const API_DEFAULT_CACHE_CONTROL = 'private, no-cache';

type HeaderWritable = { setHeader(name: string, value: string): unknown };

export function defaultCacheControl(_req: unknown, res: HeaderWritable, next: () => void): void {
  res.setHeader('Cache-Control', API_DEFAULT_CACHE_CONTROL);
  next();
}
