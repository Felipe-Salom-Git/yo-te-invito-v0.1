'use client';

import { useState } from 'react';
import { Button } from '@/components';

type MarketingStaffCredentialNoticeProps = {
  username: string | null;
  password: string;
  onDismiss: () => void;
};

/**
 * One-time display of a server-generated password. It lives only in component state (never in the query
 * cache, local storage or the URL) and disappears when dismissed.
 * Muestra una sola vez la contraseña generada; solo vive en el estado del componente.
 */
export function MarketingStaffCredentialNotice({
  username,
  password,
  onDismiss,
}: MarketingStaffCredentialNoticeProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="group"
      aria-label="Contraseña generada, se muestra una sola vez"
      className="space-y-2 rounded-lg border border-amber-700/50 bg-amber-900/15 p-4 text-sm text-text"
    >
      <p className="font-semibold">Contraseña generada — se muestra una sola vez</p>
      <p className="text-text-muted">
        Cuenta <span className="font-mono text-text">{username ?? '—'}</span>. Entregala por un canal
        seguro: no se puede volver a ver ni recuperar. Para cambiarla, generá o definí una nueva.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="select-all rounded border border-border bg-bg px-2 py-1 font-mono text-text">
          {password}
        </code>
        <Button type="button" size="xs" variant="outline" onClick={copy} aria-label="Copiar la contraseña generada">
          {copied ? 'Copiada' : 'Copiar'}
        </Button>
        <span className="sr-only" role="status">
          {copied ? 'Contraseña copiada' : ''}
        </span>
        <Button type="button" size="xs" variant="secondary" onClick={onDismiss}>
          Ya la guardé, ocultar
        </Button>
      </div>
    </div>
  );
}
