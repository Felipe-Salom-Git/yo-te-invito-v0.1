'use client';

import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SessionProvider } from 'next-auth/react';
import { useState } from 'react';
import { ToastProvider } from '@/components';
import { ApiSessionExpiryWatcher } from '@/components/auth/ApiSessionExpiryWatcher';
import { QueryIdentityReset } from '@/components/query/QueryIdentityReset';
import { RepositoriesProvider } from '@/repositories/context';
import { CartProvider } from '@/context/CartContext';
import { markPublicQueriesStale, PUBLIC_CONTENT_STALE_TIME_MS } from '@/lib/query/publicFreshness';
import { shouldRetryQuery } from '@/lib/query/queryRetry';

function createQueryClient(): QueryClient {
  // Any successful edit/approve/publish/archive marks public content stale (no request now).
  // Cualquier mutación exitosa deja vencido el contenido público (sin pedir nada en el momento).
  const client: QueryClient = new QueryClient({
    mutationCache: new MutationCache({
      onSuccess: () => {
        void markPublicQueriesStale(client);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: PUBLIC_CONTENT_STALE_TIME_MS,
        refetchOnWindowFocus: false,
        retry: shouldRetryQuery,
      },
    },
  });
  return client;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createQueryClient);

  return (
    <SessionProvider refetchOnWindowFocus={false}>
      <QueryClientProvider client={queryClient}>
        <QueryIdentityReset />
        <RepositoriesProvider>
          <CartProvider>
            <ToastProvider>
              <ApiSessionExpiryWatcher />
              {children}
            </ToastProvider>
          </CartProvider>
        </RepositoriesProvider>
      </QueryClientProvider>
    </SessionProvider>
  );
}
