'use client';

import { useState } from 'react';
import type { MarketingSenderView } from '@yo-te-invito/shared';
import { Button, EmptyState, Input, QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { useMarketingSenders, useSenderMutations } from '@/lib/query/marketing-campaigns';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { SkeletonRows } from '../campaigns/CampaignBits';

function SenderRow({ s, admin, userId }: { s: MarketingSenderView; admin: boolean; userId: string }) {
  const { update } = useSenderMutations(userId);
  const active = s.status === 'ACTIVE';
  return (
    <li className="space-y-1 rounded-xl border border-border bg-bg-muted/30 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-text">{s.name}</p>
          <p className="truncate text-sm text-text-muted">{s.fromName} &lt;{s.fromAddress}&gt;{s.replyTo ? ` · responder a ${s.replyTo}` : ''}</p>
        </div>
        <span className={`rounded-full border px-2 py-0.5 text-xs ${active ? 'border-emerald-500/40 text-emerald-300' : 'border-border text-text-muted'}`}>{active ? 'Activo' : 'Deshabilitado'}</span>
      </div>
      {!s.authorizedByServer ? <p className="text-sm text-amber-300" role="status">Esta dirección ya no está en la lista autorizada del servidor: no se puede usar hasta que el operador la autorice de nuevo.</p> : null}
      {admin ? (
        <div className="pt-1">
          <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => update.mutate({ id: s.id, body: { status: active ? 'DISABLED' : 'ACTIVE' } })}>
            {active ? 'Deshabilitar' : 'Habilitar'}
          </Button>
          {update.isError ? <p className="mt-1 text-sm text-red-300" role="alert">{getErrorMessage(update.error)}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

function NewSenderForm({ userId }: { userId: string }) {
  const { create } = useSenderMutations(userId);
  const [name, setName] = useState('');
  const [fromName, setFromName] = useState('');
  const [fromAddress, setFromAddress] = useState('');
  const [replyTo, setReplyTo] = useState('');
  return (
    <form
      className="grid max-w-3xl gap-3 rounded-xl border border-border p-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate(
          { name: name.trim(), fromName: fromName.trim(), fromAddress: fromAddress.trim(), ...(replyTo.trim() ? { replyTo: replyTo.trim() } : {}) },
          { onSuccess: () => { setName(''); setFromName(''); setFromAddress(''); setReplyTo(''); } },
        );
      }}
    >
      <h2 className="text-base font-medium text-text sm:col-span-2">Registrar remitente</h2>
      <Input label="Nombre interno" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} />
      <Input label="Nombre visible" value={fromName} maxLength={120} required onChange={(e) => setFromName(e.target.value)} />
      <Input label="Dirección de envío" type="email" value={fromAddress} required onChange={(e) => setFromAddress(e.target.value)} />
      <Input label="Responder a (opcional)" type="email" value={replyTo} onChange={(e) => setReplyTo(e.target.value)} />
      <p className="text-xs text-text-muted sm:col-span-2">Solo se aceptan direcciones que el operador ya autorizó en el servidor (SPF/DKIM/DMARC y límites del proveedor a su cargo). Una dirección no autorizada se rechaza.</p>
      {create.isError ? <p className="text-sm text-red-300 sm:col-span-2" role="alert">{getErrorMessage(create.error)}</p> : null}
      <div className="sm:col-span-2"><Button type="submit" disabled={create.isPending}>{create.isPending ? 'Registrando…' : 'Registrar remitente'}</Button></div>
    </form>
  );
}

/** Authorised senders. ADMIN registers and enables/disables them; MARKETING only sees the ones it can use (the server filters). */
export function SendersPageClient() {
  const identity = useMarketingIdentity();
  const senders = useMarketingSenders(identity.id);
  const admin = identity.role === 'ADMIN';
  const items = senders.data ?? [];
  return (
    <div className="space-y-5">
      <header>
        <SectionTitle>Remitentes autorizados</SectionTitle>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">Direcciones desde las que se pueden enviar campañas. {admin ? 'Como administrador las registrás y habilitás.' : 'Las gestiona un administrador; vos elegís una al preparar la campaña.'}</p>
      </header>
      {admin ? <NewSenderForm userId={identity.id} /> : null}
      {senders.isError ? (
        <QueryError message={getErrorMessage(senders.error)} onRetry={() => senders.refetch()} />
      ) : senders.isLoading ? (
        <SkeletonRows rows={2} label="Cargando remitentes" />
      ) : items.length === 0 ? (
        <EmptyState title="Todavía no hay remitentes" description={admin ? 'Registrá el primero con una dirección autorizada por el operador.' : 'Pedile a un administrador que registre uno.'} />
      ) : (
        <ul className="space-y-3" aria-label="Remitentes">{items.map((s) => <SenderRow key={s.id} s={s} admin={admin} userId={identity.id} />)}</ul>
      )}
    </div>
  );
}
