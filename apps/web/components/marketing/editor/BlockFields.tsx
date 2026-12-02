'use client';

import type { CampaignBlock } from '@yo-te-invito/shared';
import { Input } from '@/components';
import { PUBLICATION_TYPE_LABELS } from '@/lib/marketing/blockEditor';
import { usePublicationSnapshot } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';

const AREA = 'w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text focus:outline-none focus:ring-2 focus:ring-primary/50';

/** Card of an existing publication, resolved by the server (the same data that is frozen at confirmation). */
export function PublicationCard({ contentType, contentId }: { contentType: Extract<CampaignBlock, { type: 'publication' }>['contentType']; contentId: string }) {
  const identity = useMarketingIdentity();
  const snap = usePublicationSnapshot(identity.id, contentType, contentId);
  if (snap.isLoading) return <p className="text-sm text-text-muted" aria-busy="true">Cargando publicación…</p>;
  if (snap.isError || !snap.data) {
    return (
      <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200" role="status">
        Esta publicación no está disponible ahora ({PUBLICATION_TYPE_LABELS[contentType]}). No se podrá confirmar la campaña hasta quitarla o que vuelva a estar pública.
      </p>
    );
  }
  const s = snap.data;
  return (
    <div className="flex gap-3 rounded-lg border border-border bg-bg-muted/40 p-3">
      {s.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- remote authorised image, decorative thumbnail
        <img src={s.imageUrl} alt="" className="h-16 w-16 shrink-0 rounded object-cover" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded bg-bg text-xs text-text-muted" aria-hidden>Sin imagen</div>
      )}
      <div className="min-w-0 text-sm">
        <p className="text-xs uppercase tracking-wide text-text-muted">{s.typeLabel}</p>
        <p className="font-medium text-text">{s.title}</p>
        {s.description ? <p className="text-text-muted">{s.description}</p> : null}
        {s.commercialInfo ? <p className="text-text-muted">{s.commercialInfo}</p> : null}
        <p className="truncate text-xs text-text-muted">{s.url}</p>
      </div>
    </div>
  );
}

/** Fields of ONE block. Only the properties the contract allows; no free HTML, no scripts, only the {{firstName}} variable. */
export function BlockFields({ block, onChange, issues, idPrefix }: { block: CampaignBlock; onChange: (b: CampaignBlock) => void; issues: string[]; idPrefix: string }) {
  const err = issues.length > 0 ? issues.join(' ') : undefined;
  switch (block.type) {
    case 'heading':
      return <Input id={`${idPrefix}-text`} label="Texto del título" value={block.text} maxLength={120} error={err} onChange={(e) => onChange({ ...block, text: e.target.value })} />;
    case 'paragraph':
      return (
        <div>
          <label htmlFor={`${idPrefix}-text`} className="mb-1.5 block text-sm font-medium text-text">Texto del párrafo</label>
          <textarea id={`${idPrefix}-text`} className={AREA} rows={5} maxLength={2000} value={block.text} onChange={(e) => onChange({ ...block, text: e.target.value })} aria-invalid={Boolean(err)} aria-describedby={err ? `${idPrefix}-err` : undefined} />
          <p className="mt-1 text-xs text-text-muted">Texto simple (sin HTML). Variable disponible: {'{{firstName}}'} (el nombre de pila de la persona).</p>
          {err ? <p id={`${idPrefix}-err`} className="mt-1 text-sm text-red-300" role="alert">{err}</p> : null}
        </div>
      );
    case 'image':
      return (
        <div className="space-y-3">
          <Input id={`${idPrefix}-url`} label="Dirección de la imagen (https)" value={block.url} inputMode="url" error={issues.find((m) => m.includes('enlace'))} onChange={(e) => onChange({ ...block, url: e.target.value })} />
          <Input id={`${idPrefix}-alt`} label="Texto alternativo" value={block.alt} maxLength={120} error={issues.find((m) => m.includes('alternativo'))} onChange={(e) => onChange({ ...block, alt: e.target.value })} />
          <p className="text-xs text-text-muted">Solo imágenes ya publicadas en sitios autorizados. Marketing no sube archivos.</p>
        </div>
      );
    case 'button':
      return (
        <div className="space-y-3">
          <Input id={`${idPrefix}-label`} label="Texto del botón" value={block.label} maxLength={40} error={issues.find((m) => m.includes('botón'))} onChange={(e) => onChange({ ...block, label: e.target.value })} />
          <Input id={`${idPrefix}-url`} label="Enlace (https)" value={block.url} inputMode="url" error={issues.find((m) => m.includes('enlace'))} onChange={(e) => onChange({ ...block, url: e.target.value })} />
        </div>
      );
    case 'divider':
      return <p className="text-sm text-text-muted">Línea divisoria. No tiene propiedades.</p>;
    case 'publication':
      return (
        <div className="space-y-2">
          <PublicationCard contentType={block.contentType} contentId={block.contentId} />
          <p className="text-xs text-text-muted">La tarjeta se arma con los datos públicos actuales y se congela al confirmar. La publicación original no se modifica.</p>
        </div>
      );
  }
}
