import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { marketingKeys } from '@/lib/query/keys';

/**
 * Server-verified identity of the Marketing-area account (`GET /marketing/me`, guarded by `MarketingGuard`).
 * This is the authorization authority for the portal UI: no retries (a 401/403 must not be repeated) and a
 * refetch on window focus so a suspension/revocation is noticed when the tab comes back.
 * Identidad verificada por el servidor; sin reintentos y con refetch al volver a la pestaña.
 */
export function useMarketingMe(userId: string | undefined, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.me(userId ?? 'anonymous'),
    queryFn: () => repos.marketing.me(),
    enabled: enabled && Boolean(userId),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * M4 — READ-ONLY contacts list. The query key carries the user id so cached personal data is never shown to another account
 * on the same browser. No retries (a 4xx/429 must not be repeated) and no refetch on focus (each read is rate limited).
 * Clave por usuario; sin reintentos ni refetch al enfocar.
 */
export function useMarketingContacts(userId: string, query: Record<string, string | number | boolean | undefined>) {
  const repos = useRepositories();
  const key = JSON.stringify(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)));
  return useQuery({
    queryKey: marketingKeys.contacts(userId, key),
    queryFn: () => repos.marketing.contacts.list(query),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
}

/** Full record of ONE contact. Every open is audited by the server, so it is never refetched automatically. */
export function useMarketingContact(userId: string, contactId: string) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.contact(userId, contactId),
    queryFn: () => repos.marketing.contacts.detail(contactId),
    retry: false,
    staleTime: 60_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useMarketingContactHistory(userId: string, contactId: string, page: number, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: [...marketingKeys.contact(userId, contactId), history, page] as const,
    queryFn: () => repos.marketing.contacts.history(contactId, { page, limit: 20 }),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}
