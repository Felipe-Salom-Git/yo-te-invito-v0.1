import { useQuery } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { adminCampaignsKeys } from '@/lib/query/keys';

export function useAdminCampaignsList(
  query?: { status?: string; channel?: string; page?: number },
) {
  const repos = useRepositories();
  const filtersKey = JSON.stringify(query ?? {});
  return useQuery({
    queryKey: adminCampaignsKeys.list(filtersKey),
    queryFn: () => repos.adminCampaigns.list(query),
  });
}

export function useAdminCampaign(id: string, enabled = true) {
  const repos = useRepositories();
  return useQuery({
    queryKey: adminCampaignsKeys.detail(id),
    queryFn: () => repos.adminCampaigns.get(id),
    enabled: enabled && Boolean(id),
    refetchInterval: (q) => (q.state.data?.status === 'SENDING' ? 2500 : false),
  });
}

export function useAdminCampaignPreview(id: string, enabled = true) {
  const repos = useRepositories();
  return useQuery({
    queryKey: adminCampaignsKeys.preview(id),
    queryFn: () => repos.adminCampaigns.preview(id),
    enabled: enabled && Boolean(id),
  });
}

export function useAdminCampaignDeliveries(
  id: string,
  query?: { status?: string; page?: number },
) {
  const repos = useRepositories();
  const filtersKey = JSON.stringify(query ?? {});
  return useQuery({
    queryKey: adminCampaignsKeys.deliveries(id, filtersKey),
    queryFn: () => repos.adminCampaigns.listDeliveries(id, query),
    enabled: Boolean(id),
  });
}
