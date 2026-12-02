'use client';

import Link from 'next/link';
import { PageContainer, SectionTitle, Badge, EmptyState } from '@/components';
import { useAdminCampaignsList } from '@/lib/query/admin-campaigns';
import {
  CAMPAIGN_AUDIENCE_LABEL,
  CAMPAIGN_CHANNEL_LABEL,
  CAMPAIGN_CONTENT_TYPE_LABEL,
  CAMPAIGN_STATUS_LABEL,
} from '@/lib/admin/campaign-labels';

/**
 * M5.1-S5 (D-MKT-41, D-MKT-53) — HISTORY of the legacy admin campaigns (read only). There is no create / send / cancel here: the new
 * campaigns are managed by the Marketing team in /marketing; ADMIN supervises them there (read, results, stop).
 * Historial de campañas del motor anterior (solo lectura).
 */
export default function AdminCampanasPage() {
  const { data, isLoading, isError } = useAdminCampaignsList();

  return (
    <PageContainer>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <SectionTitle>Historial de campañas</SectionTitle>
          <p className="mt-2 max-w-xl text-sm text-text-muted">
            Campañas del sistema anterior, solo para consulta. Las campañas nuevas las gestiona el equipo de Marketing desde su portal; desde allí
            podés supervisarlas, ver sus resultados y detener las que estén programadas o en curso.
          </p>
        </div>
        <Link href="/marketing/campanas" className="rounded border border-border px-4 py-2 text-sm hover:bg-bg-muted">
          Supervisar campañas en Marketing
        </Link>
      </div>

      {isLoading ? (
        <p className="mt-6 text-text-muted">Cargando…</p>
      ) : isError ? (
        <p className="mt-6 text-sm text-red-400">No se pudieron cargar las campañas.</p>
      ) : !data?.data.length ? (
        <EmptyState className="mt-8" title="No hay campañas en el historial" description="Las campañas nuevas se ven desde el portal Marketing." />
      ) : (
        <ul className="mt-6 space-y-3">
          {data.data.map((row) => (
            <li key={row.id}>
              <Link
                href={`/admin/campanas/${row.id}`}
                className="block rounded-lg border border-border bg-bg-muted p-4 hover:border-accent"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-text">{row.subject}</span>
                  <Badge>{CAMPAIGN_STATUS_LABEL[row.status] ?? row.status}</Badge>
                  <Badge>{CAMPAIGN_CHANNEL_LABEL[row.channel] ?? row.channel}</Badge>
                </div>
                <p className="mt-1 text-sm text-text-muted">
                  {CAMPAIGN_CONTENT_TYPE_LABEL[row.contentType] ?? row.contentType} ·{' '}
                  {CAMPAIGN_AUDIENCE_LABEL[row.audienceKind] ?? row.audienceKind}
                  {row.status !== 'DRAFT' ? ` · enviados ${row.sentCount} / cola ${row.queuedCount}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageContainer>
  );
}
