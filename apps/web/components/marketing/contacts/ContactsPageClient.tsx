'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { MARKETING_CANDIDATE_LIMIT, type ContactFilters, type ContactListItem } from '@yo-te-invito/shared';
import { Button, EmptyState, QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import {
  contactsStateToParams,
  contactsStateToQuery,
  formatDate,
  hasActiveFilters,
  parseContactsSearchParams,
  sourceLabel,
} from '@/lib/marketing/contactsView';
import { recipientsHrefForFilters } from '@/lib/marketing/segmentsView';
import { useMarketingContacts } from '@/lib/query/marketing';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { ChannelBadges, ConfirmationBadge, PopulationBadge, VerificationBadge } from './ContactStatusBadges';
import { SaveSegmentForm } from '../segments/SaveSegmentForm';
import { ContactsFilterBar } from './ContactsFilterBar';

const SORT_OPTIONS = [
  { value: 'createdAt', label: 'Fecha de incorporación' },
  { value: 'fullName', label: 'Nombre' },
  { value: 'birthDate', label: 'Edad' },
] as const;

function ContactCard({ item }: { item: ContactListItem }) {
  return (
    <article className="space-y-2 rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link href={`/marketing/contactos/${encodeURIComponent(item.id)}`} className="font-medium text-text underline-offset-2 hover:underline">
            {item.fullName ?? 'Sin nombre'}
          </Link>
          <p className="truncate font-mono text-sm text-text-muted">{item.emailMasked ?? 'Sin email'}</p>
          <p className="font-mono text-sm text-text-muted">{item.phoneMasked ?? 'Sin teléfono'}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <PopulationBadge population={item.population} hasAccount={item.hasAccount} />
          <ConfirmationBadge confirmation={item.confirmation} population={item.population} />
          <VerificationBadge verified={item.emailVerified} />
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-text-muted">Ciudad</dt><dd>{item.city ?? '—'}</dd></div>
        <div><dt className="text-xs text-text-muted">Edad</dt><dd>{item.age ?? 'Desconocida'}</dd></div>
        <div><dt className="text-xs text-text-muted">Incorporado</dt><dd>{formatDate(item.createdAt)}</dd></div>
        <div><dt className="text-xs text-text-muted">Origen</dt><dd>{sourceLabel(item.origin)}</dd></div>
      </dl>
      <ChannelBadges view={item.email} />
      <ChannelBadges view={item.whatsapp} />
    </article>
  );
}

/**
 * Contacts base (read-only). The state lives in the URL (filters, sort, page): shareable and back-button friendly. Personal data
 * arrives already masked from the server; this component never composes eligibility, consent or age.
 */
export function ContactsPageClient() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const identity = useMarketingIdentity();
  const state = useMemo(() => parseContactsSearchParams(new URLSearchParams(search.toString())), [search]);
  const query = useMemo(() => contactsStateToQuery(state), [state]);
  const list = useMarketingContacts(identity.id, query);
  const data = list.data;

  const go = (next: { filters?: ContactFilters; paging?: Partial<typeof state.paging> }) => {
    const params = contactsStateToParams({ filters: next.filters ?? state.filters, paging: { ...state.paging, ...next.paging } });
    router.replace(params.toString() ? `${pathname}?${params.toString()}` : pathname);
  };

  const incomplete = data && !data.calculation.complete;
  const items = data?.items ?? [];
  const totalPages = data?.total ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const busy = list.isFetching;

  return (
    <div className="space-y-5">
      <header>
        <SectionTitle>Base de contactos</SectionTitle>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">
          Contactos de Yo Te Invito: cuentas con email verificado vinculadas y contactos externos cargados por el equipo, importados o suscriptos desde la página pública.{' '}
          <strong>No equivale al total de usuarios registrados</strong>, y un contacto cargado o importado <strong>no tiene consentimiento</strong> hasta que su titular lo confirma.
          El listado muestra email y teléfono enmascarados (el dato completo está en la ficha, y cada apertura queda registrada).
        </p>
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          <Link href="/marketing/nuevo-contacto" className="rounded border border-border px-3 py-1.5 hover:bg-bg-muted">Nuevo contacto</Link>
          <Link href="/marketing/importaciones" className="rounded border border-border px-3 py-1.5 hover:bg-bg-muted">Importaciones</Link>
        </div>
      </header>

      <ContactsFilterBar key={search.toString()} value={state.filters} onApply={(filters) => go({ filters, paging: { page: 1 } })} busy={busy} />

      {hasActiveFilters(state.filters) ? (
        <div className="flex flex-wrap items-start gap-3">
          <SaveSegmentForm filters={state.filters} />
          <Link href={recipientsHrefForFilters(state.filters)} className="rounded border border-border px-3 py-1.5 text-sm hover:bg-bg-muted">
            Ver destinatarios elegibles
          </Link>
        </div>
      ) : null}

      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex items-center gap-2 text-text-muted">
          Ordenar por
          <select
            className="rounded border border-border bg-bg px-2 py-1 text-text"
            value={state.paging.sort}
            onChange={(e) => go({ paging: { sort: e.target.value as typeof state.paging.sort, page: 1 } })}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="outline" onClick={() => go({ paging: { direction: state.paging.direction === 'asc' ? 'desc' : 'asc', page: 1 } })}>
          {state.paging.direction === 'asc' ? 'Ascendente ↑' : 'Descendente ↓'}
        </Button>
        {data?.total != null ? (
          <span className="text-text-muted" aria-live="polite">
            {data.total.toLocaleString('es-AR')} contacto(s) coinciden
          </span>
        ) : null}
        {busy && data ? <span className="text-xs text-text-muted">Actualizando…</span> : null}
      </div>

      {list.isError ? (
        <QueryError message={getErrorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando contactos">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" />
          ))}
        </div>
      ) : incomplete ? (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200" role="status">
          <p className="font-medium">No se pudo completar el cálculo con estos filtros.</p>
          <p className="mt-1">
            El conjunto a evaluar supera los {MARKETING_CANDIDATE_LIMIT.toLocaleString('es-AR')} contactos, así que no se muestran resultados
            parciales ni un total. Agregá filtros (por ejemplo ciudad, cuenta, rango de edad o de fechas) para acotarlo.
          </p>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title={hasActiveFilters(state.filters) ? 'Sin resultados' : 'Todavía no hay contactos'}
          description={
            hasActiveFilters(state.filters)
              ? 'Ningún contacto coincide con los filtros aplicados.'
              : 'Los contactos aparecen cuando una cuenta con email verificado se vincula a la base.'
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <ContactCard key={item.id} item={item} />
          ))}
        </div>
      )}

      {data && data.calculation.complete && totalPages > 1 ? (
        <nav className="flex items-center gap-3 text-sm text-text-muted" aria-label="Paginación">
          <Button size="sm" variant="outline" disabled={state.paging.page <= 1 || busy} onClick={() => go({ paging: { page: state.paging.page - 1 } })}>
            Anterior
          </Button>
          <span>
            Página {data.page} de {totalPages}
          </span>
          <Button size="sm" variant="outline" disabled={!data.hasMore || busy} onClick={() => go({ paging: { page: state.paging.page + 1 } })}>
            Siguiente
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
