'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { SegmentView } from '@yo-te-invito/shared';
import { Button, EmptyState, Input, QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { contactsHrefForFilters, describeFilters, recipientsHrefForSegment, segmentMeta } from '@/lib/marketing/segmentsView';
import { useMarketingSegments, useSegmentMutations, useSegmentPreview } from '@/lib/query/marketing';
import { useMarketingIdentity } from '../MarketingIdentityContext';

function Preview({ segment, userId }: { segment: SegmentView; userId: string }) {
  const [requested, setRequested] = useState(false);
  const preview = useSegmentPreview(userId, segment.id, requested);
  if (!requested) {
    return (
      <Button size="sm" variant="outline" onClick={() => setRequested(true)} disabled={!segment.filters}>
        Calcular cantidades
      </Button>
    );
  }
  if (preview.isLoading) return <span className="text-xs text-text-muted" aria-busy="true">Calculando…</span>;
  if (preview.isError) return <QueryError message={getErrorMessage(preview.error)} onRetry={() => preview.refetch()} />;
  const p = preview.data;
  if (!p) return null;
  if (!p.calculation.complete) {
    return (
      <p className="text-xs text-amber-300" role="status">
        No se pudo completar el cálculo (más de {p.calculation.limit.toLocaleString('es-AR')} contactos a evaluar). Agregá filtros al segmento.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" role="status">
      <span className="rounded-full border border-border px-2 py-0.5">Coinciden: <strong>{p.matching?.toLocaleString('es-AR')}</strong></span>
      <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
        Elegibles para Email: <strong>{p.eligibleEmail?.toLocaleString('es-AR')}</strong>
      </span>
      <Button size="sm" variant="ghost" onClick={() => preview.refetch()}>
        Recalcular
      </Button>
    </div>
  );
}

function SegmentCard({ segment, userId }: { segment: SegmentView; userId: string }) {
  const mutations = useSegmentMutations(userId);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [name, setName] = useState(segment.name);
  const [description, setDescription] = useState(segment.description ?? '');
  const error = mutations.update.error ?? mutations.remove.error;

  return (
    <article className="space-y-3 rounded-xl border border-border p-4">
      {editing ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            mutations.update.mutate({ id: segment.id, body: { name, description: description.trim() === '' ? null : description } }, { onSuccess: () => setEditing(false) });
          }}
        >
          <Input label="Nombre" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
          <Input label="Descripción" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={mutations.update.isPending}>Guardar</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>Cancelar</Button>
          </div>
        </form>
      ) : (
        <div>
          <h3 className="font-medium text-text">{segment.name}</h3>
          {segment.description ? <p className="text-sm text-text-muted">{segment.description}</p> : null}
        </div>
      )}
      <p className="text-xs text-text-muted">{segmentMeta(segment)}</p>
      {segment.filters ? (
        <ul className="flex flex-wrap gap-1.5">
          {describeFilters(segment.filters).map((f) => (
            <li key={f} className="rounded-full border border-border bg-bg-muted/40 px-2 py-0.5 text-xs text-text-muted">{f}</li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-amber-300">Los filtros guardados ya no son válidos: este segmento no se puede usar hasta que un responsable lo recree.</p>
      )}
      <Preview segment={segment} userId={userId} />
      <div className="flex flex-wrap gap-2">
        {segment.filters ? (
          <>
            <Link href={contactsHrefForFilters(segment.filters)} className="rounded border border-border px-3 py-1.5 text-sm hover:bg-bg-muted">Ver contactos</Link>
            <Link href={recipientsHrefForSegment(segment.id)} className="rounded border border-border px-3 py-1.5 text-sm hover:bg-bg-muted">Ver destinatarios elegibles</Link>
          </>
        ) : null}
        {segment.canEdit && !editing ? <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Editar</Button> : null}
        {segment.canEdit && !confirming ? <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>Eliminar</Button> : null}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm" role="alertdialog" aria-label="Confirmar eliminación">
          <span className="text-red-200">¿Eliminar «{segment.name}» para todo el equipo? Los contactos no se tocan.</span>
          <Button size="sm" onClick={() => mutations.remove.mutate(segment.id)} disabled={mutations.remove.isPending}>Sí, eliminar</Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>Cancelar</Button>
        </div>
      ) : null}
      {error ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(error)}</p> : null}
    </article>
  );
}

/**
 * Shared dynamic segments. Every member of Marketing sees and uses all of them; only ADMIN or the creator edits/deletes (the
 * server enforces it again). Quantities are computed on demand: a segment stores filters, never a list of people.
 */
export function SegmentsPageClient() {
  const identity = useMarketingIdentity();
  const segments = useMarketingSegments(identity.id);
  const items = segments.data?.items ?? [];

  return (
    <div className="space-y-5">
      <header>
        <SectionTitle>Segmentación</SectionTitle>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">
          Segmentos compartidos con todo el equipo de Marketing. Son <strong>dinámicos</strong>: guardan filtros y las cantidades se calculan con los
          datos de hoy. Para crear uno, aplicá filtros en la{' '}
          <Link href="/marketing/contactos" className="underline">Base de contactos</Link> y elegí «Guardar como segmento».
        </p>
      </header>
      {segments.isError ? (
        <QueryError message={getErrorMessage(segments.error)} onRetry={() => segments.refetch()} />
      ) : segments.isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando segmentos">
          {[0, 1].map((i) => <div key={i} className="h-32 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" />)}
        </div>
      ) : items.length === 0 ? (
        <EmptyState title="Todavía no hay segmentos" description="Aplicá filtros en la base de contactos y guardalos como segmento para reutilizarlos." actionLabel="Ir a la base de contactos" actionHref="/marketing/contactos" />
      ) : (
        <div className="space-y-3">{items.map((s) => <SegmentCard key={s.id} segment={s} userId={identity.id} />)}</div>
      )}
    </div>
  );
}
