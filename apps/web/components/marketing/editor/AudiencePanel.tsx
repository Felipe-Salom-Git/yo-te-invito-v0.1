'use client';

import { useState } from 'react';
import type { AudienceEstimateResponse, CampaignAudience, ContactFilters, MarketingCampaignObjective } from '@yo-te-invito/shared';
import { Button, QueryError, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { AUDIENCE_KIND_LABELS, AUDIENCE_PRESETS, audienceKindOf, sanitizeAudienceFilters } from '@/lib/marketing/blockEditor';
import { ELIGIBILITY_REASON_LABELS } from '@/lib/marketing/contactsView';
import { describeFilters } from '@/lib/marketing/segmentsView';
import { useMarketingSegments } from '@/lib/query/marketing';
import { useAudienceEstimate } from '@/lib/query/marketing-campaigns';
import { ContactsFilterBar } from '../contacts/ContactsFilterBar';
import { useMarketingIdentity } from '../MarketingIdentityContext';

const stable = (a: CampaignAudience | null) => JSON.stringify(a);
const reasonLabel = (code: string) => (ELIGIBILITY_REASON_LABELS as Record<string, string>)[code] ?? code;

function Estimate({ e }: { e: AudienceEstimateResponse }) {
  const reasons = e.excludedReasons ? Object.entries(e.excludedReasons).sort(([, a], [, b]) => b - a) : null;
  return (
    <div className="space-y-2 rounded-lg border border-border bg-bg-muted/30 p-3" role="status">
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-full border border-border px-2 py-0.5">Contactos que coinciden: <strong>{e.matching.toLocaleString('es-AR')}</strong></span>
        <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">Destinatarios elegibles por Email: <strong>{e.eligible.toLocaleString('es-AR')}</strong></span>
        <span className="rounded-full border border-border px-2 py-0.5">Excluidos: <strong>{e.excluded.toLocaleString('es-AR')}</strong></span>
      </div>
      <p className="text-xs text-text-muted">«Coinciden» son los contactos que cumplen el criterio; «elegibles» son los que además tienen consentimiento vigente y pueden recibir el email. Solo los elegibles reciben la campaña (máximo {e.limit.toLocaleString('es-AR')}).</p>
      {e.eligible === 0 ? <p className="text-sm text-amber-300">Esta audiencia no tiene destinatarios elegibles: no se podrá confirmar.</p> : null}
      {e.excluded > 0 ? (
        reasons ? (
          <ul className="flex flex-wrap gap-1.5 text-xs text-text-muted" aria-label="Motivos de exclusión">
            {reasons.map(([code, n]) => <li key={code} className="rounded-full border border-border px-2 py-0.5">{reasonLabel(code)}: {n.toLocaleString('es-AR')}</li>)}
          </ul>
        ) : <p className="text-xs text-text-muted">No se pudo calcular el detalle de los motivos de exclusión.</p>
      ) : null}
    </div>
  );
}

/**
 * Audience of a campaign: a saved SEGMENT (used, never modified) or filters of this campaign — never both and never a list of
 * addresses (email/phone filters are dropped). The numbers come from the same server services as the confirmation; an incomplete
 * calculation is an error, never a partial figure. External contacts without an account stay out until M5.2.
 */
export function AudiencePanel({ audience, onChange, readOnly = false, objective = null }: { audience: CampaignAudience | null; onChange: (a: CampaignAudience | null) => void; readOnly?: boolean; objective?: MarketingCampaignObjective | null }) {
  const identity = useMarketingIdentity();
  const segments = useMarketingSegments(identity.id);
  const estimate = useAudienceEstimate();
  const [result, setResult] = useState<{ key: string; data: AudienceEstimateResponse } | null>(null);
  const [removed, setRemoved] = useState<string[]>([]);
  const kind = audience?.kind ?? 'NONE';
  const fresh = result && result.key === stable(audience) ? result.data : null;
  const filters: ContactFilters = audience?.kind === 'FILTERS' ? (audience.filters as ContactFilters) : {};

  const run = () => {
    if (!audience) return;
    const key = stable(audience);
    estimate.mutate({ audience }, { onSuccess: (data) => setResult({ key, data }) });
  };

  return (
    <section className="space-y-3" aria-label="Audiencia">
      <Select
        label="¿A quién se envía?"
        value={kind}
        disabled={readOnly}
        onChange={(e) => {
          setResult(null);
          setRemoved([]);
          const v = e.target.value;
          onChange(v === 'SEGMENT' ? { kind: 'SEGMENT', segmentId: '' } : v === 'FILTERS' ? { kind: 'FILTERS', filters: {} as never } : null);
        }}
        options={[
          { value: 'NONE', label: 'Todavía sin elegir' },
          { value: 'SEGMENT', label: 'Un segmento guardado' },
          { value: 'FILTERS', label: 'Filtros de esta campaña' },
        ]}
      />
      {audience?.kind === 'SEGMENT' ? (
        segments.isError ? (
          <QueryError message={getErrorMessage(segments.error)} onRetry={() => segments.refetch()} />
        ) : (
          <Select
            label="Segmento"
            value={audience.segmentId}
            disabled={readOnly}
            onChange={(e) => { setResult(null); onChange(e.target.value ? { kind: 'SEGMENT', segmentId: e.target.value } : { kind: 'SEGMENT', segmentId: '' }); }}
            options={[{ value: '', label: segments.isLoading ? 'Cargando segmentos…' : 'Elegí un segmento' }, ...(segments.data?.items ?? []).filter((s) => s.filters).map((s) => ({ value: s.id, label: s.name }))]}
          />
        )
      ) : null}
      {!readOnly ? (
        <div className="space-y-1.5" role="group" aria-label="Atajos de audiencia">
          <p className="text-xs text-text-muted">
            {objective === 'CAPTACION' ? 'Para una campaña de captación podés partir de los contactos externos elegibles. ' : 'Atajos para empezar: '}
            Después podés ajustar los filtros. Solo reciben la campaña quienes tienen consentimiento vigente.
          </p>
          <div className="flex flex-wrap gap-2">
            {AUDIENCE_PRESETS.map((p) => (
              <Button
                key={p.id}
                size="sm"
                variant={objective === 'CAPTACION' && p.id === 'EXTERNAL' ? 'primary' : 'outline'}
                title={p.help}
                onClick={() => {
                  setResult(null);
                  setRemoved([]);
                  onChange({ kind: 'FILTERS', filters: p.filters as never });
                }}
              >
                {p.label}
              </Button>
            ))}
          </div>
        </div>
      ) : null}
      {audience?.kind === 'FILTERS' ? (
        <div className="space-y-2">
          {Object.keys(filters).length > 0 ? <p className="text-sm text-text" role="status">Audiencia: <strong>{AUDIENCE_KIND_LABELS[audienceKindOf(filters)]}</strong></p> : null}
          {describeFilters(filters).length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Filtros aplicados">
              {describeFilters(filters).map((f) => <li key={f} className="rounded-full border border-border bg-bg-muted/40 px-2 py-0.5 text-xs text-text-muted">{f}</li>)}
            </ul>
          ) : <p className="text-sm text-text-muted">Aplicá al menos un filtro.</p>}
          {!readOnly ? (
            <ContactsFilterBar
              value={filters}
              busy={estimate.isPending}
              onApply={(f) => {
                const s = sanitizeAudienceFilters(f);
                setRemoved(s.removed);
                setResult(null);
                onChange({ kind: 'FILTERS', filters: s.filters as never });
              }}
            />
          ) : null}
          {removed.length > 0 ? <p className="text-xs text-amber-300" role="status">Se ignoraron los filtros por {removed.join(' y ')}: una campaña no se arma con direcciones sueltas, solo con criterios sobre la base de contactos.</p> : null}
        </div>
      ) : null}
      {audience && (audience.kind === 'FILTERS' ? Object.keys(filters).length > 0 : audience.segmentId !== '') ? (
        <div className="space-y-2">
          <Button size="sm" variant="outline" onClick={run} disabled={estimate.isPending}>{estimate.isPending ? 'Calculando…' : fresh ? 'Recalcular' : 'Calcular audiencia'}</Button>
          {estimate.isError ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(estimate.error)}</p> : null}
          {fresh ? <Estimate e={fresh} /> : <p className="text-xs text-text-muted">Las cantidades se calculan con los datos de hoy y se vuelven a calcular al confirmar.</p>}
        </div>
      ) : null}
    </section>
  );
}
