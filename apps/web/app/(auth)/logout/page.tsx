'use client';

import { useEffect } from 'react';
import { signOut } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { notifyWebExplicitLogout } from '@/lib/auth/clientRefreshCoordinator';

export default function LogoutPage() {
  const router = useRouter();

  useEffect(() => {
    notifyWebExplicitLogout();
    signOut({ redirect: false }).then(() => {
      router.replace('/home');
      router.refresh();
    });
  }, [router]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <p className="text-text-muted">Cerrando sesión…</p>
    </div>
  );
}
