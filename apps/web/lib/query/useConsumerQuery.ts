import { useQuery, type QueryKey, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';
import { useRole } from '@/hooks/useRole';
import { isConsumerQueryAllowed } from '@/lib/marketing/staffChrome';

/**
 * `useQuery` for CONSUMER endpoints (`me/*`): it is disabled for internal staff (MARKETING), so public pages
 * never fire requests that the API rejects with 403 (M1.1-S1). Every other role behaves exactly like `useQuery`.
 * `useQuery` para endpoints de consumidor: deshabilitado para el staff interno; los demás roles no cambian.
 * The backend restriction (`NotStaffAccountGuard`) stays the authority; this only avoids avoidable 403s.
 */
export function useConsumerQuery<
  TQueryFnData = unknown,
  TError = Error,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(options: UseQueryOptions<TQueryFnData, TError, TData, TQueryKey>): UseQueryResult<TData, TError> {
  const { role } = useRole();
  const allowed = isConsumerQueryAllowed(role);
  const base = options.enabled;
  return useQuery({
    ...options,
    enabled:
      typeof base === 'function'
        ? (query) => allowed && base(query)
        : allowed && (base ?? true),
  });
}
