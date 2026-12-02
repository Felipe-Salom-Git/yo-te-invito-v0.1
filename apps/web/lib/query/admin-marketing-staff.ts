import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { adminMarketingStaffKeys } from '@/lib/query/keys';
import type {
  CreateMarketingStaffBody,
  MarketingStaffListQuery,
  ResetMarketingStaffPasswordBody,
  RevokeMarketingStaffBody,
  UpdateMarketingStaffBody,
} from '@yo-te-invito/shared';

/**
 * M1-S3 — Hooks for ADMIN management of internal MARKETING staff accounts.
 * NOTE: mutations that return a generated password (create / setPassword) are consumed by the caller via
 * `mutateAsync` and are never written to the query cache: only the list (without secrets) is cached.
 * Los hooks que devuelven una contraseña generada no la guardan en la caché de consultas.
 */
export function useAdminMarketingStaffList(query: Partial<MarketingStaffListQuery>) {
  const repos = useRepositories();
  return useQuery({
    queryKey: adminMarketingStaffKeys.list(JSON.stringify(query)),
    queryFn: () => repos.adminMarketingStaff.list(query),
  });
}

function useInvalidatingMutation<TVars, TData>(fn: (vars: TVars) => Promise<TData>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Never keep mutation results (they may carry a one-time generated password).
    gcTime: 0,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: adminMarketingStaffKeys.all });
    },
  });
}

export function useCreateMarketingStaff() {
  const repos = useRepositories();
  return useInvalidatingMutation((body: CreateMarketingStaffBody) => repos.adminMarketingStaff.create(body));
}

export function useUpdateMarketingStaff() {
  const repos = useRepositories();
  return useInvalidatingMutation(({ userId, body }: { userId: string; body: UpdateMarketingStaffBody }) =>
    repos.adminMarketingStaff.update(userId, body),
  );
}

export function useSuspendMarketingStaff() {
  const repos = useRepositories();
  return useInvalidatingMutation((userId: string) => repos.adminMarketingStaff.suspend(userId));
}

export function useReactivateMarketingStaff() {
  const repos = useRepositories();
  return useInvalidatingMutation((userId: string) => repos.adminMarketingStaff.reactivate(userId));
}

export function useRevokeMarketingStaff() {
  const repos = useRepositories();
  return useInvalidatingMutation(({ userId, body }: { userId: string; body: RevokeMarketingStaffBody }) =>
    repos.adminMarketingStaff.revoke(userId, body),
  );
}

export function useSetMarketingStaffPassword() {
  const repos = useRepositories();
  return useInvalidatingMutation(
    ({ userId, body }: { userId: string; body: ResetMarketingStaffPasswordBody }) =>
      repos.adminMarketingStaff.setPassword(userId, body),
  );
}

export function useRemoveMarketingStaff() {
  const repos = useRepositories();
  return useInvalidatingMutation((userId: string) => repos.adminMarketingStaff.remove(userId));
}
