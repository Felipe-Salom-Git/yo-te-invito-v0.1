'use client';

import { useState } from 'react';
import type { CampaignDetailView, ConfirmationSummary } from '@yo-te-invito/shared';
import { Button, Input, QueryError, Select, useToast } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { formatInZone } from '@/lib/marketing/campaignsView';
import { ELIGIBILITY_REASON_LABELS } from '@/lib/marketing/contactsView';
import { apiErrorCode, checkSchedule, describeWarning, hasBlockingWarning } from '@/lib/marketing/confirmView';
import { useCampaignCapabilities, useCampaignMutations, useConfirmationPreview } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';

type Query = { mode: 'NOW' | 'AT'; scheduledAt?: string; timezone: string };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-text">{children}</dd>
    </div>
  );
}

function Summary({ s, timezone }: { s: ConfirmationSummary; timezone: string }) {
  const n = (v: number | null) => (v === null ? '—' : v.toLocaleString('es-AR'));
  return (
    <dl className="grid gap-4 rounded-xl border border-border bg-bg-muted/30 p-4 sm:grid-cols-2" aria-label="Resumen de la campaña">
      <Row label="Asunto">{s.subject}</Row>
      <Row label="Remitente">{s.sender ? `${s.sender.fromName} <${s.sender.fromAddress}>` : 'Sin remitente'}</Row>
      <Row label="Audiencia">
        {s.audience.kind === 'SEGMENT' ? `Segmento «${s.audience.segmentName ?? ''}»` : 'Filtros de la campaña'}
        {s.audience.filterKeys.length > 0 ? <span className="block text-xs text-text-muted">Criterios: {s.audience.filterKeys.join(', ')}</span> : null}
      </Row>
      <Row label="Fecha y hora">{s.mode === 'NOW' ? 'Al confirmar (inmediato)' : `${formatInZone(s.scheduledAt, timezone)} (${s.timezone})`}</Row>
      <Row label="Destinatarios estimados">
        <span className="block">Contactos que coinciden: <strong>{n(s.estimatedMatching)}</strong></span>
        <span className="block">Elegibles (reciben el email): <strong>{n(s.estimatedEligible)}</strong></span>
        <span className="block">Excluidos: <strong>{n(s.estimatedExcluded)}</strong></span>
        {s.excludedReasons && Object.keys(s.excludedReasons).length > 0 ? (
          <ul className="mt-1 flex flex-wrap gap-1.5 text-xs text-text-muted" aria-label="Motivos de exclusión">
            {Object.entries(s.excludedReasons).sort(([, a], [, b]) => b - a).map(([code, n]) => (
              <li key={code} className="rounded-full border border-border px-2 py-0.5">{(ELIGIBILITY_REASON_LABELS as Record<string, string>)[code] ?? code}: {n.toLocaleString('es-AR')}</li>
            ))}
          </ul>
        ) : s.estimatedExcluded ? <span className="mt-1 block text-xs text-text-muted">No se pudo calcular el detalle de los motivos.</span> : null}
        <span className="mt-1 block text-xs text-text-muted">Se recalcula al iniciar el envío; una baja posterior se respeta siempre.</span>
      </Row>
      <Row label="Publicaciones">
        {s.publications.length === 0 ? 'Ninguna' : (
          <ul className="space-y-0.5">
            {s.publications.map((p, i) => <li key={`${p.title}-${i}`}>{p.typeLabel}: {p.title}{p.available ? '' : ' — no disponible'}</li>)}
          </ul>
        )}
      </Row>
    </dl>
  );
}

/**
 * Explicit confirmation (D-MKT-40): the person sees the subject, sender, audience, estimates, exclusions, schedule and warnings FIRST,
 * then confirms THAT version (`expectedUpdatedAt`). No administrative approval exists. When sending is not available by
 * configuration the summary can be reviewed but not confirmed, and nothing is ever shown as sent.
 */
export function ConfirmationPanel({ campaign }: { campaign: CampaignDetailView }) {
  const identity = useMarketingIdentity();
  const { addToast } = useToast();
  const caps = useCampaignCapabilities(identity.id);
  const { confirm } = useCampaignMutations(identity.id);
  const [mode, setMode] = useState<'NOW' | 'AT'>('NOW');
  const [local, setLocal] = useState('');
  const [query, setQuery] = useState<Query | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [ack, setAck] = useState(false);
  const summary = useConfirmationPreview(identity.id, campaign.id, query ?? { mode: 'NOW', timezone: campaign.timezone }, query !== null);
  const sendingAvailable = caps.data?.sendingAvailable === true;

  const review = () => {
    setAck(false);
    if (mode === 'AT') {
      const c = checkSchedule(local, campaign.timezone);
      if (!c.ok) return setScheduleError(c.message);
      setScheduleError(null);
      setQuery({ mode, scheduledAt: c.iso, timezone: campaign.timezone });
    } else {
      setScheduleError(null);
      setQuery({ mode: 'NOW', timezone: campaign.timezone });
    }
  };

  const s = summary.data;
  const blocking = s ? hasBlockingWarning(s.warnings) : true;
  const stale = apiErrorCode(confirm.error) === 'STALE_CONFIRMATION';
  const doConfirm = () => {
    if (!s || !query) return;
    confirm.mutate(
      { id: campaign.id, body: { mode: query.mode, ...(query.scheduledAt ? { scheduledAt: query.scheduledAt } : {}), timezone: query.timezone, expectedUpdatedAt: s.expectedUpdatedAt, acknowledge: true } },
      { onSuccess: () => addToast('Campaña confirmada y programada', 'success'), onError: (e) => { if (apiErrorCode(e) === 'STALE_CONFIRMATION') void summary.refetch(); } },
    );
  };

  return (
    <section className="space-y-4 rounded-xl border border-border p-4" aria-label="Confirmar campaña">
      <h2 className="text-lg font-medium text-text">Confirmar y programar</h2>
      {!caps.isLoading && !sendingAvailable ? (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200" role="status">
          Envío no disponible por configuración. Podés revisar el resumen, pero no confirmar ni programar.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="¿Cuándo se envía?" value={mode} onChange={(e) => { setMode(e.target.value === 'AT' ? 'AT' : 'NOW'); setQuery(null); }} options={[{ value: 'NOW', label: 'Al confirmar' }, { value: 'AT', label: 'En una fecha y hora' }]} />
        {mode === 'AT' ? <Input label={`Fecha y hora (${campaign.timezone})`} type="datetime-local" value={local} onChange={(e) => { setLocal(e.target.value); setQuery(null); }} error={scheduleError ?? undefined} /> : null}
      </div>
      <Button size="sm" variant="outline" onClick={review} disabled={summary.isFetching}>{summary.isFetching ? 'Calculando…' : 'Revisar resumen'}</Button>

      {query && summary.isError ? <QueryError message={getErrorMessage(summary.error)} onRetry={() => summary.refetch()} /> : null}
      {s ? (
        <div className="space-y-3">
          <Summary s={s} timezone={campaign.timezone} />
          {s.warnings.length > 0 ? (
            <ul className="space-y-1" aria-label="Advertencias">
              {s.warnings.map((w) => {
                const d = describeWarning(w);
                return <li key={w} className={`rounded border px-3 py-1.5 text-sm ${d.blocking ? 'border-red-500/40 bg-red-500/10 text-red-200' : 'border-amber-500/40 bg-amber-500/10 text-amber-200'}`}>{d.text}</li>;
              })}
            </ul>
          ) : null}
          <label className="flex items-start gap-2 text-sm text-text">
            <input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} disabled={blocking || !sendingAvailable} />
            <span>Revisé el asunto, el remitente, la audiencia y la fecha, y confirmo que quiero {query?.mode === 'NOW' ? 'iniciar el envío ahora' : 'programar este envío'}. Sé que puedo cancelarlo mientras no haya terminado.</span>
          </label>
          {confirm.isError ? (
            <p className="text-sm text-red-300" role="alert">
              {stale ? 'La campaña cambió mientras la revisabas. Actualizamos el resumen: revisalo de nuevo antes de confirmar.' : getErrorMessage(confirm.error)}
            </p>
          ) : null}
          <Button onClick={doConfirm} disabled={!ack || blocking || !sendingAvailable || confirm.isPending}>{confirm.isPending ? 'Confirmando…' : 'Confirmar'}</Button>
        </div>
      ) : null}
    </section>
  );
}
