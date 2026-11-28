'use client';

import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useSession } from 'next-auth/react';
import { resolveQueryIdentity, shouldResetQueriesOnIdentityChange } from '@/lib/query/queryIdentity';

/**
 * Resets the query cache when the signed-in identity changes (login, logout, other account).
 * Mounted queries refetch with the new credentials; the session itself is not touched.
 * Resetea la caché de consultas al cambiar de identidad; no toca la sesión.
 */
export function QueryIdentityReset() {
  const queryClient = useQueryClient();
  const { data, status } = useSession();
  const identity = resolveQueryIdentity(status, data as Parameters<typeof resolveQueryIdentity>[1]);
  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (identity === null) return;
    if (shouldResetQueriesOnIdentityChange(previous.current, identity)) {
      void queryClient.resetQueries();
    }
    previous.current = identity;
  }, [identity, queryClient]);

  return null;
}
