'use client';

import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  refreshStalePublicQueries,
  shouldRefreshPublicContentOnReturn,
} from '@/lib/query/publicFreshness';

/**
 * Mounted once by the public layout. When the visitor comes back to a public view (tab visible
 * again, or the page restored from the back/forward cache) it refetches the public queries that
 * are on screen and already stale. Quick tab switches (< stale time) do nothing.
 * Al volver a una vista pública refresca solo las consultas públicas visibles y vencidas.
 */
export function PublicContentFreshness() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const refresh = () => {
      if (!shouldRefreshPublicContentOnReturn(window.location.pathname)) return;
      void refreshStalePublicQueries(queryClient);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [queryClient]);

  return null;
}
