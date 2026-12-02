'use client';

import { useState } from 'react';
import { contactFiltersSchema, type ContactFilters } from '@yo-te-invito/shared';
import { Button, Input, Select } from '@/components';
import { CONFIRMATION_LABELS, DECLARED_SOURCE_LABELS, POPULATION_FILTER_OPTIONS, SOURCE_LABELS } from '@/lib/marketing/contactsView';

type Draft = Record<string, string>;

const YES_NO = [
  { value: '', label: 'Todos' },
  { value: 'true', label: 'Sí' },
  { value: 'false', label: 'No' },
];
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'].map((label, i) => ({
  value: String(i + 1),
  label,
}));
const CONSENT_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'GRANTED', label: 'Otorgado' },
  { value: 'PENDING', label: 'Pendiente' },
  { value: 'REVOKED', label: 'Revocado' },
  { value: 'SUPPRESSED', label: 'Suprimido' },
  { value: 'LEGACY_UNVERIFIED', label: 'Heredado sin reconfirmar' },
  { value: 'NONE', label: 'Sin consentimiento' },
];

const toDraft = (f: Partial<ContactFilters>): Draft =>
  Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));

/** Draft → validated filters. The SAME Zod contract as the server; the server remains the authority. */
export function draftToFilters(draft: Draft): { filters: ContactFilters; errors: string[] } {
  const clean = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== ''));
  // The consent status is always asked for the EMAIL channel (WhatsApp has no consent flow yet).
  if (clean.consentStatus) clean.consentChannel = 'EMAIL';
  const parsed = contactFiltersSchema.safeParse(clean);
  if (parsed.success) return { filters: parsed.data, errors: [] };
  return { filters: {}, errors: parsed.error.issues.map((i) => `${String(i.path[0] ?? 'filtro')}: ${i.message}`) };
}

/**
 * Combinable filters of the contacts base. Applying them writes the URL (shareable, back-button friendly). The text fields
 * wait for «Aplicar»: no request per keystroke (the endpoint is rate limited).
 */
export function ContactsFilterBar({ value, onApply, busy }: { value: ContactFilters; onApply: (filters: ContactFilters) => void; busy: boolean }) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(value));
  const [errors, setErrors] = useState<string[]>([]);
  const set = (key: string) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));

  const apply = () => {
    const r = draftToFilters(draft);
    setErrors(r.errors);
    if (r.errors.length === 0) onApply(r.filters);
  };
  const reset = () => {
    setDraft({});
    setErrors([]);
    onApply({});
  };

  return (
    <form
      className="space-y-3 rounded-xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      aria-label="Filtros de contactos"
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Input label="Nombre" value={draft.name ?? ''} onChange={set('name')} placeholder="Contiene…" maxLength={80} />
        <Input label="Email" value={draft.email ?? ''} onChange={set('email')} placeholder="Exacto o comienza con…" maxLength={254} />
        <Input label="Teléfono" value={draft.phone ?? ''} onChange={set('phone')} placeholder="+54911…" maxLength={24} inputMode="tel" />
        <Input label="Ciudad" value={draft.city ?? ''} onChange={set('city')} placeholder="Contiene…" maxLength={80} />
        <Input label="Edad desde" type="number" min={0} max={120} value={draft.ageMin ?? ''} onChange={set('ageMin')} />
        <Input label="Edad hasta" type="number" min={0} max={120} value={draft.ageMax ?? ''} onChange={set('ageMax')} />
        <Select label="Mes de cumpleaños" value={draft.birthMonth ?? ''} onChange={set('birthMonth')} options={[{ value: '', label: 'Todos' }, ...MONTHS]} />
        <Select
          label="Próximos cumpleaños"
          value={draft.upcomingBirthdayDays ?? ''}
          onChange={set('upcomingBirthdayDays')}
          options={[{ value: '', label: 'Cualquiera' }, { value: '7', label: 'En 7 días' }, { value: '30', label: 'En 30 días' }, { value: '60', label: 'En 60 días' }]}
        />
        <Input label="Incorporado desde" type="date" value={draft.createdFrom ?? ''} onChange={set('createdFrom')} />
        <Input label="Incorporado hasta" type="date" value={draft.createdTo ?? ''} onChange={set('createdTo')} />
        <Input label="Última interacción desde" type="date" value={draft.lastInteractionFrom ?? ''} onChange={set('lastInteractionFrom')} />
        <Input label="Última interacción hasta" type="date" value={draft.lastInteractionTo ?? ''} onChange={set('lastInteractionTo')} />
        <Select
          label="Fuente de captación"
          value={draft.source ?? ''}
          onChange={set('source')}
          options={[{ value: '', label: 'Todas' }, ...Object.entries(SOURCE_LABELS).map(([value, label]) => ({ value, label }))]}
        />
        <Select
          label="Tipo de contacto"
          value={draft.population ?? ''}
          onChange={set('population')}
          options={[{ value: '', label: 'Todos (usuarios y externos)' }, ...POPULATION_FILTER_OPTIONS]}
        />
        <Select
          label="Fuente declarada"
          value={draft.declaredSource ?? ''}
          onChange={set('declaredSource')}
          options={[{ value: '', label: 'Todas' }, ...Object.entries(DECLARED_SOURCE_LABELS).map(([value, label]) => ({ value, label }))]}
        />
        <Select
          label="Confirmación del titular"
          value={draft.confirmation ?? ''}
          onChange={set('confirmation')}
          options={[{ value: '', label: 'Todas' }, ...Object.entries(CONFIRMATION_LABELS).map(([value, label]) => ({ value, label }))]}
        />
        <Select
          label="Cuenta"
          value={draft.account ?? ''}
          onChange={set('account')}
          options={[{ value: '', label: 'Todos' }, { value: 'REGISTERED', label: 'Usuario registrado' }, { value: 'NO_ACCOUNT', label: 'Contacto sin cuenta' }]}
        />
        <Select
          label="Verificación del email"
          value={draft.verification ?? ''}
          onChange={set('verification')}
          options={[{ value: '', label: 'Todas' }, { value: 'VERIFIED', label: 'Verificado' }, { value: 'UNVERIFIED', label: 'No verificado' }]}
        />
        <Select label="Consentimiento comercial (Email)" value={draft.consentStatus ?? ''} onChange={set('consentStatus')} options={CONSENT_OPTIONS} />
        <Select label="Elegible para Email" value={draft.eligibleEmail ?? ''} onChange={set('eligibleEmail')} options={YES_NO} />
        <Select label="Elegible para WhatsApp" value={draft.eligibleWhatsapp ?? ''} onChange={set('eligibleWhatsapp')} options={YES_NO} />
      </div>
      <p className="text-xs text-text-muted">
        Coincidir con los filtros no implica poder comunicarse: la elegibilidad por canal la determina el sistema de consentimientos.
        WhatsApp todavía no está disponible.
      </p>
      {errors.length > 0 ? (
        <ul className="space-y-0.5 text-sm text-red-300" role="alert">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          Aplicar filtros
        </Button>
        <Button type="button" variant="outline" onClick={reset} disabled={busy}>
          Limpiar
        </Button>
      </div>
    </form>
  );
}
