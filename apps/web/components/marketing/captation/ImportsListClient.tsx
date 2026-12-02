'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CONTACT_IMPORT_STATUSES, EVIDENCE_REVIEW_STATUSES } from '@yo-te-invito/shared';
import { Button, QueryError, SectionTitle, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/marketing/contactsView';
import { IMPORT_STATUS_LABELS, REVIEW_LABELS, SOURCE_LABELS, importProblemCount } from '@/lib/marketing/captation';
import { useImportsList } from '@/lib/query/marketing-captation';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { ImportStatusBadge, ReviewBadge } from './ImportBits';

/** History of imports (M5.2-S4): summaries for the whole team (counts and provenance only; never row-level data of other people). */
export function ImportsListClient() {
  const identity = useMarketingIdentity();
  const [status, setStatus] = useState('');
  const [review, setReview] = useState('');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const list = useImportsList(identity.id, { page, limit: 20, owner: mine ? 'mine' : 'all', status: status || undefined, review: review || undefined });
  const items = list.data?.items ?? [];
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 20));

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>Importaciones de contactos</SectionTitle>
          <p className="mt-1 max-w-3xl text-sm text-text-muted">
            Historial de archivos importados: quién, cuándo, de qué fuente y cuántas filas. No se guarda el archivo ni datos de las personas.
          </p>
        </div>
        {identity.role === 'MARKETING' ? (
          <Link href="/marketing/importaciones/nueva" className="rounded bg-accent px-4 py-2 text-sm text-bg">Nueva importación</Link>
        ) : null}
      </header>
      <div className="flex flex-wrap items-end gap-3">
        <Select label="Estado" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} options={[{ value: '', label: 'Todos' }, ...CONTACT_IMPORT_STATUSES.map((s) => ({ value: s, label: IMPORT_STATUS_LABELS[s] }))]} />
        <Select label="Evidencia" value={review} onChange={(e) => { setReview(e.target.value); setPage(1); }} options={[{ value: '', label: 'Todas' }, ...EVIDENCE_REVIEW_STATUSES.map((s) => ({ value: s, label: REVIEW_LABELS[s] }))]} />
        <label className="flex items-center gap-2 pb-2 text-sm text-text">
          <input type="checkbox" checked={mine} onChange={(e) => { setMine(e.target.checked); setPage(1); }} />
          Solo las mías
        </label>
      </div>
      {list.isError ? (
        <QueryError message={getErrorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <div className="h-32 animate-pulse rounded-xl bg-bg-muted/40" aria-busy="true" />
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-border p-4 text-sm text-text-muted">No hay importaciones con esos filtros.</p>
      ) : (
        <ul className="space-y-2">
          {items.map((i) => (
            <li key={i.id} className="rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Link href={`/marketing/importaciones/${encodeURIComponent(i.id)}`} className="text-sm font-medium text-text underline">
                  {formatDateTime(i.startedAt)} · {i.format} · {SOURCE_LABELS[i.declaredSource]}
                </Link>
                <span className="flex flex-wrap gap-2">
                  <ImportStatusBadge status={i.status} />
                  <ReviewBadge status={i.evidenceReviewStatus} />
                </span>
              </div>
              <p className="mt-1 text-xs text-text-muted">
                {i.counts.totalRows} filas · {i.counts.created} nuevos · {i.counts.matched} existentes · {importProblemCount(i.counts)} con problemas · por {i.createdByName ?? 'Marketing'}{i.mine ? ' (vos)' : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 ? (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Anterior</Button>
          <span className="text-sm text-text-muted">Página {page} de {pages}</span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Siguiente</Button>
        </div>
      ) : null}
    </div>
  );
}
