'use client';

import { useState } from 'react';
import Link from 'next/link';
import { segmentFiltersSchema, type ContactFilters } from '@yo-te-invito/shared';
import { Button, Input } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { describeFilters } from '@/lib/marketing/segmentsView';
import { useSegmentMutations } from '@/lib/query/marketing';
import { useMarketingIdentity } from '../MarketingIdentityContext';

/** «Guardar como segmento»: stores the CURRENT filters (never a list of contacts) as a segment shared with the team. */
export function SaveSegmentForm({ filters }: { filters: ContactFilters }) {
  const identity = useMarketingIdentity();
  const { create } = useSegmentMutations(identity.id);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const valid = segmentFiltersSchema.safeParse(filters).success;

  if (!valid) return null;
  if (create.isSuccess && !open) {
    return (
      <p className="text-sm text-emerald-300" role="status">
        Segmento guardado. <Link href="/marketing/segmentos" className="underline">Ver segmentos</Link>
      </p>
    );
  }
  if (!open) {
    return (
      <Button size="sm" variant="outline" onClick={() => { create.reset(); setOpen(true); }}>
        Guardar como segmento
      </Button>
    );
  }
  return (
    <form
      className="space-y-2 rounded-xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate({ name, description: description.trim() || undefined, filters }, { onSuccess: () => { setOpen(false); setName(''); setDescription(''); } });
      }}
      aria-label="Guardar segmento"
    >
      <p className="text-xs text-text-muted">Se guardan estos filtros y quedan compartidos con el equipo: {describeFilters(filters).join(' · ')}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Input label="Nombre del segmento" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
        <Input label="Descripción (opcional)" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
      </div>
      {create.isError ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(create.error)}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={create.isPending || name.trim() === ''}>Guardar</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
      </div>
    </form>
  );
}
