'use client';

import Link from 'next/link';

type Props = {
  /** `null` = no consent text published: the checkbox is hidden (the sign-up never depends on it). */
  emailText: { textVersionId: string; text: string } | null;
  loading: boolean;
  emailChecked: boolean;
  onEmailChange: (checked: boolean) => void;
  disabled?: boolean;
};

/**
 * M3-S2 (D-MKT-26) — Optional, independent, NEVER pre-checked commercial consent. WhatsApp is shown disabled until a
 * provider exists. Ticking only records an intent that the user confirms after verifying the email.
 */
export function RegisterCommercialConsent({ emailText, loading, emailChecked, onEmailChange, disabled = false }: Props) {
  if (loading || !emailText) return null;
  return (
    <fieldset className="min-w-0 space-y-3 rounded-xl border border-border/60 bg-bg-muted/30 px-4 py-3" disabled={disabled}>
      <legend className="px-1 text-sm font-medium text-text">Comunicaciones comerciales (opcional)</legend>
      <label className="flex items-start gap-3 text-sm text-text">
        <input
          type="checkbox"
          name="commercialEmail"
          className="mt-1 h-4 w-4 shrink-0"
          checked={emailChecked}
          onChange={(e) => onEmailChange(e.target.checked)}
        />
        <span>{emailText.text}</span>
      </label>
      <label className="flex items-start gap-3 text-sm text-text-muted opacity-70">
        <input type="checkbox" name="commercialWhatsapp" className="mt-1 h-4 w-4 shrink-0" checked={false} disabled readOnly />
        <span>Acepto recibir por WhatsApp novedades, promociones, descuentos y recomendaciones de Yo Te Invito. (Próximamente)</span>
      </label>
      <p className="text-xs text-text-muted">
        Podés modificar tus preferencias o cancelar tu suscripción en cualquier momento. Tu decisión no afecta el acceso a los servicios de Yo
        Te Invito.{' '}
        <Link href="/legal/privacidad" className="font-medium text-primary underline-offset-2 hover:underline" target="_blank" rel="noopener noreferrer">
          Política de Privacidad
        </Link>
      </p>
    </fieldset>
  );
}
