'use client';

import { useEffect, useState, Suspense } from 'react';
import { signIn, getSession, useSession } from 'next-auth/react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AUTH_LOGIN_USER_MESSAGES } from '@yo-te-invito/shared';
import type { Role } from '@yo-te-invito/shared';
import { Button, Input, Card, CardHeader, CardContent } from '@/components';
import { Logo } from '@/components/brand/Logo';
import { resolvePostLoginHref } from '@/lib/navigation/rolePortalHome';
import { isMarketingPortalRole } from '@/lib/marketing/portalGate';

/**
 * M1-S3 — Independent sign-in for internal Marketing staff (D-MKT-8).
 * Identifies the account by its own USERNAME (no email) and a password managed only by an administrator.
 * Personal consumer accounts keep using `/login` with their email; there is no Google, signup or recovery here.
 * Acceso independiente del staff interno: usuario propio y contraseña gestionada solo por un administrador.
 */
function MarketingLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams?.get('callbackUrl');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { data: current, status } = useSession();
  const currentRole = (current?.user as { role?: Role } | undefined)?.role;

  // A staff/admin session already exists: go to the portal. The portal gate never sends users back here
  // while they are authenticated (denials are terminal screens), so this cannot loop.
  useEffect(() => {
    if (status === 'authenticated' && isMarketingPortalRole(currentRole)) {
      router.replace(resolvePostLoginHref({ callbackUrl, email: current?.user?.email ?? null, role: currentRole }));
    }
  }, [status, currentRole, callbackUrl, current?.user?.email, router]);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const formData = new FormData(e.currentTarget);
    const username = ((formData.get('username') as string) ?? '').trim().toLowerCase();
    const password = (formData.get('password') as string) ?? '';

    if (!username || username.includes('@')) {
      setError('Ingresá tu usuario interno (no un email). Las cuentas personales ingresan desde /login.');
      return;
    }

    setPending(true);
    try {
      const res = await signIn('credentials', { email: username, password, redirect: false });
      if (res?.error) {
        setError(
          res.error === 'ACCOUNT_INACTIVE'
            ? 'Tu cuenta se encuentra suspendida o inactiva.'
            : AUTH_LOGIN_USER_MESSAGES.invalidCredentials,
        );
        return;
      }
      const session = await getSession();
      const role = (session?.user as { role?: Role } | undefined)?.role;
      if (!session || !role) {
        setError('No se pudo iniciar la sesión. Intentá nuevamente.');
        return;
      }
      // M8 (H-31): `router.push` + `router.refresh()` right after `signIn(redirect:false)` left the staff on this page (the client navigation never
      // committed; a manual push or a reload worked). A full navigation guarantees the new session cookie is read by the portal gate.
      window.location.assign(resolvePostLoginHref({ callbackUrl, email: session?.user?.email ?? null, role }));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-8 p-8">
      <Logo variant="auth" showText />
      <Card className="w-full max-w-md">
        <CardHeader>
          <h1 className="text-xl font-semibold text-text">Acceso interno de Marketing</h1>
          <p className="text-sm text-text-muted">
            Ingresá con el usuario y la contraseña que te asignó un administrador.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Input label="Usuario" name="username" autoComplete="username" required />
            <Input label="Contraseña" name="password" type="password" autoComplete="current-password" required />
            {error ? (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? 'Ingresando…' : 'Ingresar'}
            </Button>
          </form>
          <p className="mt-4 text-xs text-text-muted">
            ¿Olvidaste tu contraseña? Solo un administrador puede restablecerla.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function MarketingLoginPage() {
  return (
    <Suspense fallback={null}>
      <MarketingLoginForm />
    </Suspense>
  );
}
