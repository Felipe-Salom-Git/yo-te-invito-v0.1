'use client';

import Link from 'next/link';
import { Button, Card, CardContent, CardHeader, PageLoader, QueryError } from '@/components';
import { MARKETING_LOGOUT_HREF } from '@/lib/marketing/marketingNavConfig';

/** Neutral loader: shows nothing about the account while access is being verified. */
export function MarketingAccessLoader({ message = 'Verificando acceso…' }: { message?: string }) {
  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-md items-center justify-center px-4">
      <PageLoader message={message} />
    </div>
  );
}

type MarketingAccessScreenProps =
  | { kind: 'forbidden' | 'session-invalid'; isAdmin: boolean }
  | { kind: 'error'; onRetry: () => void; message: string };

/** Terminal states of the gate: they never redirect, so they cannot create redirect loops. */
export function MarketingAccessScreen(props: MarketingAccessScreenProps) {
  if (props.kind === 'error') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <QueryError message={props.message} onRetry={props.onRetry} />
      </div>
    );
  }

  const forbidden = props.kind === 'forbidden';
  return (
    <div className="mx-auto flex min-h-[50vh] w-full max-w-md items-center px-4 py-10">
      <Card className="w-full">
        <CardHeader>
          <h1 className="text-xl font-semibold text-text">
            {forbidden ? 'Sin acceso al portal de Marketing' : 'Tu sesión ya no es válida'}
          </h1>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-text-muted">
            {forbidden
              ? 'Tu cuenta no tiene un acceso vigente a esta área (puede estar suspendida, revocada o eliminada). Contactá a un administrador.'
              : 'El servidor rechazó la sesión. Cerrala e ingresá nuevamente.'}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={props.isAdmin ? '/logout' : MARKETING_LOGOUT_HREF}>
              <Button type="button">Cerrar sesión</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
