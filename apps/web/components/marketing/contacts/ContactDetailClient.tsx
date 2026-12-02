'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { ContactChannelDetail, ContactDetail } from '@yo-te-invito/shared';
import { Button, QueryError, SectionTitle } from '@/components';
import { ApiClientError } from '@/lib/api/client';
import { getErrorMessage } from '@/lib/errors';
import { CHANNEL_LABELS, formatCalendarDate, formatDate, formatDateTime, sourceLabel } from '@/lib/marketing/contactsView';
import { useMarketingContact, useMarketingContactHistory } from '@/lib/query/marketing';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { ContactCorrectionPanel } from '../captation/ContactCorrectionPanel';
import { ChannelBadges, ConfirmationBadge, PopulationBadge, ReasonList, VerificationBadge } from './ContactStatusBadges';

const card = 'rounded-xl border border-border p-4';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-sm text-text">{children}</dd>
    </div>
  );
}

function ChannelCard({ detail }: { detail: ContactChannelDetail }) {
  return (
    <section className={`${card} space-y-2`} aria-label={`Consentimiento ${CHANNEL_LABELS[detail.channel]}`}>
      <h3 className="text-sm font-semibold text-text">{CHANNEL_LABELS[detail.channel]}</h3>
      <ChannelBadges view={detail} compact />
      <dl className="grid grid-cols-2 gap-3">
        <Field label="Otorgado el">{detail.grantedAt ? formatDateTime(detail.grantedAt) : '—'}</Field>
        <Field label="Supresión comercial">{detail.suppressed ? 'Vigente' : 'No'}</Field>
        <Field label="Intención de registro pendiente">{detail.pendingIntent ? 'Sí (no habilita comunicaciones)' : 'No'}</Field>
        <Field label="Preferencia heredada">
          {detail.legacyOptIn === null ? 'Sin registro' : detail.legacyOptIn ? 'Suscripción heredada (sin reconfirmar; no habilita)' : 'Baja heredada'}
        </Field>
      </dl>
      <div>
        <p className="mb-1 text-xs font-medium text-text-muted">Motivos de inelegibilidad</p>
        <ReasonList reasons={detail.reasons} />
      </div>
    </section>
  );
}

function History({ contactId, userId }: { contactId: string; userId: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const history = useMarketingContactHistory(userId, contactId, page, open);
  return (
    <section className={`${card} space-y-3`} aria-label="Historial de interacciones">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Historial completo de interacciones</h3>
        {!open ? (
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            Ver historial completo
          </Button>
        ) : null}
      </div>
      {!open ? (
        <p className="text-xs text-text-muted">La consulta del historial completo queda registrada.</p>
      ) : history.isError ? (
        <QueryError message={getErrorMessage(history.error)} onRetry={() => history.refetch()} />
      ) : history.isLoading ? (
        <div className="h-16 animate-pulse rounded bg-bg-muted/40" aria-busy="true" />
      ) : (
        <>
          <InteractionList items={history.data?.items ?? []} />
          <div className="flex items-center gap-3 text-sm text-text-muted">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Anterior
            </Button>
            <span>Página {page}</span>
            <Button size="sm" variant="outline" disabled={!history.data?.hasMore} onClick={() => setPage((p) => p + 1)}>
              Siguiente
            </Button>
          </div>
        </>
      )}
    </section>
  );
}

function InteractionList({ items }: { items: ContactDetail['interactions'] }) {
  if (items.length === 0) return <p className="text-sm text-text-muted">Sin interacciones registradas.</p>;
  return (
    <ul className="divide-y divide-border/60 text-sm">
      {items.map((i) => (
        <li key={i.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
          <span className="text-text">
            {i.kind.toLowerCase().replace(/_/g, ' ')} · {sourceLabel(i.sourceChannel)}
            <span className="ml-2 text-xs text-text-muted">{i.outcome.toLowerCase().replace(/_/g, ' ')}</span>
          </span>
          <span className="text-xs text-text-muted">{formatDateTime(i.occurredAt)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Full record of ONE contact (read-only). Opening it is audited by the server before any data is delivered. */
export function ContactDetailClient({ contactId }: { contactId: string }) {
  const identity = useMarketingIdentity();
  const contact = useMarketingContact(identity.id, contactId);
  const d = contact.data;

  const notFound = contact.error instanceof ApiClientError && contact.error.status === 404;

  return (
    <div className="space-y-5">
      <Link href="/marketing/contactos" className="inline-block text-sm text-text-muted hover:text-text">
        ← Base de contactos
      </Link>
      {contact.isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando contacto">
          <div className="h-20 animate-pulse rounded-xl bg-bg-muted/40" />
          <div className="h-40 animate-pulse rounded-xl bg-bg-muted/40" />
        </div>
      ) : notFound ? (
        <div className={`${card} text-sm text-text-muted`} role="status">
          El contacto no existe o ya no está disponible.
        </div>
      ) : contact.isError || !d ? (
        <QueryError message={getErrorMessage(contact.error)} onRetry={() => contact.refetch()} />
      ) : (
        <>
          <header className="space-y-2">
            <SectionTitle>{d.fullName ?? 'Contacto sin nombre'}</SectionTitle>
            <div className="flex flex-wrap gap-1.5">
              <PopulationBadge population={d.population} hasAccount={d.hasAccount} />
              <ConfirmationBadge confirmation={d.confirmation} population={d.population} />
              <VerificationBadge verified={d.identities.some((i) => i.type === 'EMAIL' && i.isPrimary && i.verified)} />
              {d.age === null ? <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-300">Edad desconocida</span> : null}
            </div>
          </header>

          <section className={card} aria-label="Datos personales">
            <h3 className="mb-3 text-sm font-semibold text-text">Datos personales</h3>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Field label="Nombre completo">{d.fullName ?? '—'}</Field>
              <Field label="Ciudad">{d.city ?? '—'}</Field>
              <Field label="Fecha de nacimiento">{formatCalendarDate(d.birthDate)}</Field>
              <Field label="Edad">{d.age ?? 'Desconocida'}</Field>
              <Field label="Incorporado el">{formatDate(d.createdAt)}</Field>
              <Field label="Vinculado a la cuenta el">{formatDate(d.linkedAt)}</Field>
              <Field label="Origen">{sourceLabel(d.origin)}</Field>
              <Field label="Última interacción">{formatDateTime(d.lastInteractionAt)}</Field>
            </dl>
          </section>

          <section className={card} aria-label="Identidades">
            <h3 className="mb-3 text-sm font-semibold text-text">Identidades asociadas</h3>
            {d.identities.length === 0 ? (
              <p className="text-sm text-text-muted">Sin identidades.</p>
            ) : (
              <ul className="divide-y divide-border/60 text-sm">
                {d.identities.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="min-w-0 break-all font-mono text-text">
                      {i.type === 'EMAIL' ? 'Email' : 'Teléfono'}: {i.value}
                    </span>
                    <span className="flex flex-wrap gap-1.5 text-xs text-text-muted">
                      {i.isPrimary ? <span>Principal</span> : null}
                      {i.retired ? <span>Retirada</span> : null}
                      <span>{i.verified ? `Verificada el ${formatDate(i.verifiedAt)}` : 'No verificada'}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChannelCard detail={d.channels.email} />
            <ChannelCard detail={d.channels.whatsapp} />
          </div>

          <section className={`${card} space-y-2`} aria-label="Interacciones recientes">
            <h3 className="text-sm font-semibold text-text">Últimas interacciones</h3>
            <InteractionList items={d.interactions} />
          </section>
          <ContactCorrectionPanel userId={identity.id} detail={d} />
          <History contactId={contactId} userId={identity.id} />
        </>
      )}
    </div>
  );
}
