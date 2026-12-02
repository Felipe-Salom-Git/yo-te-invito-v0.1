'use client';

import { useEffect } from 'react';
import { signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { notifyWebExplicitLogout } from '@/lib/auth/clientRefreshCoordinator';
import { MARKETING_LOGIN_HREF } from '@/lib/marketing/marketingNavConfig';

/** Sign-out of internal staff: returns to the staff sign-in, never to the public consumer site. */
export default function MarketingLogoutPage() {
  const router = useRouter();

  useEffect(() => {
    notifyWebExplicitLogout();
    signOut({ redirect: false })
      .catch(() => undefined)
      .then(() => {
        router.replace(MARKETING_LOGIN_HREF);
        router.refresh();
      });
  }, [router]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <p className="text-text-muted">Cerrando sesión…</p>
    </div>
  );
}
