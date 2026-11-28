import type { PublicLegalDocumentResponse } from '@yo-te-invito/shared';
import { PUBLIC_SERVER_FETCH_INIT } from '@/lib/seo/publicServerFetch';
import { DEFAULT_PUBLIC_LEGAL_TENANT_ID } from './public-legal-config';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';

/**
 * Server-side fetch for the published legal document (always the current published version).
 * Returns null when not found, internal, or unpublished.
 */
export async function fetchPublicLegalDocument(
  slug: string,
  tenantId: string = DEFAULT_PUBLIC_LEGAL_TENANT_ID,
): Promise<PublicLegalDocumentResponse | null> {
  const url = new URL(`/public/legal/${encodeURIComponent(slug)}`, API_BASE);
  url.searchParams.set('tenantId', tenantId);

  try {
    const res = await fetch(url.toString(), PUBLIC_SERVER_FETCH_INIT);
    if (res.status === 404) return null;
    if (!res.ok) return null;
    return (await res.json()) as PublicLegalDocumentResponse;
  } catch {
    return null;
  }
}
