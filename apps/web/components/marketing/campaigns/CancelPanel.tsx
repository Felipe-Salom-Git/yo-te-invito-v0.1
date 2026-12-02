'use client';

import { useState } from 'react';
import { CANCEL_REASONS, type CampaignDetailView } from '@yo-te-invito/shared';
import { Button, Select, useToast } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { campaignActions, isRunningStatus } from '@/lib/marketing/campaignsView';
import { CANCEL_REASON_LABELS } from '@/lib/marketing/confirmView';
import { useCampaignMutations } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';

/**
 * Cancel (the owner, MARKETING) or stop (ADMIN supervision). Both are explicit: a reason and a second click. While the campaign is
 * running, cancelling is a REQUEST: messages already accepted by the mail server cannot be recalled.
 */
export function CancelPanel({ campaign }: { campaign: CampaignDetailView }) {
  const identity = useMarketingIdentity();
  const { addToast } = useToast();
  const { cancel, stop } = useCampaignMutations(identity.id);
  const actions = campaignActions(identity.role, campaign);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof CANCEL_REASONS)[number]>('CHANGED_MIND');
  if (!actions.canCancel && !actions.canStop) return null;
  const isStop = actions.canStop && !actions.canCancel;
  const m = isStop ? stop : cancel;
  const running = isRunningStatus(campaign.status);
  const verb = isStop ? 'Detener' : 'Cancelar';

  return (
    <section className="space-y-3 rounded-xl border border-border p-4" aria-label={`${verb} campaña`}>
      {!open ? (
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{verb} campaña</Button>
      ) : (
        <div className="space-y-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3" role="alertdialog" aria-label={`Confirmar: ${verb.toLowerCase()} campaña`}>
          <p className="text-sm text-red-100">
            {running
              ? 'La campaña está en curso: se pide frenar el envío. Lo que el servidor de correo ya aceptó no se puede retirar.'
              : 'La campaña no se enviará. Podés duplicarla más tarde para volver a usarla.'}
          </p>
          <Select label="Motivo" value={reason} onChange={(e) => setReason(e.target.value as (typeof CANCEL_REASONS)[number])} options={CANCEL_REASONS.map((r) => ({ value: r, label: CANCEL_REASON_LABELS[r] }))} />
          {m.isError ? <p className="text-sm text-red-200" role="alert">{getErrorMessage(m.error)}</p> : null}
          <div className="flex gap-2">
            <Button size="sm" disabled={m.isPending} onClick={() => m.mutate({ id: campaign.id, body: { reason } }, { onSuccess: () => { setOpen(false); addToast(isStop ? 'Campaña detenida' : running ? 'Cancelación solicitada' : 'Campaña cancelada', 'success'); } })}>
              {m.isPending ? 'Procesando…' : `Sí, ${verb.toLowerCase()}`}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setOpen(false)}>No</Button>
          </div>
        </div>
      )}
    </section>
  );
}
