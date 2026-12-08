'use client';

import type { ReactNode } from 'react';
import { Button, Input } from '@/components';
import { PreferredCitySelect } from '@/components/me/PreferredCitySelect';
import { REGISTER_WIZARD_COPY } from './register-wizard-copy';
import { RegisterResponsibilityCallout } from './RegisterResponsibilityCallout';

type Props = {
  city: string;
  onCityChange: (city: string) => void;
  cityError?: string;
  phone: string;
  onPhoneChange: (value: string) => void;
  phoneError?: string;
  dateOfBirth: string;
  onDateOfBirthChange: (value: string) => void;
  dateOfBirthError?: string;
  /** Optional commercial consent block (never pre-checked, independent of the account). */
  consentSlot?: ReactNode;
  /** General error of the step (only when an error cannot be tied to a visible field). */
  errorAlert?: ReactNode;
  email: string;
  firstName: string;
  lastName: string;
  onBack: () => void;
  onContinue: () => void;
  disabled?: boolean;
};

export function RegisterBuyerStep({
  city,
  onCityChange,
  cityError,
  phone,
  onPhoneChange,
  phoneError,
  dateOfBirth,
  onDateOfBirthChange,
  dateOfBirthError,
  consentSlot,
  errorAlert,
  email,
  firstName,
  lastName,
  onBack,
  onContinue,
  disabled = false,
}: Props) {
  return (
    <div className="min-w-0 space-y-5">
      <dl className="rounded-xl border border-border/60 bg-bg-muted/30 px-4 py-3 text-sm">
        <div className="flex flex-wrap justify-between gap-2">
          <dt className="text-text-muted">Nombre</dt>
          <dd className="font-medium text-text">
            {firstName} {lastName}
          </dd>
        </div>
        <div className="mt-2 flex flex-wrap justify-between gap-2">
          <dt className="text-text-muted">Email</dt>
          <dd className="font-medium text-text break-all">{email}</dd>
        </div>
      </dl>

      <div>
        <PreferredCitySelect
          label={REGISTER_WIZARD_COPY.buyer.cityLabel}
          value={city}
          onChange={onCityChange}
          error={cityError}
        />
        <p className="mt-1.5 text-xs text-text-muted">{REGISTER_WIZARD_COPY.buyer.cityHint}</p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <Input
            label="Teléfono"
            name="phone"
            type="tel"
            required
            autoComplete="tel"
            inputMode="tel"
            placeholder="+54 9 11 2345 6789"
            value={phone}
            onChange={(e) => onPhoneChange(e.target.value)}
            error={phoneError}
          />
          <p className="mt-1.5 text-xs text-text-muted">Con código de país. Si lo omitís, asumimos Argentina (+54).</p>
        </div>
        <Input
          label="Fecha de nacimiento"
          name="dateOfBirth"
          type="date"
          required
          autoComplete="bday"
          max={new Date().toISOString().slice(0, 10)}
          min="1900-01-01"
          value={dateOfBirth}
          onChange={(e) => onDateOfBirthChange(e.target.value)}
          error={dateOfBirthError}
        />
      </div>
      <p className="-mt-2 text-xs text-text-muted">Tenés que ser mayor de 18 años para crear una cuenta.</p>

      {consentSlot}

      <RegisterResponsibilityCallout profileKey="USER" variant="subtle" />

      <p className="text-xs text-text-muted">{REGISTER_WIZARD_COPY.buyer.afterRegister}</p>

      {errorAlert}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="outline" className="sm:w-auto" onClick={onBack} disabled={disabled}>
          ← Volver
        </Button>
        <Button type="button" className="flex-1 min-h-11" onClick={onContinue} disabled={disabled}>
          Continuar
        </Button>
      </div>
    </div>
  );
}
