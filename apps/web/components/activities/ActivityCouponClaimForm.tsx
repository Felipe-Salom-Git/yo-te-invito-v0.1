'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRole } from '@/hooks/useRole';
import { isInternalStaffRole } from '@/lib/marketing/staffChrome';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { useTenant } from '@/hooks/useTenant';
import { isQrPreparingVisible } from '@/lib/ux/qrPreparing';
import { QrPreparingOverlay } from '@/components/ux/QrPreparingOverlay';

const TENANT_FALLBACK = 'tenant-demo';

export function ActivityCouponClaimForm({ couponId }: { couponId: string }) {
  const { data: session, status } = useSession();
  const { role } = useRole();
  const router = useRouter();
  const repos = useRepositories();
  const { tenantId } = useTenant();
  const t = tenantId || TENANT_FALLBACK;
  const isLoggedIn = status === 'authenticated' && !!session?.user;
  const sessionEmail = (session?.user as { email?: string } | undefined)?.email?.trim() ?? '';
  const [email, setEmail] = useState(sessionEmail);
  const [error, setError] = useState<string | null>(null);

  const claimMutation = useMutation({
    mutationFn: () =>
      repos.activityCoupons.claimPublic(t, couponId, isLoggedIn ? sessionEmail : email.trim()),
    onSuccess: (result) => {
      const params = new URLSearchParams({
        token: result.accessToken,
        tenantId: t,
      });
      router.push(`/excursiones/cupones/reclamo/${result.claimId}?${params.toString()}`);
    },
    onError: (err: Error) => setError(err.message || 'No se pudo reclamar el cupón'),
  });

  const preparing = isQrPreparingVisible(claimMutation, { keepOnSuccess: true });

  // Internal staff accounts cannot claim benefits as consumers (D-MKT-8).
  if (isInternalStaffRole(role)) {
    return (
      <p className="rounded border border-border bg-bg-muted p-3 text-sm text-text-muted">
        Las cuentas internas de staff no pueden reclamar beneficios.
      </p>
    );
  }

  return (
    <form
      className="rounded-xl border border-accent/40 bg-accent/5 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const targetEmail = isLoggedIn ? sessionEmail : email.trim();
        if (!targetEmail) {
          setError('Ingresá tu email');
          return;
        }
        if (preparing) return;
        claimMutation.mutate();
      }}
    >
      <QrPreparingOverlay open={preparing} />
      <h2 className="text-lg font-semibold text-text">Reclamar cupón</h2>
      <p className="mt-1 text-sm text-text-muted">
        {isLoggedIn
          ? `Lo guardamos en tu cuenta${sessionEmail ? ` (${sessionEmail})` : ''}.`
          : 'Ingresá tu email para emitir el QR y el código corto.'}
      </p>
      {!isLoggedIn && (
        <input
          type="email"
          className="mt-3 w-full rounded border border-border bg-bg px-3 py-2 text-text"
          placeholder="email@ejemplo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={preparing}
        />
      )}
      {error ? <p className="mt-2 text-sm text-red-400">{error}</p> : null}
      <button
        type="submit"
        disabled={preparing}
        className="mt-4 rounded bg-accent px-4 py-2 text-sm font-medium text-bg hover:bg-accent-hover disabled:opacity-50"
      >
        {preparing ? 'Reclamando…' : 'Reclamar'}
      </button>
    </form>
  );
}
