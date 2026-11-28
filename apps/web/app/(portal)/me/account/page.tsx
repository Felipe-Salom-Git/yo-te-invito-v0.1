'use client';

import { useEffect, useState } from 'react';
import { signOut } from 'next-auth/react';
import { useQuery } from '@tanstack/react-query';
import {
  PageContainer,
  SectionTitle,
  Button,
  Input,
  PageLoader,
  QueryError,
  useToast,
} from '@/components';
import { PreferredCitySelect } from '@/components/me/PreferredCitySelect';
import { MeAccountProfiles } from '@/components/me/MeAccountProfiles';
import { MeAccountAvatarSection } from '@/components/me/MeAccountAvatarSection';
import { MeAccountCommunicationsSection } from '@/components/me/MeAccountCommunicationsSection';
import { useMeAccount, usePatchMeAccount, useChangePassword } from '@/lib/query/me-portal';
import { useRepositories } from '@/repositories/context';
import { getErrorMessage } from '@/lib/errors';

export default function MeAccountPage() {
  const { addToast } = useToast();
  const repos = useRepositories();
  const { data: account, isLoading, isError, error, refetch } = useMeAccount();
  const patchAccount = usePatchMeAccount();
  const changePassword = useChangePassword();

  const { data: meUser, isLoading: meLoading } = useQuery({
    queryKey: ['me', 'profile'],
    queryFn: () => repos.users.getMe(''),
  });

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  useEffect(() => {
    if (account) {
      setFirstName(account.firstName);
      setLastName(account.lastName);
      setPhone(account.phone ?? '');
      setCity(account.city ?? '');
    }
  }, [account]);

  if (isLoading || meLoading) {
    return (
      <PageContainer>
        <PageLoader message="Cargando cuenta…" />
      </PageContainer>
    );
  }

  if (isError) {
    return (
      <PageContainer>
        <SectionTitle>Mi cuenta</SectionTitle>
        <QueryError
          className="mt-6"
          message={getErrorMessage(error)}
          onRetry={() => void refetch()}
        />
      </PageContainer>
    );
  }

  const saveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    patchAccount.mutate(
      {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim() || null,
        city: city.trim() || null,
      },
      {
        onSuccess: () => addToast('Perfil actualizado', 'success'),
        onError: (err) => addToast(getErrorMessage(err), 'error'),
      },
    );
  };

  const savePassword = (e: React.FormEvent) => {
    e.preventDefault();
    changePassword.mutate(
      { currentPassword, newPassword },
      {
        onSuccess: () => {
          addToast(
            'Contraseña actualizada. Iniciá sesión nuevamente con tu nueva contraseña.',
            'success',
          );
          setCurrentPassword('');
          setNewPassword('');
          const { notifyWebExplicitLogout } = await import('@/lib/auth/clientRefreshCoordinator');
          notifyWebExplicitLogout();
          void signOut({ callbackUrl: '/login' });
        },
        onError: (err) => addToast(getErrorMessage(err), 'error'),
      },
    );
  };

  return (
    <PageContainer>
      <SectionTitle>Mi cuenta</SectionTitle>
      {account?.email ? (
        <p className="mt-1 text-sm text-text-muted">{account.email}</p>
      ) : null}

      {account ? (
        <div className="mt-8">
          <MeAccountAvatarSection
            accountId={account.id}
            displayName={
              `${account.firstName} ${account.lastName}`.trim() || account.email || 'Usuario'
            }
            avatarUrl={account.avatarUrl}
          />
        </div>
      ) : null}

      <form onSubmit={saveProfile} className="mt-10 max-w-md space-y-4">
        <h3 className="font-medium text-text">Datos personales</h3>
        <Input label="Nombre" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
        <Input label="Apellido" value={lastName} onChange={(e) => setLastName(e.target.value)} />
        <Input label="Teléfono" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <PreferredCitySelect label="Ciudad" value={city} onChange={setCity} />
        <Button type="submit" disabled={patchAccount.isPending}>
          {patchAccount.isPending ? 'Guardando…' : 'Guardar perfil'}
        </Button>
      </form>

      <form onSubmit={savePassword} className="mt-10 max-w-md space-y-4">
        <h3 className="font-medium text-text">Cambiar contraseña</h3>
        <Input
          label="Contraseña actual"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
        />
        <Input
          label="Nueva contraseña"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
        />
        <Button type="submit" disabled={changePassword.isPending}>
          {changePassword.isPending ? 'Guardando…' : 'Actualizar contraseña'}
        </Button>
      </form>

      <MeAccountCommunicationsSection />

      <MeAccountProfiles profiles={meUser?.availableProfiles} />
    </PageContainer>
  );
}
