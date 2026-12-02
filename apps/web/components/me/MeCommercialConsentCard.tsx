'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button, Card, CardContent, useToast } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { useConsentActions, useMeConsent } from '@/lib/query/me-portal';
import type { MeConsentActionResult } from '@yo-te-invito/shared';

const MESSAGES: Record<MeConsentActionResult['status'], string> = {
  GRANTED: 'Listo: vas a recibir novedades por email.',
  ALREADY_GRANTED: 'Ya tenías esta preferencia registrada.',
  CONFIRMED: 'Listo: confirmaste tu suscripción por email.',
  REVOKED: 'Dejamos de enviarte emails comerciales.',
  NOTHING_TO_REVOKE: 'No tenías una suscripción activa.',
  NO_INTENT: 'No encontramos una solicitud pendiente.',
  EXPIRED: 'La solicitud venció. Podés volver a elegir tu preferencia.',
  TEXT_CHANGED: 'El texto cambió. Leelo y volvé a elegir tu preferencia.',
  INVALIDATED: 'La solicitud ya no es válida. Podés volver a elegir tu preferencia.',
  UNAVAILABLE: 'No podemos registrar tu preferencia en este momento.',
};

type Props = {
  /** `dashboard`: only shown when something needs the holder's attention. `account`: always shown. */
  variant: 'dashboard' | 'account';
};

/**
 * M3-S4 (D-MKT-26, D-MKT-28) — Commercial e-mail consent of the holder. INDEPENDENT of "Completá tu perfil": it never counts
 * for the percentage and is never required. The box is NEVER pre-checked (not even from a legacy subscription: that is shown
 * as information only); granting is an explicit act on the CURRENT text and revoking is always available. WhatsApp is disabled.
 */
export function MeCommercialConsentCard({ variant }: Props) {
  const { addToast } = useToast();
  const { data } = useMeConsent();
  const { confirmIntent, setEmailConsent } = useConsentActions();
  const [checked, setChecked] = useState(false);

  if (!data || !data.email) return null;
  const text = data.email;
  const busy = confirmIntent.isPending || setEmailConsent.isPending;
  const needsAttention = Boolean(data.pendingIntent) || (data.legacyOptIn && !data.grantedCurrentText) || (data.status === 'GRANTED' && !data.grantedCurrentText);
  if (variant === 'dashboard' && !needsAttention) return null;

  const onResult = (r: MeConsentActionResult) => addToast(MESSAGES[r.status], r.status === 'UNAVAILABLE' ? 'error' : 'success');
  const onError = (err: unknown) => addToast(getErrorMessage(err), 'error');

  return (
    <Card className="mt-6" data-testid="commercial-consent-card">
      <CardContent>
        <h3 className="font-medium text-text">Comunicaciones comerciales</h3>
        <p className="mt-1 text-sm text-text-muted">Es opcional y no afecta tu perfil ni el uso de Yo Te Invito.</p>

        {data.pendingIntent ? (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-text">
              {data.pendingIntent.confirmable
                ? 'Cuando te registraste elegiste recibir novedades. Confirmalo para activar la suscripción:'
                : 'El texto cambió desde tu registro. Leelo y elegí de nuevo tu preferencia:'}
            </p>
            <blockquote className="rounded border border-border/60 bg-bg-muted/30 px-3 py-2 text-sm text-text">{text.text}</blockquote>
            {data.pendingIntent.confirmable ? (
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={busy} onClick={() => confirmIntent.mutate(undefined, { onSuccess: onResult, onError })}>
                  Confirmar suscripción
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setEmailConsent.mutate({ action: 'REVOKE' }, { onSuccess: onResult, onError })}>
                  No quiero recibirlas
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {!data.pendingIntent && data.status === 'GRANTED' && data.grantedCurrentText ? (
          <div className="mt-3 space-y-3">
            <p className="text-sm text-text">Estás suscripto/a a las novedades por email.</p>
            <Button type="button" variant="outline" disabled={busy} onClick={() => setEmailConsent.mutate({ action: 'REVOKE' }, { onSuccess: onResult, onError })}>
              Dejar de recibir emails comerciales
            </Button>
          </div>
        ) : null}

        {!data.pendingIntent && !(data.status === 'GRANTED' && data.grantedCurrentText) ? (
          <div className="mt-3 space-y-3">
            {data.legacyOptIn ? (
              <div className="space-y-2">
                <p className="text-sm text-text-muted">
                  Tenías una suscripción anterior. Para seguir recibiendo novedades necesitamos que reconfirmes tu preferencia con el texto actual.
                </p>
                {/* M5.1 (D-MKT-51): the legacy toggle was retired; this is the accessible way to cancel the old subscription. */}
                <Button type="button" variant="outline" disabled={busy} onClick={() => setEmailConsent.mutate({ action: 'REVOKE' }, { onSuccess: onResult, onError })}>
                  Dar de baja la suscripción anterior
                </Button>
              </div>
            ) : null}
            {data.status === 'GRANTED' ? <p className="text-sm text-text-muted">Hay una nueva versión del texto: reconfirmá tu preferencia.</p> : null}
            {data.canGrant ? (
              <>
                <label className="flex items-start gap-3 text-sm text-text">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                  <span>{text.text}</span>
                </label>
                <label className="flex items-start gap-3 text-sm text-text-muted opacity-70">
                  <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" checked={false} disabled readOnly />
                  <span>Acepto recibir por WhatsApp novedades, promociones, descuentos y recomendaciones de Yo Te Invito. (Próximamente)</span>
                </label>
                <p className="text-xs text-text-muted">
                  Podés modificar tus preferencias o cancelar tu suscripción en cualquier momento. Tu decisión no afecta el acceso a los servicios de Yo Te Invito.{' '}
                  <Link href="/legal/privacidad" className="text-accent hover:underline" target="_blank" rel="noopener noreferrer">
                    Política de Privacidad
                  </Link>
                </p>
                <Button
                  type="button"
                  disabled={busy || !checked}
                  onClick={() => setEmailConsent.mutate({ action: 'GRANT', textVersionId: text.textVersionId }, { onSuccess: (r) => { setChecked(false); onResult(r); }, onError })}
                >
                  Guardar preferencia
                </Button>
              </>
            ) : (
              <p className="text-sm text-text-muted">Por ahora no podemos registrar esta preferencia. Verificá tu email o intentá más tarde.</p>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
