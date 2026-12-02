'use client';

import { useState } from 'react';
import { Button, Input, useToast } from '@/components';
import { describeStaffOperationError, type StaffOperationKind } from '@/lib/marketing/staffOperationErrors';
import { marketingStaffAllowedActions } from '@/lib/admin/marketing-staff-labels';
import {
  useReactivateMarketingStaff,
  useRemoveMarketingStaff,
  useRevokeMarketingStaff,
  useSetMarketingStaffPassword,
  useSuspendMarketingStaff,
  useUpdateMarketingStaff,
} from '@/lib/query/admin-marketing-staff';
import {
  MARKETING_STAFF_PASSWORD_MIN_LENGTH,
  resetMarketingStaffPasswordBodySchema,
  updateMarketingStaffBodySchema,
  type MarketingStaffSummary,
} from '@yo-te-invito/shared';

type Panel = null | 'edit' | 'password' | 'revoke' | 'delete';
const DELETE_CONFIRM_WORD = 'ELIMINAR';

type MarketingStaffRowActionsProps = {
  account: MarketingStaffSummary;
  onPasswordGenerated: (username: string | null, password: string) => void;
};

/** Actions of one staff account. The API enforces the same state rules; this only hides invalid options. */
export function MarketingStaffRowActions({ account, onPasswordGenerated }: MarketingStaffRowActionsProps) {
  const { addToast } = useToast();
  const allowed = marketingStaffAllowedActions(account.state);
  const who = account.username ?? `${account.firstName} ${account.lastName}`.trim();
  const [panel, setPanel] = useState<Panel>(null);
  const [firstName, setFirstName] = useState(account.firstName);
  const [lastName, setLastName] = useState(account.lastName);
  const [generate, setGenerate] = useState(true);
  const [password, setPassword] = useState('');
  const [reason, setReason] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const update = useUpdateMarketingStaff();
  const suspend = useSuspendMarketingStaff();
  const reactivate = useReactivateMarketingStaff();
  const revoke = useRevokeMarketingStaff();
  const setPasswordMutation = useSetMarketingStaffPassword();
  const remove = useRemoveMarketingStaff();
  const busy = [update, suspend, reactivate, revoke, setPasswordMutation, remove].some((m) => m.isPending);

  const close = () => {
    setPanel(null);
    setError(null);
    setPassword('');
    setReason('');
    setConfirmText('');
  };

  const run = async (action: () => Promise<unknown>, okMessage: string, kind: StaffOperationKind = 'other') => {
    setError(null);
    try {
      await action();
      addToast(okMessage, 'success');
      close();
    } catch (err) {
      setError(describeStaffOperationError(err, kind));
    }
  };

  const submitEdit = () => {
    const parsed = updateMarketingStaffBodySchema.safeParse({ firstName, lastName });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Datos inválidos');
    return run(() => update.mutateAsync({ userId: account.userId, body: parsed.data }), 'Datos actualizados');
  };

  const submitPassword = () => {
    const parsed = resetMarketingStaffPasswordBodySchema.safeParse(
      generate ? { generatePassword: true } : { password },
    );
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Datos inválidos');
    return run(async () => {
      const result = await setPasswordMutation.mutateAsync({ userId: account.userId, body: parsed.data });
      if (result.generatedPassword) onPasswordGenerated(result.username, result.generatedPassword);
    }, 'Contraseña actualizada y sesiones cerradas', 'password');
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1">
        {allowed.edit ? <Button size="xs" variant="outline" disabled={busy} aria-label={`Editar ${who}`} onClick={() => setPanel('edit')}>Editar</Button> : null}
        {allowed.setPassword ? <Button size="xs" variant="outline" disabled={busy} aria-label={`Contraseña de ${who}`} onClick={() => setPanel('password')}>Contraseña</Button> : null}
        {allowed.suspend ? (
          <Button size="xs" variant="outline" disabled={busy} aria-label={`Suspender ${who}`} onClick={() => run(() => suspend.mutateAsync(account.userId), 'Cuenta suspendida')}>
            Suspender
          </Button>
        ) : null}
        {allowed.reactivate ? (
          <Button size="xs" variant="outline" disabled={busy} aria-label={`Reactivar ${who}`} onClick={() => run(() => reactivate.mutateAsync(account.userId), 'Cuenta reactivada')}>
            Reactivar
          </Button>
        ) : null}
        {allowed.revoke ? <Button size="xs" variant="outline" disabled={busy} aria-label={`Revocar acceso de ${who}`} onClick={() => setPanel('revoke')}>Revocar</Button> : null}
        {allowed.remove ? <Button size="xs" variant="ghost" disabled={busy} aria-label={`Eliminar ${who}`} onClick={() => setPanel('delete')}>Eliminar</Button> : null}
      </div>

      {panel === 'edit' ? (
        <div className="space-y-2 rounded border border-border p-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <Input label="Nombre" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            <Input label="Apellido" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          </div>
          <p className="text-xs text-text-muted">El usuario y el tenant no se pueden modificar.</p>
          <PanelButtons busy={busy} onConfirm={submitEdit} onCancel={close} label="Guardar" />
        </div>
      ) : null}

      {panel === 'password' ? (
        <div className="space-y-2 rounded border border-border p-3">
          <label className="flex items-center gap-2 text-sm text-text">
            <input type="checkbox" checked={generate} onChange={(e) => setGenerate(e.target.checked)} />
            Generar una contraseña segura (se muestra una sola vez)
          </label>
          {!generate ? (
            <Input
              label={`Nueva contraseña (mínimo ${MARKETING_STAFF_PASSWORD_MIN_LENGTH} caracteres)`}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          ) : null}
          <p className="text-xs text-text-muted">Se cierran todas las sesiones activas de esta cuenta.</p>
          <PanelButtons busy={busy} onConfirm={submitPassword} onCancel={close} label="Aplicar" />
        </div>
      ) : null}

      {panel === 'revoke' ? (
        <div className="space-y-2 rounded border border-red-800/40 bg-red-900/10 p-3">
          <p className="text-sm text-text">
            La revocación es <strong>permanente</strong>: la cuenta no se podrá reactivar. No se convierte en
            usuario común y se cierran sus sesiones.
          </p>
          <Input label="Motivo (opcional)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} />
          <PanelButtons
            busy={busy}
            label="Revocar acceso"
            onCancel={close}
            onConfirm={() =>
              run(
                () => revoke.mutateAsync({ userId: account.userId, body: reason.trim() ? { reason: reason.trim() } : {} }),
                'Acceso revocado',
              )
            }
          />
        </div>
      ) : null}

      {panel === 'delete' ? (
        <div className="space-y-2 rounded border border-red-800/40 bg-red-900/10 p-3">
          <p className="text-sm text-text">
            Eliminación lógica y permanente: se invalida la contraseña, se cierran las sesiones y se libera el
            usuario. El historial y la auditoría se conservan.
          </p>
          <Input label={`Escribí ${DELETE_CONFIRM_WORD} para confirmar`} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />
          <PanelButtons
            busy={busy || confirmText.trim().toUpperCase() !== DELETE_CONFIRM_WORD}
            label="Eliminar cuenta"
            onCancel={close}
            onConfirm={() => run(() => remove.mutateAsync(account.userId), 'Cuenta eliminada')}
          />
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function PanelButtons({
  busy,
  label,
  onConfirm,
  onCancel,
}: {
  busy: boolean;
  label: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex gap-2">
      <Button size="sm" disabled={busy} onClick={onConfirm}>
        {label}
      </Button>
      <Button size="sm" variant="ghost" onClick={onCancel}>
        Cancelar
      </Button>
    </div>
  );
}
