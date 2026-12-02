'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, Card, CardContent, CardHeader } from '@/components';
import { Logo } from '@/components/brand/Logo';
import { BIRTH_DATE_MESSAGES, birthDateProblem, describeConfirmation, readTokenFromHash } from '@/lib/subscriptions/subscriptionFlow';
import { useRepositories } from '@/repositories/context';

type Text = { textVersionId: string; version: number; text: string };
type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'ready'; text: Text }
  | { kind: 'done'; message: string }
  | { kind: 'error' };

/**
 * M5.2-S3 — Confirmation page of the double opt-in. Opening the link (a GET) only SHOWS the text: nothing is confirmed until the person
 * types their birth date, ticks the acceptance and presses the button (POST). The token comes from the URL fragment, is removed from the
 * address bar at once and lives only in memory; it is never put in a query string, a log or storage.
 */
export function ConfirmSubscription() {
  const repos = useRepositories();
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [birthDate, setBirthDate] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const t = readTokenFromHash(window.location.hash);
    // Out of the URL bar and the history immediately.
    window.history.replaceState(null, '', window.location.pathname);
    if (!t) {
      setState({ kind: 'invalid' });
      return;
    }
    setToken(t);
    repos.subscriptions
      .previewConfirmation({ token: t })
      .then((res) => setState(res.valid ? { kind: 'ready', text: res.text } : { kind: 'invalid' }))
      .catch(() => setState({ kind: 'error' }));
  }, [repos]);

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready' || !token) return;
    const problem = birthDateProblem(birthDate);
    if (problem) return setMessage(BIRTH_DATE_MESSAGES[problem]);
    if (!accepted) return setMessage('Marcá la casilla para aceptar.');
    setBusy(true);
    setMessage(null);
    try {
      const outcome = describeConfirmation(await repos.subscriptions.confirm({ token, textVersionId: state.text.textVersionId, birthDate, accept: true }));
      if (outcome.kind === 'DONE') setState({ kind: 'done', message: outcome.message });
      else if (outcome.kind === 'TEXT_CHANGED') {
        setAccepted(false);
        setState({ kind: 'ready', text: { textVersionId: outcome.textVersionId, version: outcome.version, text: outcome.text } });
        setMessage(outcome.message);
      } else setState({ kind: 'done', message: outcome.message });
    } catch {
      setMessage('No pudimos completar la operación ahora. Probá de nuevo en unos minutos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-8 p-8">
      <Logo variant="auth" showText />
      <Card className="w-full max-w-md">
        <CardHeader>
          <h1 className="text-xl font-semibold text-text">Confirmá tu suscripción</h1>
        </CardHeader>
        <CardContent className="space-y-4">
          {state.kind === 'loading' ? <p className="text-text-muted">Cargando…</p> : null}
          {state.kind === 'invalid' ? <p className="text-text">Este enlace no es válido o ya no está vigente. Si querés suscribirte, podés pedirlo de nuevo.</p> : null}
          {state.kind === 'error' ? <p className="text-text">No pudimos cargar la página ahora. Probá de nuevo en unos minutos.</p> : null}
          {state.kind === 'done' ? <p role="status" className="text-text">{state.message}</p> : null}
          {state.kind === 'ready' ? (
            <form onSubmit={confirm} className="space-y-4" noValidate>
              <blockquote className="rounded-md border border-border bg-surface p-3 text-sm text-text">{state.text.text}</blockquote>
              <label className="block text-sm text-text">
                Fecha de nacimiento
                <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} autoComplete="bday" className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-text" required />
              </label>
              <p className="text-xs text-text-muted">Pedimos la fecha para comprobar que sos mayor de 18 años. Es una declaración tuya.</p>
              <label className="flex items-start gap-2 text-sm text-text">
                <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1" />
                <span>Leí el texto y acepto recibir novedades y promociones de Yo Te Invito por email.</span>
              </label>
              {message ? <p role="alert" className="text-sm text-error">{message}</p> : null}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Confirmando…' : 'Confirmar mi suscripción'}
              </Button>
              <p className="text-xs text-text-muted">
                Más información en la{' '}
                <Link href="/legal/privacidad" className="underline">
                  Política de Privacidad
                </Link>
                .
              </p>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
