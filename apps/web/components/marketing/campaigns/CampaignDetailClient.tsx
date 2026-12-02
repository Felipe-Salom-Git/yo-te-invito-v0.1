'use client';

import Link from 'next/link';
import { useRouter, useSearchParams, usePathname } from 'next/navigation';
import type { CampaignDetailView } from '@yo-te-invito/shared';
import { Button, QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { BLOCKED_REASON_LABELS, CAMPAIGN_STATUS_HELP, campaignActions, campaignDateLabel, formatInZone } from '@/lib/marketing/campaignsView';
import { useCampaign, useCampaignMutations, useMarketingSenders } from '@/lib/query/marketing-campaigns';
import { EmailPreviewPane } from '../editor/EmailPreviewPane';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { CampaignStatusBadge, ObjectiveBadge, SendingNotice, SkeletonRows, SupervisionNotice } from './CampaignBits';
import { CancelPanel } from './CancelPanel';
import { ConfirmationPanel } from './ConfirmationPanel';
import { ResultsPanel } from './ResultsPanel';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-text-muted">{label}</dt>
      <dd className="mt-0.5 text-sm text-text">{children}</dd>
    </div>
  );
}

/** Frozen or live content summary (block counts only; the full render is the server preview). */
function contentSummary(c: CampaignDetailView): string {
  const blocks = (c.frozen?.content.blocks ?? c.blocks) as Array<{ type: string }>;
  if (blocks.length === 0) return 'Sin contenido todavía';
  const pubs = blocks.filter((b) => b.type === 'publication').length;
  return `${blocks.length} bloque${blocks.length === 1 ? '' : 's'}${pubs ? ` · ${pubs} publicación${pubs === 1 ? '' : 'es'}` : ''}`;
}

/** Statuses that have recipients (and so results). A draft or a pending schedule has none: nothing is shown for them. */
const HAS_RESULTS = new Set(['PREPARING', 'SENDING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED']);

/**
 * Detail of one campaign (M5.1). The server decides what exists and what is allowed; the buttons only reflect it (A5).
 * «Duplicar» creates the caller's own draft; «Volver a borrador» invalidates the confirmation; confirmation, cancellation and results
 * live here. Nothing is shown as sent unless the engine reports it.
 */
export function CampaignDetailClient({ id }: { id: string }) {
  const identity = useMarketingIdentity();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const campaign = useCampaign(identity.id, id);
  const senders = useMarketingSenders(identity.id);
  const m = useCampaignMutations(identity.id);

  if (campaign.isError) return <QueryError message={getErrorMessage(campaign.error)} onRetry={() => campaign.refetch()} />;
  if (campaign.isLoading || !campaign.data) return <SkeletonRows rows={2} label="Cargando campaña" />;
  const c = campaign.data;
  const actions = campaignActions(identity.role, c);
  const sender = (senders.data ?? []).find((s) => s.id === c.senderId);
  const error = m.duplicate.error ?? m.reopen.error ?? m.archive.error;
  const hasResults = HAS_RESULTS.has(c.status);
  const tab = hasResults && search?.get('tab') === 'resultados' ? 'resultados' : 'resumen';
  const goTab = (t: 'resumen' | 'resultados') => router.replace(t === 'resumen' ? pathname : `${pathname}?tab=${t}`);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link href="/marketing/campanas" className="text-sm text-text-muted underline">← Campañas</Link>
          <SectionTitle>{c.name}</SectionTitle>
          <p className="mt-1 text-sm text-text-muted">{CAMPAIGN_STATUS_HELP[c.status]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ObjectiveBadge objective={c.objective} />
          <CampaignStatusBadge status={c.status} />
        </div>
      </header>
      <SupervisionNotice />
      <SendingNotice />
      {c.blockedReason ? (
        <p className="rounded-lg border border-orange-500/40 bg-orange-500/10 p-3 text-sm text-orange-200" role="status">
          {BLOCKED_REASON_LABELS[c.blockedReason] ?? `Motivo: ${c.blockedReason}`}
        </p>
      ) : null}

      {hasResults ? (
        <div role="tablist" aria-label="Secciones de la campaña" className="flex gap-1 border-b border-border">
          {(['resumen', 'resultados'] as const).map((t) => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => goTab(t)} className={`px-3 py-2 text-sm ${tab === t ? 'border-b-2 border-primary text-text' : 'text-text-muted hover:text-text'}`}>
              {t === 'resumen' ? 'Resumen' : 'Resultados'}
            </button>
          ))}
        </div>
      ) : null}

      {tab === 'resultados' ? (
        <ResultsPanel campaign={c} />
      ) : (
        <>
          <dl className="grid gap-4 rounded-xl border border-border bg-bg-muted/30 p-4 sm:grid-cols-2">
            <Field label="Asunto">{c.subject || 'Sin asunto todavía'}</Field>
            <Field label="Remitente">{sender ? `${sender.fromName} <${sender.fromAddress}>` : c.senderId ? 'Remitente no disponible' : 'Sin remitente todavía'}</Field>
            <Field label="Contenido">{contentSummary(c)}</Field>
            <Field label="Audiencia">{c.audience ? (c.audience.kind === 'SEGMENT' ? 'Segmento guardado' : 'Filtros de la campaña') : 'Sin audiencia todavía'}</Field>
            <Field label="Fecha de envío">{campaignDateLabel(c)}</Field>
            <Field label="Zona horaria">{c.timezone}</Field>
            <Field label="Responsable">{c.mine ? 'Vos' : c.createdByName ?? '—'}</Field>
            <Field label="Confirmación">{c.confirmedAt ? `${c.confirmedByName ?? 'Marketing'} · ${formatInZone(c.confirmedAt, c.timezone)}` : 'Sin confirmar'}</Field>
            {c.counts.matching !== null ? <Field label="Audiencia al iniciar">{`${c.counts.matching.toLocaleString('es-AR')} coinciden · ${(c.counts.eligible ?? 0).toLocaleString('es-AR')} elegibles · ${(c.counts.excluded ?? 0).toLocaleString('es-AR')} excluidos`}</Field> : null}
          </dl>

          <div className="flex flex-wrap gap-2">
            {actions.canEdit ? (
              <Link href={`/marketing/campanas/${encodeURIComponent(c.id)}/editar`} className="rounded bg-primary px-3 py-1.5 text-sm font-medium text-white hover:opacity-90">
                {c.status === 'DRAFT' ? 'Editar contenido y audiencia' : 'Editar (invalida la confirmación)'}
              </Link>
            ) : null}
            {actions.canDuplicate ? (
              <Button size="sm" variant="outline" disabled={m.duplicate.isPending} onClick={() => m.duplicate.mutate(c.id, { onSuccess: (copy) => router.push(`/marketing/campanas/${encodeURIComponent(copy.id)}`) })}>
                Duplicar
              </Button>
            ) : null}
            {actions.canReopen ? <Button size="sm" variant="outline" disabled={m.reopen.isPending} onClick={() => m.reopen.mutate(c.id)}>Volver a borrador</Button> : null}
            {actions.canArchive ? <Button size="sm" variant="outline" disabled={m.archive.isPending} onClick={() => m.archive.mutate(c.id, { onSuccess: () => router.push('/marketing/campanas') })}>Archivar</Button> : null}
          </div>
          {error ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(error)}</p> : null}

          {actions.canConfirm ? <ConfirmationPanel campaign={c} /> : null}
          <CancelPanel campaign={c} />
          <EmailPreviewPane buildBody={(viewport) => ({ campaignId: c.id, viewport })} />
        </>
      )}
    </div>
  );
}
