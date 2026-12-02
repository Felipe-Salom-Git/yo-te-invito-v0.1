'use client';

import type { MarketingCampaignObjective, MarketingCampaignStatus } from '@yo-te-invito/shared';
import { CAMPAIGN_STATUS_HELP, CAMPAIGN_STATUS_LABELS, CAMPAIGN_STATUS_TONE, OBJECTIVE_HELP, SENDING_UNAVAILABLE_MESSAGE, objectiveLabel } from '@/lib/marketing/campaignsView';
import { useCampaignCapabilities } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';

/** Status of a campaign, exactly as the backend lifecycle names it (never invented in the UI). */
export function CampaignStatusBadge({ status }: { status: MarketingCampaignStatus }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${CAMPAIGN_STATUS_TONE[status]}`} title={CAMPAIGN_STATUS_HELP[status]}>
      {CAMPAIGN_STATUS_LABELS[status]}
    </span>
  );
}

/** Commercial objective of a campaign, or «Sin clasificar» (an unclassified campaign is never given an inferred objective). */
export function ObjectiveBadge({ objective }: { objective: MarketingCampaignObjective | null | undefined }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${objective ? 'border-violet-500/40 bg-violet-500/10 text-violet-300' : 'border-border text-text-muted'}`}
      title={objective ? OBJECTIVE_HELP[objective] : 'Esta campaña no tiene un objetivo asignado.'}
    >
      Objetivo: {objectiveLabel(objective)}
    </span>
  );
}

/**
 * Operational state reported by the SERVER (booleans only): when real sending is not available by configuration the portal says so.
 * Drafts, templates, audiences and previews keep working; nothing is ever shown as sent when it was not.
 */
export function SendingNotice() {
  const identity = useMarketingIdentity();
  const caps = useCampaignCapabilities(identity.id);
  if (caps.isLoading || caps.isError || !caps.data) return null;
  if (caps.data.sendingAvailable) return null;
  return (
    <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200" role="status">
      {SENDING_UNAVAILABLE_MESSAGE}
    </p>
  );
}

/** Read-only banner for ADMIN: it supervises, it has no authoring tool of its own (D-MKT-39). */
export function SupervisionNotice() {
  const identity = useMarketingIdentity();
  if (identity.role !== 'ADMIN') return null;
  return (
    <p className="rounded-lg border border-border bg-bg-muted/40 p-3 text-sm text-text-muted" role="note">
      Estás supervisando como administrador: podés consultar campañas, resultados e historial y detener campañas programadas o en curso. Para crear o
      enviar campañas hace falta una cuenta de Marketing independiente.
    </p>
  );
}

export function SkeletonRows({ rows = 3, label }: { rows?: number; label: string }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-24 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" />
      ))}
    </div>
  );
}
