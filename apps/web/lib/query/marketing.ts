import { useQuery } from '@tanstack/react-query';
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
