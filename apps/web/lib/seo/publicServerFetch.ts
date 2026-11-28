/**
 * V3.4-E3 — Server-side reads of public content (metadata, JSON-LD, legal pages, sitemap).
 * They never use the Next Data Cache: it is stale-while-revalidate and survives deploys in
 * `.next/cache/fetch-cache`, so an edited title or a removed item kept showing up.
 * Lecturas server de contenido público: sin Data Cache (servía valores viejos y sobrevivía deploys).
 */
export const PUBLIC_SERVER_FETCH_INIT = { cache: 'no-store' } as const satisfies RequestInit;
