'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Input, QueryError, SectionTitle, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { OBJECTIVE_OPTIONS, isObjective } from '@/lib/marketing/campaignsView';
import { useCampaignMutations, useMarketingTemplates } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { SendingNotice } from './CampaignBits';

/**
 * New campaign: only a name and, optionally, a template (its CURRENT version is copied into the draft; later template edits never
 * change an existing campaign). ADMIN has no authoring tool: the server rejects it as well. Nueva campaña (solo MARKETING).
 */
export function NewCampaignClient() {
  const initialTemplateId = useSearchParams()?.get('plantilla') ?? '';
  const identity = useMarketingIdentity();
  const router = useRouter();
  const templates = useMarketingTemplates(identity.id);
  const { create } = useCampaignMutations(identity.id);
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState(initialTemplateId);
  const [objective, setObjective] = useState('');

  if (identity.role !== 'MARKETING') {
    return (
      <div className="space-y-3">
        <SectionTitle>Nueva campaña</SectionTitle>
        <p className="rounded-lg border border-border bg-bg-muted/40 p-4 text-sm text-text-muted" role="note">
          Las campañas las crea el equipo de Marketing desde su propia cuenta. Como administrador podés supervisarlas desde el listado.
        </p>
        <Link href="/marketing/campanas" className="text-sm underline">Volver a campañas</Link>
      </div>
    );
  }

  const items = templates.data ?? [];
  return (
    <form
      className="max-w-xl space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate(
          { name: name.trim(), ...(templateId ? { templateId } : {}), ...(isObjective(objective) ? { objective } : {}) },
          { onSuccess: (c) => router.push(`/marketing/campanas/${encodeURIComponent(c.id)}`) },
        );
      }}
    >
      <SectionTitle>Nueva campaña</SectionTitle>
      <SendingNotice />
      <Input label="Nombre interno" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
      <p className="-mt-2 text-xs text-text-muted">Solo lo ve el equipo; no se muestra a los destinatarios.</p>
      <Select label="Objetivo comercial (opcional)" value={objective} onChange={(e) => setObjective(e.target.value)} options={OBJECTIVE_OPTIONS} />
      <p className="-mt-2 text-xs text-text-muted">Solo organiza las campañas: no cambia a quién se envía ni quién es elegible. Se puede modificar mientras sea borrador.</p>
      {templates.isError ? (
        <QueryError message={getErrorMessage(templates.error)} onRetry={() => templates.refetch()} />
      ) : (
        <Select
          label="Plantilla (opcional)"
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
          options={[{ value: '', label: templates.isLoading ? 'Cargando plantillas…' : 'Empezar en blanco' }, ...items.map((t) => ({ value: t.id, label: `${t.name} (v${t.version})` }))]}
        />
      )}
      {create.isError ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(create.error)}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={create.isPending || name.trim() === ''}>{create.isPending ? 'Creando…' : 'Crear borrador'}</Button>
        <Link href="/marketing/campanas" className="rounded border border-border px-4 py-2 text-sm hover:bg-bg-muted">Cancelar</Link>
      </div>
    </form>
  );
}
