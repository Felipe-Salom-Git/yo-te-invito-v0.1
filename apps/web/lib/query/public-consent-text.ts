import { useQuery } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { publicConsentKeys } from '@/lib/query/keys';

/** M3: current commercial consent text for the sign-up forms (public, no personal data). */
export function usePublicConsentText(enabled = true) {
  const repos = useRepositories();
  return useQuery({
    queryKey: publicConsentKeys.text(),
    queryFn: () => repos.auth.getPublicConsentText(),
    enabled,
    staleTime: 60_000,
  });
}
