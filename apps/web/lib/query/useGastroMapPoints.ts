'use client';

import { useQuery } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { useTenant } from '@/hooks/useTenant';
import { publicGastroKeys } from '@/lib/query/keys';

const TENANT_FALLBACK = 'tenant-demo';

/**
 * V3.4-E3 — The map follows the public freshness policy (`publicFreshness.ts`): a published,
 * edited or archived local shows up on the next visit, when coming back to the tab, or after a
 * local edit. One payload, so a refresh is a single cheap request.
 * El mapa sigue la política pública: se refresca al volver a la pestaña o tras una edición.
 */
export const GASTRO_MAP_STALE_TIME_MS = 60_000;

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
  });
}
