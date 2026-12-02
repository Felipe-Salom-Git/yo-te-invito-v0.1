'use client';

import { useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRole } from '@/hooks/useRole';
import { isInternalStaffRole } from '@/lib/marketing/staffChrome';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { useRepositories } from '@/repositories/context';
import { useTenant } from '@/hooks/useTenant';
import { POST_QR_EMAIL_NOTICE_BODY } from '@/lib/ux/email-inbox-notices';
import { isQrPreparingVisible, QR_PREPARING_MODE } from '@/lib/ux/qrPreparing';
import { QrPreparingOverlay } from '@/components/ux/QrPreparingOverlay';
import { createGastroClaimRequestKey } from '@/lib/gastro/claim-request-key';

const TENANT_FALLBACK = 'tenant-demo';

export function GastroDiscountClaimForm({
  discountId,
  claimable,
}: {
  discountId: string;
  claimable: boolean;
}) {
  const { data: session, status } = useSession();
  const { role } = useRole();
  const router = useRouter();
  const repos = useRepositories();
  const { tenantId } = useTenant();
  const t = tenantId || TENANT_FALLBACK;

  const isLoggedIn = status === 'authenticated' && !!session?.user;
  const sessionEmail =
    (session?.user as { email?: string } | undefined)?.email?.trim() ?? '';

  const [email, setEmail] = useState(sessionEmail);
  const [error, setError] = useState<string | null>(null);
  // V3.4-E1: one key per submit; kept after a failure so a retry cannot duplicate a QR the
  // server may already have created, renewed after success so the next request is a new QR.
  const requestKeyRef = useRef<string | null>(null);

  const claimMutation = useMutation({
    mutationFn: (requestKey: string) =>
      repos.publicGastro.claimDiscount(discountId, {
        tenantId: t,
        email: isLoggedIn ? sessionEmail : email.trim(),
        requestKey,
      }),
    onSuccess: (result) => {
      requestKeyRef.current = null;
      const params = new URLSearchParams({
        token: result.accessToken,
        tenantId: t,
      });
      router.push(`/descuentos/reclamo/${result.claimId}?${params.toString()}`);
    },
    onError: (err: Error) => {
      setError(err.message || 'No se pudo reclamar el descuento');
    },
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

  if (!claimable) {
    return (
      <p className="rounded-lg border border-border bg-bg-muted px-4 py-3 text-sm text-text-muted">
        Este descuento aún no está disponible para reclamar.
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
        requestKeyRef.current ??= createGastroClaimRequestKey();
        claimMutation.mutate(requestKeyRef.current);
      }}
    >
      <QrPreparingOverlay open={preparing} mode={QR_PREPARING_MODE.CREATE_AND_SEND} />
      <h2 className="text-lg font-semibold text-text">Solicitar descuento</h2>
      <p className="mt-1 text-sm text-text-muted">
        {isLoggedIn
          ? `Te enviamos el QR a ${sessionEmail}. También podés verlo en la siguiente pantalla y desde Mi cuenta.`
          : POST_QR_EMAIL_NOTICE_BODY}
      </p>

      {!isLoggedIn && (
        <>
          <label className="mt-4 block text-sm font-medium text-text" htmlFor="claim-email">
            Email
          </label>
          <input
            id="claim-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-border bg-bg px-3 py-2 text-text"
            placeholder="tu@email.com"
            disabled={preparing}
          />
        </>
      )}

      {error && <p className="mt-2 text-sm text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={preparing}
        className="mt-4 w-full rounded-lg bg-accent px-4 py-3 text-sm font-semibold text-bg transition hover:opacity-90 disabled:opacity-60"
      >
        {preparing
          ? 'Enviando…'
          : isLoggedIn
            ? 'Enviar QR a mi email'
            : 'Solicitar descuento'}
      </button>
    </form>
  );
}
