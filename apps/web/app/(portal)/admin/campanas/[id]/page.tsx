'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PageContainer, SectionTitle, Badge } from '@/components';
import { useAdminCampaign, useAdminCampaignDeliveries } from '@/lib/query/admin-campaigns';
import {
  CAMPAIGN_AUDIENCE_LABEL,
  CAMPAIGN_CHANNEL_LABEL,
  CAMPAIGN_CONTENT_TYPE_LABEL,
  CAMPAIGN_DELIVERY_STATUS_LABEL,
  CAMPAIGN_STATUS_LABEL,
} from '@/lib/admin/campaign-labels';

/**
 * M5.1-S5 (D-MKT-41, D-MKT-53) — Read-only detail of a legacy admin campaign: content, real counters and deliveries. The actions
 * (send, cancel, archive, delete) were retired together with the authoring screen. Detalle histórico, solo lectura.
 */
export default function AdminCampanaDetallePage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const campaign = useAdminCampaign(id);
  const deliveries = useAdminCampaignDeliveries(id);
  const row = campaign.data;

  if (campaign.isLoading) {
    return (
      <PageContainer>
        <p className="text-text-muted">Cargando…</p>
      </PageContainer>
    );
  }
  if (!row) {
    return (
      <PageContainer>
        <p className="text-text-muted">Campaña no encontrada.</p>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <Link href="/admin/campanas" className="mb-4 inline-block text-sm text-text-muted hover:text-text">
        ← Historial de campañas
      </Link>
      <div>
        <SectionTitle>{row.subject}</SectionTitle>
        <div className="mt-2 flex flex-wrap gap-2">
          <Badge>{CAMPAIGN_STATUS_LABEL[row.status] ?? row.status}</Badge>
          <Badge>{CAMPAIGN_CHANNEL_LABEL[row.channel] ?? row.channel}</Badge>
        </div>
      </div>
      <p className="mt-4 rounded border border-border bg-bg-muted/40 p-3 text-sm text-text-muted" role="note">
        Registro histórico del sistema anterior (solo lectura). Las campañas nuevas se gestionan desde el portal Marketing.
      </p>

      <section className="mt-6 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-border p-4 text-sm">
          <p>Contenido: {CAMPAIGN_CONTENT_TYPE_LABEL[row.contentType] ?? row.contentType}</p>
          <p className="mt-1">Recurso: {row.contentSnapshot?.title ?? row.contentId}</p>
          {row.contentSnapshot?.benefit && <p className="mt-1">Beneficio: {row.contentSnapshot.benefit}</p>}
          <p className="mt-1">Audiencia: {CAMPAIGN_AUDIENCE_LABEL[row.audienceKind] ?? row.audienceKind}</p>
        </div>
        <div className="rounded-lg border border-border p-4 text-sm">
          <p className="font-medium">{row.headline}</p>
          <p className="mt-2 whitespace-pre-wrap text-text-muted">{row.body}</p>
          <p className="mt-2">Botón: {row.ctaLabel}</p>
          <p className="mt-3 text-xs text-text-muted">
            Métricas reales: cola {row.queuedCount} · enviados al SMTP {row.sentCount} · omitidos {row.skippedCount} · fallidos {row.failedCount}. No hay opens ni delivered.
          </p>
        </div>
      </section>

      <section className="mt-8">
        <h2 className="text-base font-semibold">Entregas (paginadas)</h2>
        {deliveries.isLoading ? (
          <p className="mt-2 text-sm text-text-muted">Cargando…</p>
        ) : !deliveries.data?.data.length ? (
          <p className="mt-2 text-sm text-text-muted">Todavía no hay entregas.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-sm">
              <thead>
                <tr className="text-text-muted">
                  <th className="py-1">Estado</th>
                  <th className="py-1">Destino</th>
                  <th className="py-1">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {deliveries.data.data.map((d) => (
                  <tr key={d.id} className="border-t border-border">
                    <td className="py-2">{CAMPAIGN_DELIVERY_STATUS_LABEL[d.status] ?? d.status}</td>
                    <td className="py-2">{d.targetHint ?? '—'}</td>
                    <td className="py-2 text-text-muted">{d.skipReason ?? d.errorCode ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-text-muted">Total {deliveries.data.total}</p>
          </div>
        )}
      </section>
    </PageContainer>
  );
}
