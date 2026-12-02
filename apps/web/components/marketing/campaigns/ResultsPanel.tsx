'use client';

import { useState } from 'react';
import type { CampaignDetailView, CampaignRecipientRow, CampaignResendResult } from '@yo-te-invito/shared';
import { Button, QueryError, Select, useToast } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { campaignActions, formatInZone } from '@/lib/marketing/campaignsView';
import {
  METRIC_LABELS,
  RECIPIENT_STATUS_LABELS,
  RESEND_MAX,
  isResendCandidate,
  newRequestKey,
  rejectLabel,
  resendAllowance,
  toggleSelection,
} from '@/lib/marketing/confirmView';
import { useCampaignMetrics, useCampaignMutations, useCampaignRecipients } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { SkeletonRows } from './CampaignBits';

const STATUS_FILTERS = ['', 'SENT', 'FAILED', 'UNCERTAIN', 'PENDING', 'SKIPPED', 'CANCELLED'] as const;

function Metrics({ campaign }: { campaign: CampaignDetailView }) {
  const identity = useMarketingIdentity();
  const metrics = useCampaignMetrics(identity.id, campaign.id, true);
  if (metrics.isError) return <QueryError message={getErrorMessage(metrics.error)} onRetry={() => metrics.refetch()} />;
  if (metrics.isLoading || !metrics.data) return <SkeletonRows rows={1} label="Cargando métricas" />;
  const m = metrics.data;
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {METRIC_LABELS.map(({ key, label, help }) => (
          <div key={key} className="rounded-lg border border-border bg-bg-muted/30 p-3" title={help}>
            <dt className="text-xs text-text-muted">{label}</dt>
            <dd className="text-xl font-semibold text-text">{m[key] === null ? '—' : (m[key] as number).toLocaleString('es-AR')}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-text-muted">
        «Aceptado por SMTP» significa que el servidor de correo recibió el mensaje; no es lo mismo que entregado en la bandeja. El sistema no mide aperturas ni clics.
      </p>
      <Button size="sm" variant="outline" onClick={() => void metrics.refetch()} disabled={metrics.isFetching}>{metrics.isFetching ? 'Actualizando…' : 'Actualizar'}</Button>
    </div>
  );
}

function ResendDialog({ campaignId, count, total, onDone, onClose, ids }: { campaignId: string; count: number; total: number; ids: string[]; onDone: (r: CampaignResendResult) => void; onClose: () => void }) {
  const identity = useMarketingIdentity();
  const { resend } = useCampaignMutations(identity.id);
  const [key] = useState(() => newRequestKey());
  const [ack, setAck] = useState(false);
  return (
    <div className="space-y-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4" role="alertdialog" aria-label="Confirmar reenvío">
      <p className="text-sm text-amber-100">Vas a pedir el reenvío de <strong>{count}</strong> destinatario{count === 1 ? '' : 's'} (máximo {RESEND_MAX} por solicitud; la campaña admite hasta {resendAllowance(total)} reenvíos en total y 2 por destinatario).</p>
      <p className="text-sm text-amber-100">Atención: en un resultado incierto el mensaje pudo haber llegado. Reenviar puede generar <strong>duplicados</strong>. Cada reenvío vuelve a revisar el consentimiento, las bajas, las supresiones y el cupo diario; si algo cambió, se omite.</p>
      <p className="text-xs text-amber-100">Los destinatarios aceptados por el servidor de correo no se reenvían: para volver a comunicarte con ellos, creá una campaña nueva.</p>
      <label className="flex items-start gap-2 text-sm text-amber-50"><input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} /><span>Entiendo que puede haber mensajes duplicados.</span></label>
      {resend.isError ? <p className="text-sm text-red-200" role="alert">{getErrorMessage(resend.error)}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" disabled={!ack || resend.isPending} onClick={() => resend.mutate({ id: campaignId, body: { recipientIds: ids, requestKey: key, acknowledgeDuplicates: true } }, { onSuccess: onDone })}>{resend.isPending ? 'Solicitando…' : 'Solicitar reenvío'}</Button>
        <Button size="sm" variant="outline" onClick={onClose}>Cancelar</Button>
      </div>
    </div>
  );
}

function Recipients({ campaign, total }: { campaign: CampaignDetailView; total: number }) {
  const identity = useMarketingIdentity();
  const { addToast } = useToast();
  const actions = campaignActions(identity.role, campaign);
  const [status, setStatus] = useState<string>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState(false);
  const [result, setResult] = useState<CampaignResendResult | null>(null);
  const list = useCampaignRecipients(identity.id, campaign.id, { status: status || undefined, page, limit: 20 }, true);
  const data = list.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56"><Select label="Estado del destinatario" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); setSelected([]); }} options={STATUS_FILTERS.map((s) => ({ value: s, label: s ? RECIPIENT_STATUS_LABELS[s] : 'Todos' }))} /></div>
        {actions.canResend && selected.length > 0 ? <Button size="sm" onClick={() => setDialog(true)}>Reenviar seleccionados ({selected.length})</Button> : null}
      </div>
      <p className="text-xs text-text-muted">Los correos se muestran enmascarados. No se pueden descargar.</p>
      {dialog ? (
        <ResendDialog
          campaignId={campaign.id}
          ids={selected}
          count={selected.length}
          total={total}
          onClose={() => setDialog(false)}
          onDone={(r) => { setResult(r); setDialog(false); setSelected([]); addToast(r.replayed ? 'La solicitud ya se había procesado' : `${r.queued} reenvío${r.queued === 1 ? '' : 's'} en cola`, 'success'); }}
        />
      ) : null}
      {result ? (
        <div className="space-y-1 rounded-lg border border-border bg-bg-muted/30 p-3 text-sm" role="status">
          <p>Solicitados: <strong>{result.requested}</strong> · En cola: <strong>{result.queued}</strong>{result.replayed ? ' · (solicitud repetida: sin cambios)' : ''}</p>
          {result.rejected.length > 0 ? <ul className="list-disc pl-5 text-text-muted">{result.rejected.map((r) => <li key={r.recipientId}>{rejectLabel(r.reason)}</li>)}</ul> : null}
          <p className="text-xs text-text-muted">«En cola» no significa enviado: cada reenvío vuelve a revisar elegibilidad y cupo antes de intentarse.</p>
        </div>
      ) : null}
      {list.isError ? (
        <QueryError message={getErrorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <SkeletonRows rows={2} label="Cargando destinatarios" />
      ) : data && data.items.length === 0 ? (
        <p className="text-sm text-text-muted">No hay destinatarios con ese estado.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <caption className="sr-only">Destinatarios de la campaña</caption>
            <thead className="text-xs uppercase text-text-muted">
              <tr>{actions.canResend ? <th scope="col" className="w-8 py-2"><span className="sr-only">Elegir</span></th> : null}<th scope="col" className="py-2">Correo</th><th scope="col">Estado</th><th scope="col">Intentos</th><th scope="col">Último intento</th><th scope="col">Detalle</th></tr>
            </thead>
            <tbody>
              {data?.items.map((r: CampaignRecipientRow) => {
                const can = actions.canResend && isResendCandidate(r);
                return (
                  <tr key={r.id} className="border-t border-border/60">
                    {actions.canResend ? <td className="py-2">{can ? <input type="checkbox" aria-label={`Elegir ${r.target} para reenviar`} checked={selected.includes(r.id)} onChange={() => setSelected((s) => toggleSelection(s, r.id))} /> : null}</td> : null}
                    <td className="py-2 font-mono text-xs">{r.target}</td>
                    <td>{RECIPIENT_STATUS_LABELS[r.status] ?? r.status}{r.unsubscribed ? ' · baja' : ''}</td>
                    <td>{r.attempts}{r.resendCount > 0 ? ` (+${r.resendCount} reenv.)` : ''}</td>
                    <td className="text-xs text-text-muted">{formatInZone(r.lastAttemptAt, campaign.timezone)}</td>
                    <td className="text-xs text-text-muted">{r.skipReason ?? r.failureCode ?? (r.nextAttemptAt ? `Reintento ${formatInZone(r.nextAttemptAt, campaign.timezone)}` : '')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && pages > 1 ? (
        <nav className="flex items-center gap-3 text-sm text-text-muted" aria-label="Paginación de destinatarios">
          <Button size="sm" variant="outline" disabled={page <= 1 || list.isFetching} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
          <span>Página {data.page} de {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages || list.isFetching} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
        </nav>
      ) : null}
    </div>
  );
}

/** Results of a campaign: REAL engine counters only (no opens, clicks, conversions or deliverability) and the masked recipient list. */
export function ResultsPanel({ campaign }: { campaign: CampaignDetailView }) {
  const identity = useMarketingIdentity();
  const metrics = useCampaignMetrics(identity.id, campaign.id, true);
  const total = metrics.data?.eligible ?? 0;
  return (
    <section className="space-y-4" aria-label="Resultados">
      <Metrics campaign={campaign} />
      <h3 className="text-base font-medium text-text">Destinatarios</h3>
      <Recipients campaign={campaign} total={total} />
    </section>
  );
}
