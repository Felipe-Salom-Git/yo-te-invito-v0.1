'use client';

import { useState } from 'react';
import { MARKETING_PUBLICATION_TYPES, type MarketingPublicationType } from '@yo-te-invito/shared';
import { Button, Input, QueryError, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { PUBLICATION_TYPE_LABELS } from '@/lib/marketing/blockEditor';
import { usePublicationSearch } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';

/**
 * Selector of EXISTING public content of the tenant (establishments, discounts, coupons, events, excursions). The search runs when
 * the person asks (no request per keystroke). Nothing private is listed (the server filters) and the original content is never modified.
 */
export function PublicationPicker({ onPick, onClose, disabledReason }: { onPick: (type: MarketingPublicationType, id: string) => void; onClose: () => void; disabledReason?: string }) {
  const identity = useMarketingIdentity();
  const [type, setType] = useState<MarketingPublicationType>('GASTRO_LOCATION');
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const search = usePublicationSearch(identity.id, type, term, true);
  const items = search.data ?? [];

  return (
    <div className="space-y-3 rounded-xl border border-border bg-bg-muted/40 p-4" role="dialog" aria-label="Elegir publicación">
      <form
        className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
        onSubmit={(e) => {
          e.preventDefault();
          setTerm(text.trim());
        }}
      >
        <Select label="Tipo de contenido" value={type} onChange={(e) => setType(e.target.value as MarketingPublicationType)} options={MARKETING_PUBLICATION_TYPES.map((t) => ({ value: t, label: PUBLICATION_TYPE_LABELS[t] }))} />
        <Input label="Buscar" value={text} maxLength={80} onChange={(e) => setText(e.target.value)} />
        <div className="flex items-end"><Button type="submit" size="sm">Buscar</Button></div>
      </form>
      {disabledReason ? <p className="text-sm text-amber-300" role="status">{disabledReason}</p> : null}
      {search.isError ? (
        <QueryError message={getErrorMessage(search.error)} onRetry={() => search.refetch()} />
      ) : search.isLoading ? (
        <p className="text-sm text-text-muted" aria-busy="true">Buscando…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-text-muted">No encontramos contenido público de este tipo{term ? ' con esa búsqueda' : ''}.</p>
      ) : (
        <ul className="max-h-72 space-y-2 overflow-y-auto" aria-label="Resultados">
          {items.map((it) => (
            <li key={it.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
              <span className="min-w-0 text-sm"><span className="block truncate font-medium text-text">{it.title}</span>{it.benefit ? <span className="block truncate text-text-muted">{it.benefit}</span> : null}</span>
              <Button size="sm" variant="outline" disabled={Boolean(disabledReason)} onClick={() => onPick(type, it.id)}>Agregar</Button>
            </li>
          ))}
        </ul>
      )}
      <Button size="sm" variant="ghost" onClick={onClose}>Cerrar</Button>
    </div>
  );
}
