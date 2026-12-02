'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button, Card, CardContent, Input, useToast } from '@/components';
import { PreferredCitySelect } from '@/components/me/PreferredCitySelect';
import { profileErrorsFromApi, type ProfileFieldErrors } from '@/lib/auth/profile-api-errors';
import { getErrorMessage } from '@/lib/errors';
import { usePatchMeAccount, useProfileCompletion, useSnoozeProfileReminder } from '@/lib/query/me-portal';
import type { ConsumerProfileFieldName } from '@yo-te-invito/shared';

const LABELS: Record<ConsumerProfileFieldName, string> = {
  firstName: 'Nombre',
  lastName: 'Apellido',
  phone: 'Teléfono',
  city: 'Ciudad',
  dateOfBirth: 'Fecha de nacimiento',
};

/**
 * M3-S4 — "Completá tu perfil". Shows only the PENDING personal fields (valid data is never asked again) and the percentage.
 * The commercial consent is NOT part of it. "Ahora no" postpones the reminder for seven days. It never blocks anything: the
 * card disappears when the profile is complete or while it is postponed.
 */
export function MeProfileCompletionCard() {
  const { addToast } = useToast();
  const { data } = useProfileCompletion();
  const patch = usePatchMeAccount();
  const snooze = useSnoozeProfileReminder();
  const [values, setValues] = useState<Partial<Record<ConsumerProfileFieldName, string>>>({});
  const [errors, setErrors] = useState<ProfileFieldErrors>({});

  if (!data || !data.reminder.visible) return null;
  const set = (field: ConsumerProfileFieldName, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    // Only the pending fields that the user filled in are sent: nothing valid is overwritten.
    const body: Record<string, string> = {};
    for (const field of data.missing) {
      const v = (values[field] ?? '').trim();
      if (v) body[field] = v;
    }
    if (Object.keys(body).length === 0) return;
    patch.mutate(body, {
      onSuccess: () => {
        setValues({});
        setErrors({});
        addToast('Datos guardados', 'success');
      },
      onError: (err) => {
        const fieldErrors = profileErrorsFromApi(err);
        if (fieldErrors) setErrors(fieldErrors);
        else addToast(getErrorMessage(err), 'error');
      },
    });
  };

  return (
    <Card className="mt-6" data-testid="profile-completion-card">
      <CardContent>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-medium text-text">Completá tu perfil</h3>
            <p className="mt-1 text-sm text-text-muted">
              Tu perfil está completo al {data.percent}%. Te faltan: {data.missing.map((f) => LABELS[f].toLowerCase()).join(', ')}.
            </p>
            {data.age !== null ? <p className="mt-1 text-xs text-text-muted">Edad: {data.age} años</p> : null}
          </div>
        </div>
        <div className="mt-3 h-2 w-full overflow-hidden rounded bg-border" role="progressbar" aria-valuenow={data.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Perfil completado">
          <div className="h-full bg-accent" style={{ width: `${data.percent}%` }} />
        </div>
        <form onSubmit={submit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {data.missing.includes('firstName') ? <Input label="Nombre" value={values.firstName ?? ''} onChange={(e) => set('firstName', e.target.value)} error={errors.firstName} autoComplete="given-name" /> : null}
          {data.missing.includes('lastName') ? <Input label="Apellido" value={values.lastName ?? ''} onChange={(e) => set('lastName', e.target.value)} error={errors.lastName} autoComplete="family-name" /> : null}
          {data.missing.includes('phone') ? <Input label="Teléfono" type="tel" placeholder="+54 9 11 2345 6789" value={values.phone ?? ''} onChange={(e) => set('phone', e.target.value)} error={errors.phone} autoComplete="tel" /> : null}
          {data.missing.includes('dateOfBirth') ? <Input label="Fecha de nacimiento" type="date" min="1900-01-01" max={new Date().toISOString().slice(0, 10)} value={values.dateOfBirth ?? ''} onChange={(e) => set('dateOfBirth', e.target.value)} error={errors.dateOfBirth} autoComplete="bday" /> : null}
          {data.missing.includes('city') ? <PreferredCitySelect label="Ciudad" value={values.city ?? ''} onChange={(city) => set('city', city)} error={errors.city} /> : null}
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="submit" disabled={patch.isPending}>
              {patch.isPending ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button type="button" variant="outline" disabled={snooze.isPending} onClick={() => snooze.mutate()}>
              Ahora no
            </Button>
            <Link href="/me/account" className="text-sm text-accent hover:underline">
              Editar mi perfil
            </Link>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
