'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { MARKETING_CANDIDATE_LIMIT, RECIPIENTS_ROWS_PER_HOUR } from '@yo-te-invito/shared';
import { Button, EmptyState, QueryError, SectionTitle } from '@/components';
import { ApiClientError } from '@/lib/api/client';
import { getErrorMessage } from '@/lib/errors';
import { contactsStateToQuery, formatDate, hasActiveFilters, parseContactsSearchParams, sourceLabel } from '@/lib/marketing/contactsView';
import { describeFilters } from '@/lib/marketing/segmentsView';
import { useMarketingRecipients, useMarketingSegments } from '@/lib/query/marketing';
import { ChannelBadges } from '../contacts/ContactStatusBadges';
import { useMarketingIdentity } from '../MarketingIdentityContext';

/**
 * Eligible recipients (Email) of a saved segment or of ad-hoc filters. A paginated VIEW — there is intentionally no download,
 * export, copy-all or "send": every page read is audited and counted against a per-user hourly quota, so rows are loaded only
 * when the user asks for them. Preparing a campaign audience belongs to M5. / Vista de consulta: sin descargas ni exportaciones.
 */
export function RecipientsPageClient() {
  const search = useSearchParams();
  const identity = useMarketingIdentity();
  const state = useMemo(() => parseContactsSearchParams(new URLSearchParams(search.toString())), [search]);
  const segmentId = state.paging.segmentId;
  const segments = useMarketingSegments(identity.id);
  const segment = segments.data?.items.find((s) => s.id === segmentId);
  const [page, setPage] = useState(1);
  const [requested, setRequested] = useState(false);

  const query = useMemo(() => ({ ...contactsStateToQuery({ filters: state.filters, paging: { ...state.paging, page, limit: 25 } }) }), [state, page]);
  const hasSource = Boolean(segmentId) || hasActiveFilters(state.filters);
  const rec = useMarketingRecipients(identity.id, query, requested && hasSource);
  const d = rec.data;
  const quotaHit = rec.error instanceof ApiClientError && rec.error.status === 429;

  const load = (p: number) => {
    setPage(p);
    setRequested(true);
  };

  return (
    <div className="space-y-5">
      <header>
        <SectionTitle>Listados · destinatarios elegibles</SectionTitle>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">
          Contactos <strong>coincidentes</strong> con un segmento o con filtros, y entre ellos los <strong>elegibles</strong> para recibir un email hoy
          (consentimiento vigente, identidad verificada, mayor de 18, cuenta activa). Es una vista de consulta: no se puede descargar ni exportar, los
          datos están enmascarados, cada consulta queda registrada y hay un límite de {RECIPIENTS_ROWS_PER_HOUR.toLocaleString('es-AR')} filas por hora por persona.
        </p>
      </header>

      <section className="rounded-xl border border-border p-4 text-sm" aria-label="Origen del listado">
        {segmentId ? (
          segments.isLoading ? (
            <p className="text-text-muted">Cargando segmento…</p>
          ) : segment ? (
            <>
              <p className="font-medium text-text">Segmento: {segment.name}</p>
              <p className="mt-1 text-xs text-text-muted">Modificado el {formatDate(segment.updatedAt)}</p>
              {segment.filters ? <p className="mt-1 text-xs text-text-muted">{describeFilters(segment.filters).join(' · ')}</p> : <p className="mt-1 text-amber-300">Sus filtros ya no son válidos.</p>}
            </>
          ) : (
            <p className="text-amber-300">El segmento no existe o ya no está disponible.</p>
          )
        ) : hasActiveFilters(state.filters) ? (
          <>
            <p className="font-medium text-text">Filtros aplicados</p>
            <p className="mt-1 text-xs text-text-muted">{describeFilters(state.filters).join(' · ')}</p>
          </>
        ) : (
          <p className="text-text-muted">
            Elegí un segmento en <Link href="/marketing/segmentos" className="underline">Segmentación</Link> o aplicá filtros en la{' '}
            <Link href="/marketing/contactos" className="underline">Base de contactos</Link>: un listado sin filtros no se genera.
          </p>
        )}
        {hasSource ? (
          <div className="mt-3">
            <Button size="sm" onClick={() => load(1)} disabled={rec.isFetching}>
              {requested ? 'Volver a consultar' : 'Mostrar destinatarios'}
            </Button>
            <span className="ml-2 text-xs text-text-muted">Cada consulta se registra y suma a tu límite horario.</span>
          </div>
        ) : null}
      </section>

      {rec.isError ? (
        quotaHit ? (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200" role="alert">
            Alcanzaste el límite de consultas de destinatarios. Probá de nuevo más tarde o acotá los filtros.
          </div>
        ) : (
          <QueryError message={getErrorMessage(rec.error)} onRetry={() => rec.refetch()} />
        )
      ) : rec.isFetching ? (
        <div className="h-24 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" aria-busy="true" aria-label="Cargando destinatarios" />
      ) : d && !d.calculation.complete ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200" role="status">
          No se pudo completar el cálculo: el conjunto a evaluar supera los {MARKETING_CANDIDATE_LIMIT.toLocaleString('es-AR')} contactos. No se muestran
          resultados parciales; agregá filtros para acotarlo.
        </div>
      ) : d ? (
        <section className="space-y-3" aria-label="Resultado">
          <div className="flex flex-wrap gap-2 text-sm" role="status">
            <span className="rounded-full border border-border px-3 py-1">Coinciden con el segmento/filtros: <strong>{d.matchingTotal?.toLocaleString('es-AR') ?? 'no calculable'}</strong></span>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-emerald-300">Elegibles para Email: <strong>{d.total?.toLocaleString('es-AR')}</strong></span>
          </div>
          {d.items.length === 0 ? (
            <EmptyState title="Sin destinatarios elegibles" description="Ningún contacto que coincide tiene hoy consentimiento vigente para Email." />
          ) : (
            <ul className="space-y-2">
              {d.items.map((c) => (
                <li key={c.id} className="space-y-1 rounded-xl border border-border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/marketing/contactos/${encodeURIComponent(c.id)}`} className="font-medium text-text hover:underline">{c.fullName ?? 'Sin nombre'}</Link>
                    <span className="font-mono text-sm text-text-muted">{c.emailMasked ?? '—'}</span>
                  </div>
                  <p className="text-xs text-text-muted">{c.city ?? 'Sin ciudad'} · {c.age ?? 'edad desconocida'} · Origen: {sourceLabel(c.origin)}</p>
                  <ChannelBadges view={c.email} compact />
                </li>
              ))}
            </ul>
          )}
          <nav className="flex items-center gap-3 text-sm text-text-muted" aria-label="Paginación">
            <Button size="sm" variant="outline" disabled={d.page <= 1 || rec.isFetching} onClick={() => load(d.page - 1)}>Anterior</Button>
            <span>Página {d.page}</span>
            <Button size="sm" variant="outline" disabled={!d.hasMore || rec.isFetching} onClick={() => load(d.page + 1)}>Siguiente</Button>
          </nav>
        </section>
      ) : null}
    </div>
  );
}
