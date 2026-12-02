'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { signIn } from 'next-auth/react';
import { Button, Input } from '@/components';
import { PreferredCitySelect } from '@/components/me/PreferredCitySelect';
import { LegalFlowAcceptanceBlock } from '@/components/legal/LegalFlowAcceptanceBlock';
import { useRepositories } from '@/repositories/context';
import { ApiClientError } from '@/lib/api/client';
import { usePublicLegalRequirements } from '@/lib/query/public-legal-requirements';
import { usePublicConsentText } from '@/lib/query/public-consent-text';
import { validateSignupLegalState } from '@/lib/legal/legal-acceptance-validation';
import { LEGAL_SIGNUP_USER_MESSAGES } from '@yo-te-invito/shared';
import { CONSUMER_PROFILE_ERROR_MESSAGES, validateConsumerProfile } from '@yo-te-invito/shared/consumer-profile';
import { RegisterCommercialConsent } from './register/RegisterCommercialConsent';
import { RegisterWizardErrorAlert } from './register/RegisterWizardErrorAlert';

type Fields = 'firstName' | 'lastName' | 'phone' | 'city' | 'dateOfBirth';
const POST_ONBOARDING_HREF = '/me';

function readFragment(): { ticket: string; email: string } | null {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const ticket = params.get('t') ?? '';
  if (!/^[0-9a-f]{64}$/.test(ticket)) return null;
  return { ticket, email: params.get('e') ?? '' };
}

/**
 * M3-S2 (D-MKT-27) — Mandatory sign-up of a NEW Google consumer. The one-use ticket arrives in the URL fragment, is moved to
 * memory and removed from the address bar immediately; it is never written to storage. The identity (email) is shown for
 * reference only: the server takes it from the ticket. No password is requested. No session exists until this form succeeds.
 */
export function GoogleOnboardingForm() {
  const repos = useRepositories();
  const ticketRef = useRef<string | null>(null);
  const [ready, setReady] = useState(false);
  const [email, setEmail] = useState('');
  const [values, setValues] = useState<Record<Fields, string>>({
    firstName: '',
    lastName: '',
    phone: '',
    city: 'Bariloche',
    dateOfBirth: '',
  });
  const [errors, setErrors] = useState<Partial<Record<Fields, string>>>({});
  const [legalIds, setLegalIds] = useState<string[]>([]);
  const [legalError, setLegalError] = useState<string | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const found = readFragment();
    if (found) {
      ticketRef.current = found.ticket;
      setEmail(found.email);
      // Remove the fragment from the address bar and the history entry.
      window.history.replaceState(null, '', window.location.pathname);
    }
    setReady(true);
  }, []);

  const hasTicket = ready && ticketRef.current !== null;
  const legal = usePublicLegalRequirements('SIGNUP', 'USER', hasTicket);
  const consentText = usePublicConsentText(hasTicket);
  const consentEmail = consentText.data?.email ?? null;

  const set = (field: Fields, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const continueWithGoogle = () => void signIn('google', { callbackUrl: POST_ONBOARDING_HREF });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const checked = validateConsumerProfile(values, { requireAll: true, enforceMinAge: true });
    if (!checked.ok) {
      const next: Partial<Record<Fields, string>> = {};
      for (const err of checked.errors) next[err.field] = CONSUMER_PROFILE_ERROR_MESSAGES[err.code];
      setErrors(next);
      return;
    }
    const legalValidation = validateSignupLegalState(legal.data, legalIds, {
      loading: legal.isLoading,
      fetchError: legal.isError,
    });
    if (!legalValidation.ok) {
      if (legalValidation.reason !== 'loading') setLegalError(legalValidation.error);
      return;
    }
    setLegalError(null);
    setErrors({});
    const ticket = ticketRef.current;
    if (!ticket) return;
    setBusy(true);
    try {
      await repos.auth.completeGoogleOnboarding({
        ticket,
        firstName: checked.value.firstName as string,
        lastName: checked.value.lastName as string,
        phone: checked.value.phone as string,
        city: checked.value.city as string,
        dateOfBirth: checked.value.dateOfBirth as string,
        signupLegalAcceptance: { documentVersionIds: legalIds, context: 'SIGNUP' },
        ...(consentChecked && consentEmail
          ? { commercialConsent: { email: { textVersionId: consentEmail.textVersionId } } }
          : {}),
      });
      ticketRef.current = null;
      // Single session-issuing path: the normal Google sign-in now finds the account.
      continueWithGoogle();
    } catch (err) {
      const body =
        err instanceof ApiClientError && err.body && typeof err.body === 'object'
          ? (err.body as Record<string, unknown>)
          : null;
      if (body?.code === 'PROFILE_INVALID') {
        const fields =
          (body.details as { fields?: Array<{ field: Fields; message: string }> } | undefined)?.fields ?? [];
        setErrors(Object.fromEntries(fields.map((f) => [f.field, f.message])));
      } else if (body?.code === 'ONBOARDING_TICKET_INVALID') {
        setExpired(true);
      } else if (body?.code === 'ONBOARDING_UNAVAILABLE') {
        // The account already exists: signing in is the right next step; nothing is overwritten.
        continueWithGoogle();
      } else {
        setFormError('No pudimos completar tu registro. Intentá nuevamente en unos minutos.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return null;
  if (!ticketRef.current || expired) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-md flex-col justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold text-text">Tu registro con Google venció</h1>
        <p className="text-sm text-text-muted">
          Por seguridad, el enlace dura pocos minutos. Volvé a iniciar sesión con Google para continuar.
        </p>
        <Button type="button" className="min-h-11" onClick={continueWithGoogle}>
          Continuar con Google
        </Button>
        <Link href="/login" className="text-sm text-primary underline-offset-2 hover:underline">
          Volver a iniciar sesión
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mx-auto min-w-0 max-w-xl space-y-5 p-4 sm:p-6" noValidate>
      <div>
        <h1 className="text-xl font-semibold text-text">Completá tu registro</h1>
        <p className="mt-1 text-sm text-text-muted">
          Para crear tu cuenta necesitamos algunos datos.{' '}
          {email ? (
            <>
              Tu cuenta de Google es <span className="break-all font-medium text-text">{email}</span>.
            </>
          ) : null}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Nombre"
          name="firstName"
          required
          autoComplete="given-name"
          value={values.firstName}
          onChange={(e) => set('firstName', e.target.value)}
          error={errors.firstName}
        />
        <Input
          label="Apellido"
          name="lastName"
          required
          autoComplete="family-name"
          value={values.lastName}
          onChange={(e) => set('lastName', e.target.value)}
          error={errors.lastName}
        />
        <Input
          label="Teléfono"
          name="phone"
          type="tel"
          required
          autoComplete="tel"
          placeholder="+54 9 11 2345 6789"
          value={values.phone}
          onChange={(e) => set('phone', e.target.value)}
          error={errors.phone}
        />
        <Input
          label="Fecha de nacimiento"
          name="dateOfBirth"
          type="date"
          required
          autoComplete="bday"
          min="1900-01-01"
          max={new Date().toISOString().slice(0, 10)}
          value={values.dateOfBirth}
          onChange={(e) => set('dateOfBirth', e.target.value)}
          error={errors.dateOfBirth}
        />
      </div>
      <PreferredCitySelect label="Ciudad" value={values.city} onChange={(city) => set('city', city)} error={errors.city} />
      <p className="text-xs text-text-muted">Tenés que ser mayor de 18 años para crear una cuenta.</p>
      <RegisterCommercialConsent
        emailText={consentEmail}
        loading={consentText.isLoading}
        emailChecked={consentChecked}
        onEmailChange={setConsentChecked}
        disabled={busy}
      />
      <LegalFlowAcceptanceBlock
        items={legal.data?.required ?? []}
        selectedVersionIds={legalIds}
        onChange={setLegalIds}
        disabled={busy || legal.isLoading}
        loading={legal.isLoading}
        error={legalError ?? (legal.isError ? LEGAL_SIGNUP_USER_MESSAGES.loadError : null)}
        configBlocked={Boolean(legal.data && !legal.data.canProceed)}
        missingRequiredDocuments={legal.data?.missingRequiredDocuments ?? []}
        fetchError={legal.isError}
        onRetryFetch={() => void legal.refetch()}
      />
      {formError ? <RegisterWizardErrorAlert message={formError} /> : null}
      <Button type="submit" className="w-full min-h-11" disabled={busy}>
        {busy ? 'Creando tu cuenta…' : 'Crear mi cuenta'}
      </Button>
    </form>
  );
}
