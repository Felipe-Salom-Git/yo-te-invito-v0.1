'use client';

import { useRef, useState } from 'react';
import type { ContactDetail } from '@yo-te-invito/shared';
import { Button, Input } from '@/components';
import { canOfferCorrection, captationErrorMessage, newSubmissionKey } from '@/lib/marketing/captation';
import { useCaptationMutations } from '@/lib/query/marketing-captation';

const card = 'rounded-xl border border-border p-4';

/**
 * Controlled correction of an EXTERNAL contact (M5.2-S4, D-MKT-59). Offered only when the contact has no account and no verified identity;
 * the server decides again (data confirmed by the holder or by an account, and any identity with a consent decision, cannot be changed).
 * Nothing here edits a stored value of an identity: an email or phone is replaced (the old one is retired and its history kept).
 */
export function ContactCorrectionPanel({ userId, detail }: { userId: string; detail: ContactDetail }) {
  const { correctContact, changeIdentity } = useCaptationMutations(userId);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(detail.fullName ?? '');
  const [city, setCity] = useState(detail.city ?? '');
  const [swap, setSwap] = useState<{ id: string; value: string } | null>(null);
  const nameKey = useRef(newSubmissionKey());
  const swapKey = useRef(newSubmissionKey());

  if (!canOfferCorrection(detail)) return null;
  if (!open) {
    return (
      <section className={`${card} flex flex-wrap items-center justify-between gap-2`} aria-label="Corregir datos">
        <p className="text-sm text-text-muted">Contacto sin cuenta ni datos confirmados: podés corregir errores de carga.</p>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Corregir datos</Button>
      </section>
    );
  }
  const active = detail.identities.filter((i) => !i.retired);
  return (
    <section className={`${card} space-y-4`} aria-label="Corregir datos">
      <h3 className="text-sm font-semibold text-text">Corregir datos del contacto</h3>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          correctContact.mutate({ contactId: detail.id, body: { submissionKey: nameKey.current, fullName: name.trim() || undefined, city: city.trim() === '' ? null : city.trim() } as never }, { onSuccess: () => { nameKey.current = newSubmissionKey(); } });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Nombre completo" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} />
          <Input label="Ciudad" value={city} onChange={(e) => setCity(e.target.value)} maxLength={120} />
        </div>
        {correctContact.isError ? <p className="text-sm text-red-300" role="alert">{captationErrorMessage(correctContact.error)}</p> : null}
        {correctContact.isSuccess ? <p className="text-sm text-text-muted" role="status">Datos corregidos. La corrección quedó en el historial.</p> : null}
        <Button size="sm" type="submit" disabled={correctContact.isPending}>{correctContact.isPending ? 'Guardando…' : 'Guardar corrección'}</Button>
      </form>
      <div className="space-y-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Cambiar email o teléfono</h4>
        <p className="text-xs text-text-muted">El dato anterior se retira (queda en el historial) y se crea el nuevo. Un consentimiento nunca se traslada a otra dirección; no se pueden cambiar direcciones con historial de consentimiento.</p>
        <ul className="space-y-2">
          {active.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-text-muted">{i.type === 'EMAIL' ? 'Email' : 'Teléfono'}:</span>
              <span className="text-text">{i.value}</span>
              <Button size="sm" variant="outline" onClick={() => setSwap({ id: i.id, value: '' })}>Cambiar</Button>
            </li>
          ))}
        </ul>
        {swap ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              changeIdentity.mutate({ contactId: detail.id, body: { submissionKey: swapKey.current, identityId: swap.id, newValue: swap.value.trim() } }, { onSuccess: () => { swapKey.current = newSubmissionKey(); setSwap(null); } });
            }}
          >
            <Input label="Nuevo valor" value={swap.value} onChange={(e) => setSwap({ ...swap, value: e.target.value })} maxLength={320} required />
            <Button size="sm" type="submit" disabled={changeIdentity.isPending || swap.value.trim() === ''}>{changeIdentity.isPending ? 'Guardando…' : 'Confirmar cambio'}</Button>
            <Button size="sm" variant="outline" type="button" onClick={() => setSwap(null)}>Cancelar</Button>
          </form>
        ) : null}
        {changeIdentity.isError ? <p className="text-sm text-red-300" role="alert">{captationErrorMessage(changeIdentity.error)}</p> : null}
        {changeIdentity.isSuccess && !swap ? <p className="text-sm text-text-muted" role="status">Dato reemplazado. El anterior quedó retirado en el historial.</p> : null}
      </div>
    </section>
  );
}
