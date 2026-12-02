'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { MarketingTemplateView, TemplateVersionView } from '@yo-te-invito/shared';
import { Button, EmptyState, QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { formatInZone } from '@/lib/marketing/campaignsView';
import { useMarketingTemplates, useTemplateMutations, useTemplateVersions } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { SkeletonRows } from '../campaigns/CampaignBits';

const ZONE = 'America/Argentina/Buenos_Aires';

function Versions({ userId, id }: { userId: string; id: string }) {
  const versions = useTemplateVersions(userId, id, true);
  if (versions.isLoading) return <p className="text-xs text-text-muted" aria-busy="true">Cargando versiones…</p>;
  if (versions.isError) return <QueryError message={getErrorMessage(versions.error)} onRetry={() => versions.refetch()} />;
  return (
    <ol className="space-y-1 text-sm" aria-label="Versiones de la plantilla">
      {(versions.data ?? []).map((v: TemplateVersionView) => (
        <li key={v.version} className="flex flex-wrap items-center gap-2 text-text-muted">
          <span className="font-medium text-text">v{v.version}{v.current ? ' (vigente)' : ''}</span>
          <span>«{v.defaultSubject}» · {v.blockCount} bloque{v.blockCount === 1 ? '' : 's'}</span>
          <span className="text-xs">{formatInZone(v.createdAt, ZONE)} · {v.contentHashShort}</span>
        </li>
      ))}
      <li className="text-xs text-text-muted">Las versiones son inmutables: las campañas ya creadas conservan el contenido con el que nacieron.</li>
    </ol>
  );
}

function TemplateCard({ t, userId, canWrite }: { t: MarketingTemplateView; userId: string; canWrite: boolean }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const m = useTemplateMutations(userId);
  const error = m.create.error ?? m.archive.error;
  const copy = () => m.create.mutate({ name: `Copia de ${t.name}`.slice(0, 120), defaultSubject: t.defaultSubject, blocks: t.blocks as never });
  return (
    <li className="space-y-2 rounded-xl border border-border bg-bg-muted/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-medium text-text">{t.name} <span className="text-xs text-text-muted">v{t.version}</span></h3>
          <p className="truncate text-sm text-text-muted">«{t.defaultSubject}» · {t.blocks.length} bloque{t.blocks.length === 1 ? '' : 's'}</p>
        </div>
        <span className="text-xs text-text-muted">{t.mine ? 'Tuya' : `De ${t.createdByName ?? 'otra cuenta'}`} · {formatInZone(t.updatedAt, ZONE)}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {canWrite && t.mine ? <Link href={`/marketing/plantillas/${encodeURIComponent(t.id)}/editar`} className="rounded border border-border px-3 py-1.5 text-sm hover:bg-bg-muted">Editar</Link> : null}
        {canWrite ? <Link href={`/marketing/campanas/nueva?plantilla=${encodeURIComponent(t.id)}`} className="rounded border border-border px-3 py-1.5 text-sm hover:bg-bg-muted">Usar en una campaña</Link> : null}
        <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Ocultar versiones' : 'Ver versiones'}</Button>
        {canWrite ? <Button size="sm" variant="outline" disabled={m.create.isPending} onClick={copy}>Duplicar</Button> : null}
        {canWrite && t.mine && !confirming ? <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>Archivar</Button> : null}
      </div>
      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm" role="alertdialog" aria-label="Confirmar archivado">
          <span className="text-red-200">¿Archivar «{t.name}»? Las campañas ya creadas no cambian.</span>
          <Button size="sm" disabled={m.archive.isPending} onClick={() => m.archive.mutate(t.id, { onSuccess: () => setConfirming(false) })}>Sí, archivar</Button>
          <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>Cancelar</Button>
        </div>
      ) : null}
      {open ? <Versions userId={userId} id={t.id} /> : null}
      {error ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(error)}</p> : null}
    </li>
  );
}

/** Reusable block lists of the team. MARKETING edits its own; everybody reads and uses them; versions are immutable. */
export function TemplatesPageClient() {
  const identity = useMarketingIdentity();
  const templates = useMarketingTemplates(identity.id);
  const canWrite = identity.role === 'MARKETING';
  const items = templates.data ?? [];
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>Plantillas</SectionTitle>
          <p className="mt-1 max-w-3xl text-sm text-text-muted">Estructuras reutilizables del equipo. Cada cambio de contenido crea una versión nueva; las campañas no se modifican retroactivamente.</p>
        </div>
        {canWrite ? <Link href="/marketing/plantillas/nueva" className="rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90">Nueva plantilla</Link> : null}
      </header>
      {templates.isError ? (
        <QueryError message={getErrorMessage(templates.error)} onRetry={() => templates.refetch()} />
      ) : templates.isLoading ? (
        <SkeletonRows label="Cargando plantillas" />
      ) : items.length === 0 ? (
        <EmptyState title="Todavía no hay plantillas" description={canWrite ? 'Creá una o guardá el contenido de una campaña como plantilla desde el editor.' : undefined} />
      ) : (
        <ul className="space-y-3" aria-label="Plantillas">{items.map((t) => <TemplateCard key={t.id} t={t} userId={identity.id} canWrite={canWrite} />)}</ul>
      )}
    </div>
  );
}
