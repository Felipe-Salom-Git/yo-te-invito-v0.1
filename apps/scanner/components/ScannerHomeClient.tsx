'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ScannerBrandHeader } from '@/components/ScannerBrandHeader';
import { ScannerLoginForm } from '@/components/ScannerLoginForm';
import { useScannerSession } from '@/hooks/use-scanner-session';
import { consumeScannerAuthNotice } from '@/lib/auth/session';

export function ScannerHomeClient() {
  const router = useRouter();
  const { session, hydrated, saveSession } = useScannerSession();
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    if (hydrated && !session) {
      const notice = consumeScannerAuthNotice();
      if (notice) setAuthNotice(notice);
    }
  }, [hydrated, session]);

  useEffect(() => {
    if (hydrated && session) {
      router.replace('/door');
    }
  }, [hydrated, session, router]);

  if (!hydrated) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-scanner-bg p-6">
        <p className="text-scanner-muted">Cargando…</p>
      </main>
    );
  }

  if (session) return null;

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-scanner-bg p-6">
      <div className="mb-8">
        <ScannerBrandHeader />
      </div>
      {authNotice && (
        <div
          role="alert"
          className="mb-4 w-full max-w-sm rounded-lg border border-amber-700/70 bg-amber-950/50 px-4 py-3 text-sm text-amber-200"
        >
          {authNotice}
        </div>
      )}
      <ScannerLoginForm onSuccess={saveSession} />
    </main>
  );
}
