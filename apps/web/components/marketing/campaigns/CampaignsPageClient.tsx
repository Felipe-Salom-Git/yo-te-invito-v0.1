'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { MARKETING_CAMPAIGN_STATUSES, type CampaignSummaryView, type MarketingCampaignStatus } from '@yo-te-invito/shared';
import { Button, EmptyState, Input, QueryError, SectionTitle, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import {
  CAMPAIGN_STATUS_LABELS,
  DEFAULT_LIST_STATE,
  LIST_SORTS,
  LIST_SORT_LABELS,
  OBJECTIVE_FILTER_OPTIONS,
  campaignActions,
  campaignDateLabel,
  hasActiveListFilters,
  listQueryOf,
  listStateToParams,
  parseListParams,
  type CampaignListState,
  parseObjectiveFilter,
  type ListSort,
} from '@/lib/marketing/campaignsView';
import { useCampaignCapabilities, useCampaignList, useCampaignMutations } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { CampaignStatusBadge, ObjectiveBadge, SendingNotice, SkeletonRows, SupervisionNotice } from './CampaignBits';

/** Statuses a «Resultados» listing offers: campaigns that ran (or are running). */
const RESULT_STATUSES: MarketingCampaignStatus[] = ['COMPLETED', 'PARTIAL', 'FAILED', 'SENDING', 'PREPARING', 'CANCELLED'];

function CampaignRow({ c, mode, canWrite, onDuplicate, busy }: { c: CampaignSummaryView; mode: 'campaigns' | 'results'; canWrite: boolean; onDuplicate: (id: string) => void; busy: boolean }) {
  const identity = useMarketingIdentity();
  const actions = campaignActions(identity.role, c);
  const href = mode === 'results' ? `/marketing/campanas/${encodeURIComponent(c.id)}?tab=resultados` : `/marketing/campanas/${encodeURIComponent(c.id)}`;
  return (
    <li className="space-y-2 rounded-xl border border-border bg-bg-muted/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={href} className="font-medium text-text underline-offset-2 hover:underline">{c.name}</Link>
          <p className="truncate text-sm text-text-muted">{c.subject || 'Sin asunto todavía'}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <ObjectiveBadge objective={c.objective} />
          <CampaignStatusBadge status={c.status} />
        </div>
      </div>
      <p className="text-xs text-text-muted">
        {campaignDateLabel(c)} · {c.mine ? 'Tuya' : `De ${c.createdByName ?? 'otra cuenta'}`}
        {c.blockedReason ? ` · Motivo: ${c.blockedReason}` : ''}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href={href} className="rounded border border-border px-3 py-1.5 text-sm hover:bg-bg-muted">
          {mode === 'results' ? 'Ver resultados' : actions.canEdit ? 'Abrir' : 'Ver'}
        </Link>
        {canWrite && actions.canDuplicate ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onDuplicate(c.id)}>Duplicar</Button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Campaign list of the Marketing portal (M5.1-S2). The state lives in the URL (shareable, back-button friendly); the text field
 * waits for «Aplicar» (the endpoint is rate limited). «mode=results» lists the campaigns that ran and opens their results tab.
 * Listado de campañas: el estado vive en la URL; el servidor decide qué se ve y qué se puede hacer.
 */
export function CampaignsPageClient({ mode = 'campaigns' }: { mode?: 'campaigns' | 'results' }) {
  const identity = useMarketingIdentity();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const caps = useCampaignCapabilities(identity.id);
  const parsed = parseListParams(new URLSearchParams(search?.toString() ?? ''));
  // «Resultados» always has a status (the first one that has results) so the list is never mixed with drafts.
  const state: CampaignListState = mode === 'results' && !parsed.status ? { ...parsed, status: 'COMPLETED' } : parsed;
  const zone = caps.data?.defaultTimezone ?? 'America/Argentina/Buenos_Aires';
  const list = useCampaignList(identity.id, listQueryOf(state, zone));
  const mutations = useCampaignMutations(identity.id);
  const [text, setText] = useState(state.q);
  const [from, setFrom] = useState(state.scheduledFrom);
  const [to, setTo] = useState(state.scheduledTo);
  const canWrite = identity.role === 'MARKETING';

  const go = (patch: Partial<CampaignListState>) => {
    const next = { ...state, ...patch, page: patch.page ?? 1 };
    const params = listStateToParams(next);
    router.replace(params.toString() ? `${pathname}?${params.toString()}` : pathname);
  };
  const duplicate = (id: string) =>
    mutations.duplicate.mutate(id, { onSuccess: (copy) => router.push(`/marketing/campanas/${encodeURIComponent(copy.id)}`) });

  const statusOptions = mode === 'results' ? RESULT_STATUSES : [...MARKETING_CAMPAIGN_STATUSES];
  const data = list.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const filtered = hasActiveListFilters(state);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>{mode === 'results' ? 'Resultados' : 'Campañas Email'}</SectionTitle>
          <p className="mt-1 max-w-3xl text-sm text-text-muted">
            {mode === 'results'
              ? 'Campañas que ya se ejecutaron o están en curso. «Aceptado» significa que el servidor de correo recibió el mensaje: no es lo mismo que entregado.'
              : 'Campañas de todo el equipo. Cada persona gestiona las suyas; las demás se consultan y se pueden duplicar.'}
          </p>
        </div>
        {mode === 'campaigns' && canWrite ? <Link href="/marketing/campanas/nueva" className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90">Nueva campaña</Link> : null}
      </header>
      <SupervisionNotice />
      <SendingNotice />

      <form
        className="grid gap-3 rounded-xl border border-border bg-bg-muted/30 p-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          go({ q: text, scheduledFrom: from, scheduledTo: to });
        }}
      >
        <Input label="Buscar por nombre o asunto" value={text} onChange={(e) => setText(e.target.value)} maxLength={80} />
        <Select
          label="Estado"
          value={state.status ?? ''}
          onChange={(e) => go({ status: (e.target.value || null) as MarketingCampaignStatus | null })}
          options={[...(mode === 'results' ? [] : [{ value: '', label: 'Todos' }]), ...statusOptions.map((s) => ({ value: s, label: CAMPAIGN_STATUS_LABELS[s] }))]}
        />
        <Select
          label="Responsable"
          value={state.owner}
          onChange={(e) => go({ owner: e.target.value === 'mine' ? 'mine' : 'all' })}
          options={[{ value: 'all', label: 'Todo el equipo' }, ...(canWrite ? [{ value: 'mine', label: 'Solo mis campañas' }] : [])]}
        />
        <Select label="Objetivo" value={state.objective ?? ''} onChange={(e) => go({ objective: parseObjectiveFilter(e.target.value) })} options={OBJECTIVE_FILTER_OPTIONS} />
        <Select
          label="Ordenar por"
          value={`${state.sort}:${state.direction}`}
          onChange={(e) => {
            const [sort, direction] = e.target.value.split(':');
            go({ sort: sort as ListSort, direction: direction === 'asc' ? 'asc' : 'desc' });
          }}
          options={LIST_SORTS.flatMap((s) => [
            { value: `${s}:desc`, label: `${LIST_SORT_LABELS[s]} (más reciente primero)` },
            { value: `${s}:asc`, label: `${LIST_SORT_LABELS[s]} (más antiguo primero)` },
          ])}
        />
        <Input label="Envío desde" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input label="Envío hasta" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <div className="flex items-end gap-2 sm:col-span-2">
          <Button type="submit" size="sm">Aplicar</Button>
          {filtered ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setText('');
                setFrom('');
                setTo('');
                go({ ...DEFAULT_LIST_STATE, status: mode === 'results' ? 'COMPLETED' : null });
              }}
            >
              Limpiar filtros
            </Button>
          ) : null}
        </div>
      </form>

      {mutations.duplicate.isError ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(mutations.duplicate.error)}</p> : null}
      {list.isError ? (
        <QueryError message={getErrorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <SkeletonRows label="Cargando campañas" />
      ) : data && data.items.length === 0 ? (
        <EmptyState
          title={filtered ? 'Ninguna campaña coincide con los filtros' : mode === 'results' ? 'Todavía no hay campañas con resultados' : 'Todavía no hay campañas'}
          description={filtered ? 'Probá quitando algún filtro.' : canWrite && mode === 'campaigns' ? 'Creá la primera para empezar.' : undefined}
          actionLabel={!filtered && canWrite && mode === 'campaigns' ? 'Nueva campaña' : undefined}
          actionHref={!filtered && canWrite && mode === 'campaigns' ? '/marketing/campanas/nueva' : undefined}
        />
      ) : (
        <ul className="space-y-3" aria-label="Campañas">
          {data?.items.map((c) => <CampaignRow key={c.id} c={c} mode={mode} canWrite={canWrite} onDuplicate={duplicate} busy={mutations.duplicate.isPending} />)}
        </ul>
      )}

      {data && totalPages > 1 ? (
        <nav className="flex items-center gap-3 text-sm text-text-muted" aria-label="Paginación">
          <Button size="sm" variant="outline" disabled={state.page <= 1 || list.isFetching} onClick={() => go({ page: state.page - 1 })}>Anterior</Button>
          <span>Página {data.page} de {totalPages} · {data.total.toLocaleString('es-AR')} campañas</span>
          <Button size="sm" variant="outline" disabled={state.page >= totalPages || list.isFetching} onClick={() => go({ page: state.page + 1 })}>Siguiente</Button>
        </nav>
      ) : null}
    </div>
  );
}
