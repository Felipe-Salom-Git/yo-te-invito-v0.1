'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import type { ExternalContactResult } from '@yo-te-invito/shared';
import { Button, Input, SectionTitle, Select } from '@/components';
import { DECLARABLE_SOURCE_OPTIONS, MANUAL_OUTCOME_MESSAGES, captationErrorMessage, newSubmissionKey } from '@/lib/marketing/captation';
import { useCaptationMutations } from '@/lib/query/marketing-captation';
import { useMarketingIdentity } from '../MarketingIdentityContext';

const EMPTY = { email: '', firstName: '', lastName: '', phone: '', city: '', source: '', reference: '' };

/**
 * «Nuevo contacto» (M5.2-S4): manual capture of an EXTERNAL contact. An email identifies and deduplicates it; the rest is optional and
 * never invented. Creating a contact grants NO consent: it can only receive communications after its holder confirms by e-mail.
 */
export function NewContactClient() {
  const identity = useMarketingIdentity();
  const { createContact } = useCaptationMutations(identity.id);
  const [form, setForm] = useState(EMPTY);
  const [result, setResult] = useState<ExternalContactResult | null>(null);
  // One key per SUBMISSION: a double click or a retry is the same operation for the server (idempotent).
  const key = useRef(newSubmissionKey());
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    createContact.mutate(
      {
        submissionKey: key.current,
        email: form.email.trim(),
        ...(form.firstName.trim() ? { firstName: form.firstName.trim() } : {}),
        ...(form.lastName.trim() ? { lastName: form.lastName.trim() } : {}),
        ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
        ...(form.city.trim() ? { city: form.city.trim() } : {}),
        declaredSource: form.source as never,
        ...(form.reference.trim() ? { sourceReference: form.reference.trim() } : {}),
      },
      {
        onSuccess: (r) => {
          setResult(r);
          key.current = newSubmissionKey();
        },
      },
    );
  }

  return (
    <div className="max-w-xl space-y-4">
      <SectionTitle>Nuevo contacto</SectionTitle>
      <p className="rounded-lg border border-border bg-bg-muted/40 p-3 text-sm text-text-muted" role="note">
        Cargar un contacto <strong>no le da consentimiento</strong> ni le envía nada. Para poder recibir campañas, su titular tiene que confirmar su suscripción
        desde un enlace enviado a su email. Si el email ya existe, no se duplica.
      </p>
      {result ? (
        <div className="space-y-2 rounded-lg border border-border p-4" role="status">
          <p className="text-sm text-text">{MANUAL_OUTCOME_MESSAGES[result.outcome] ?? 'Listo.'}</p>
          <div className="flex flex-wrap gap-3 text-sm">
            {result.contactId ? <Link className="underline" href={`/marketing/contactos/${encodeURIComponent(result.contactId)}`}>Ver el contacto</Link> : null}
            <button type="button" className="underline" onClick={() => { setResult(null); setForm(EMPTY); }}>Cargar otro</button>
          </div>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={submit}>
          <Input label="Email" type="email" value={form.email} onChange={set('email')} maxLength={320} required />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Nombre (opcional)" value={form.firstName} onChange={set('firstName')} maxLength={100} />
            <Input label="Apellido (opcional)" value={form.lastName} onChange={set('lastName')} maxLength={100} />
            <Input label="Teléfono (opcional)" value={form.phone} onChange={set('phone')} maxLength={60} />
            <Input label="Ciudad (opcional)" value={form.city} onChange={set('city')} maxLength={120} />
          </div>
          <Select label="Fuente de captación" value={form.source} onChange={set('source')} options={[{ value: '', label: 'Elegí una fuente' }, ...DECLARABLE_SOURCE_OPTIONS]} required />
          <Input label="Referencia de procedencia (opcional)" value={form.reference} onChange={set('reference')} maxLength={64} />
          <p className="-mt-2 text-xs text-text-muted">Un código interno (letras, números . _ : -), por ejemplo «feria-2026». Sin datos personales ni texto libre.</p>
          <p className="text-xs text-text-muted">La fecha de nacimiento no se carga acá: la declara el titular al confirmar su suscripción.</p>
          {createContact.isError ? <p className="text-sm text-red-300" role="alert">{captationErrorMessage(createContact.error)}</p> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={createContact.isPending || form.email.trim() === '' || form.source === ''}>
              {createContact.isPending ? 'Guardando…' : 'Guardar contacto'}
            </Button>
            <Link href="/marketing/contactos" className="rounded border border-border px-4 py-2 text-sm hover:bg-bg-muted">Cancelar</Link>
          </div>
        </form>
      )}
    </div>
  );
}
