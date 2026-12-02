'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Role } from '@yo-te-invito/shared';
import { useRole } from '@/hooks/useRole';
import { ApiClientError } from '@/lib/api/client';
import { getErrorMessage } from '@/lib/errors';
import { useMarketingMe } from '@/lib/query/marketing';
import { getDefaultPortalHomeForRole } from '@/lib/navigation/rolePortalHome';
import { MARKETING_LOGIN_HREF } from '@/lib/marketing/marketingNavConfig';
import {
  decideMarketingGate,
  isMarketingPortalRole,
  marketingMeStateFromError,
  type MarketingMeState,
} from '@/lib/marketing/portalGate';
import { MarketingAccessLoader, MarketingAccessScreen } from './MarketingAccessScreen';
import { MarketingIdentityProvider } from './MarketingIdentityContext';
import { MarketingPortalShell } from './MarketingPortalShell';

/**
 * Access gate of `/marketing/*`. The SERVER decides (`GET /marketing/me` → `MarketingGuard`: role, status,
 * revocation, tenant); this component only avoids rendering anything before that answer and maps it to a UI.
 * - Nothing about the account is shown while loading, redirecting or after a denial.
 * - Denials (`forbidden`, `session-invalid`) are terminal screens: no redirect, hence no loops.
 * - The query refetches on focus, so a suspension/revocation is noticed when the tab returns.
 * El servidor decide; este componente no muestra nada antes de su respuesta y no genera bucles.
 */
export function MarketingPortalGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, status, role } = useRole();
  const user = session?.user as { userId?: string; id?: string } | undefined;
  const userId = user?.userId ?? user?.id;

  const enabled = status === 'authenticated' && isMarketingPortalRole(role);
  const me = useMarketingMe(userId, enabled);

  let meState: MarketingMeState = 'idle';
  if (enabled) {
    if (me.isError) {
      meState = marketingMeStateFromError(me.error instanceof ApiClientError ? me.error.status : undefined);
    } else if (me.isSuccess) {
      meState = 'success';
    } else {
      meState = 'loading';
    }
  }

  const decision = decideMarketingGate({ sessionStatus: status, role, me: meState });

  useEffect(() => {
    if (decision.kind === 'redirect-login') {
      router.replace(`${MARKETING_LOGIN_HREF}?callbackUrl=${encodeURIComponent(pathname ?? '/marketing')}`);
    } else if (decision.kind === 'redirect-home') {
      // Other roles go to their own portal; never back to /marketing.
      router.replace(getDefaultPortalHomeForRole(role));
    }
  }, [decision.kind, pathname, role, router]);

  switch (decision.kind) {
    case 'ready':
      return me.data ? (
        <MarketingIdentityProvider value={me.data}>
          <MarketingPortalShell>{children}</MarketingPortalShell>
        </MarketingIdentityProvider>
      ) : (
        <MarketingAccessLoader />
      );
    case 'forbidden':
    case 'session-invalid':
      return <MarketingAccessScreen kind={decision.kind} isAdmin={role === Role.ADMIN} />;
    case 'error':
      return (
        <MarketingAccessScreen
          kind="error"
          message={getErrorMessage(me.error)}
          onRetry={() => void me.refetch()}
        />
      );
    default:
      return <MarketingAccessLoader />;
  }
}
