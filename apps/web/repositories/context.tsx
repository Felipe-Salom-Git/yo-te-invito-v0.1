'use client';

import { createContext, useContext, useEffect, useMemo, useRef } from 'react';
import { useSession } from 'next-auth/react';
import type { Repositories } from './interfaces';
import { ApiRepository } from './ApiRepository';
import { ApiClient } from '@/lib/api/client';
import { API_SESSION_REJECTED_EVENT } from '@/lib/auth/apiSessionExpiry';
import {
  readLatestCoordinatedAccessToken,
  requestWebTokenRefresh,
  syncCoordinatorFromSession,
} from '@/lib/auth/clientRefreshCoordinator';

function notifyApiSessionRejected() {
  window.dispatchEvent(new Event(API_SESSION_REJECTED_EVENT));
}

const RepositoriesContext = createContext<Repositories | null>(null);

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';

export function RepositoriesProvider({
  repositories: reposProp,
  children,
}: {
  repositories?: Repositories;
  children: React.ReactNode;
}) {
  const sessionState = useSession();
  const session = sessionState?.data ?? null;
  const sessionRef = useRef(session);
  const updateRef = useRef(sessionState?.update);

  sessionRef.current = session;
  updateRef.current = sessionState?.update;

  useEffect(() => {
    syncCoordinatorFromSession(session);
  }, [session]);

  const value = useMemo(() => {
    if (reposProp) return reposProp;
    const client = new ApiClient({
      baseUrl: API_BASE,
      getAuth: async () => {
        const current = sessionRef.current;
        const sessionToken = current?.user?.accessToken ?? null;
        return {
          token: readLatestCoordinatedAccessToken(sessionToken),
          userId: current?.user?.userId ?? current?.user?.id ?? null,
        };
      },
      refreshAuth: async ({ reason, staleToken }) =>
        requestWebTokenRefresh({
          reason,
          staleToken,
          updateSession: updateRef.current,
        }),
      onBearerRejected: notifyApiSessionRejected,
    });
    return new ApiRepository({ client, defaultTenantId: 'tenant-demo' });
  }, [reposProp]);

  return (
    <RepositoriesContext.Provider value={value}>
      {children}
    </RepositoriesContext.Provider>
  );
}

export function useRepositories(): Repositories {
  const ctx = useContext(RepositoriesContext);
  if (!ctx) {
    throw new Error('useRepositories must be used within RepositoriesProvider');
  }
  return ctx;
}
