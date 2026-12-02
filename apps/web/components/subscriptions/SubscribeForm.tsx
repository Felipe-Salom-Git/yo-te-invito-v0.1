'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, CardContent, CardHeader } from '@/components';
import { Logo } from '@/components/brand/Logo';
import { isPlausibleEmail, SUBSCRIBE_RECEIVED_MESSAGE } from '@/lib/subscriptions/subscriptionFlow';
import { useRepositories } from '@/repositories/context';

/**
 * M5.2-S3 — Minimal public subscription form (D-MKT-60/61): e-mail, optional first name and an EXPLICIT request. It is not a form
 * builder. Submitting only ASKS for a confirmation e-mail; nothing is enabled until the person confirms there. The answer is always the
 * same, so the page cannot be used to find out which addresses are known.
 */
export function SubscribeForm() {
  const repos = useRepositories();
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!isPlausibleEmail(email)) return setError('Ingresá un email válido.');
    if (!asked) return setError('Marcá la casilla para pedir la suscripción.');
    setBusy(true);
    try {
      await repos.subscriptions.requestSubscription({ email: email.trim(), firstName: firstName.trim() || undefined, requestConfirmation: true });
      setDone(true);
    } catch {
      setError('No pudimos procesar tu solicitud ahora. Probá de nuevo en unos minutos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-8 p-8">
      <Logo variant="auth" showText />
      <Card className="w-full max-w-md">
        <CardHeader>
          <h1 className="text-xl font-semibold text-text">Recibí novedades de Yo Te Invito</h1>
        </CardHeader>
        <CardContent className="space-y-4">
          {done ? (
            <p role="status" className="text-text">
              {SUBSCRIBE_RECEIVED_MESSAGE}
            </p>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <p className="text-sm text-text-muted">
                Pedí recibir novedades y promociones por email. Te vamos a mandar un mensaje para que confirmes; sin esa confirmación no te escribimos.
              </p>
              <label className="block text-sm text-text">
                Email
                <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-text" required />
              </label>
              <label className="block text-sm text-text">
                Nombre (opcional)
                <input type="text" autoComplete="given-name" maxLength={100} value={firstName} onChange={(e) => setFirstName(e.target.value)} className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-text" />
              </label>
              <label className="flex items-start gap-2 text-sm text-text">
                <input type="checkbox" checked={asked} onChange={(e) => setAsked(e.target.checked)} className="mt-1" />
                <span>
                  Quiero recibir novedades y promociones de Yo Te Invito por email. Podés leer cómo tratamos tus datos en la{' '}
                  <Link href="/legal/privacidad" className="underline">
                    Política de Privacidad
                  </Link>
                  .
                </span>
              </label>
              {error ? (
                <p role="alert" className="text-sm text-error">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Enviando…' : 'Pedir mi suscripción'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
