'use client';

import { useQuery } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { useTenant } from '@/hooks/useTenant';
import { publicGastroKeys } from '@/lib/query/keys';

const TENANT_FALLBACK = 'tenant-demo';

/** Map data changes rarely: keep it fresh for a few minutes, no refetch on focus. */
export const GASTRO_MAP_STALE_TIME_MS = 5 * 60 * 1000;

/**
 * V3.4-E2 — The ONE query behind the gastro map. Filters run in the browser over this payload,
 * so changing a filter never triggers another request.
 * La ÚNICA consulta del mapa. Los filtros se aplican en el navegador (sin pedidos extra).
 */
export function useGastroMapPoints() {
  const repos = useRepositories();
  const { tenantId } = useTenant();
  const t = tenantId || TENANT_FALLBACK;
  return useQuery({
    queryKey: publicGastroKeys.map(t),
    queryFn: () => repos.publicGastro.listMapPoints({ tenantId: t }),
    enabled: !!t,
    staleTime: GASTRO_MAP_STALE_TIME_MS,
    refetchOnWindowFocus: false,
  });
}
