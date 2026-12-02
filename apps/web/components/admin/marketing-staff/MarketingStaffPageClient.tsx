'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { PageContainer, SectionTitle, QueryError, EmptyState, Button, Input, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import {
  MARKETING_STAFF_STATE_BADGE,
  MARKETING_STAFF_STATE_FILTER_OPTIONS,
  MARKETING_STAFF_STATE_LABELS,
} from '@/lib/admin/marketing-staff-labels';
import { useAdminMarketingStaffList } from '@/lib/query/admin-marketing-staff';
import { marketingStaffAccessStateSchema, type MarketingStaffAccessState } from '@yo-te-invito/shared';
import { MarketingStaffCreateForm } from './MarketingStaffCreateForm';
import { MarketingStaffCredentialNotice } from './MarketingStaffCredentialNotice';
import { MarketingStaffRowActions } from './MarketingStaffRowActions';

type Credential = { username: string | null; password: string };
const PAGE_SIZE = 20;

/** ADMIN section: internal Marketing staff accounts (independent from personal consumer accounts). */
export function MarketingStaffPageClient() {
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [credential, setCredential] = useState<Credential | null>(null);

  const query = useMemo(() => {
    const parsedState = marketingStaffAccessStateSchema.safeParse(state);
    return {
      page,
      limit: PAGE_SIZE,
      ...(q.trim() ? { q: q.trim() } : {}),
      ...(parsedState.success ? { state: parsedState.data as MarketingStaffAccessState } : {}),
    };
  }, [q, state, page]);
  const list = useAdminMarketingStaffList(query);
  const items = list.data?.items ?? [];
  const pagination = list.data?.pagination;

  return (
    <PageContainer>
      <Link href="/admin" className="mb-4 inline-block text-sm text-text-muted hover:text-text">
        ← Administración
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>Staff Marketing</SectionTitle>
          <p className="mt-1 max-w-2xl text-sm text-text-muted">
            Cuentas internas de Yo Te Invito, separadas de las cuentas personales. Ingresan con un usuario
            propio en <span className="font-mono">/marketing/login</span>, no pueden cambiar su contraseña ni
            usar funciones de consumidor. Solo los administradores las gestionan.
          </p>
        </div>
        {!creating ? <Button onClick={() => setCreating(true)}>Nueva cuenta</Button> : null}
      </div>

      <div className="mt-4 space-y-3">
        {credential ? (
          <MarketingStaffCredentialNotice
            username={credential.username}
            password={credential.password}
            onDismiss={() => setCredential(null)}
          />
        ) : null}
        {creating ? (
          <MarketingStaffCreateForm
            onCancel={() => setCreating(false)}
            onCreated={(created) => {
              setCreating(false);
              if (created.generatedPassword) {
                setCredential({ username: created.username, password: created.generatedPassword });
              }
            }}
          />
        ) : null}
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <Input
          label="Buscar"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Usuario, nombre o apellido"
        />
        <Select
          label="Estado"
          value={state}
          onChange={(e) => {
            setState(e.target.value);
            setPage(1);
          }}
          options={MARKETING_STAFF_STATE_FILTER_OPTIONS}
        />
      </div>

      {list.isError ? (
        <QueryError className="mt-6" message={getErrorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : null}

      <div className="mt-6 space-y-3">
        {list.isLoading ? (
          <div className="h-24 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" aria-busy="true" />
        ) : !list.isError && items.length === 0 ? (
          <EmptyState title="Sin cuentas" description="No hay cuentas de staff para estos filtros." />
        ) : (
          items.map((account) => (
            <article key={account.accountId} className="space-y-2 rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-text">
                    {account.firstName} {account.lastName}
                  </p>
                  <p className="font-mono text-sm text-text-muted">{account.username ?? '(usuario liberado)'}</p>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-xs font-medium ${MARKETING_STAFF_STATE_BADGE[account.state]}`}
                >
                  {MARKETING_STAFF_STATE_LABELS[account.state]}
                </span>
              </div>
              <p className="text-xs text-text-muted">
                Habilitada por un administrador el {new Date(account.adminEnabledAt).toLocaleDateString('es-AR')}
                {account.accessRevokedAt
                  ? ` · Revocada el ${new Date(account.accessRevokedAt).toLocaleDateString('es-AR')}${
                      account.accessRevokedReason ? ` (${account.accessRevokedReason})` : ''
                    }`
                  : ''}
              </p>
              <MarketingStaffRowActions
                account={account}
                onPasswordGenerated={(username, password) => setCredential({ username, password })}
              />
            </article>
          ))
        )}
      </div>

      {pagination && pagination.totalPages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm text-text-muted">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Anterior
          </Button>
          <span>
            Página {pagination.page} de {pagination.totalPages} · {pagination.total} cuenta(s)
          </span>
          <Button size="sm" variant="outline" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
            Siguiente
          </Button>
        </div>
      ) : null}
    </PageContainer>
  );
}
