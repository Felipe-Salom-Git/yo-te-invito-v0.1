'use client';

import Link from 'next/link';
import type { AnalyticsEnvelope, CampaignsAnalytics, MarketingCampaignObjective, MarketingCampaignStatus } from '@yo-te-invito/shared';
import { COHORT_NOTE, SMTP_NOTE, campaignsLink } from '@/lib/marketing/analyticsView';
import { objectiveLabel, statusLabel } from '@/lib/marketing/campaignsView';
import { BarList, MetricCard, Panel, StatCard, Unavailable, WhenOk } from './AnalyticsBits';

const n = (v: number) => v.toLocaleString('es-AR');
const objLabel = (key: string) => (key === 'NONE' ? objectiveLabel(null) : objectiveLabel(key as MarketingCampaignObjective));

/**
 * Email campaigns of the period. Recipients (rows), retries and manual resends are different things and are never added together;
 * «accepted by SMTP» is not delivery; there are no opens, clicks or attribution. Each indicator opens the existing campaign list.
 */
export function CampaignsPanel({ env }: { env: AnalyticsEnvelope<CampaignsAnalytics> }) {
  const d = env.data;
  return (
    <div className="space-y-5">
      <p className="text-xs text-text-muted">{COHORT_NOTE}</p>
      <section aria-labelledby="cmp-cohort" className="space-y-3">
        <h2 id="cmp-cohort" className="text-base font-semibold text-text">Campañas creadas en el período</h2>
        <WhenOk ind={d.campaigns}>
          {(c) => (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard label="Campañas" metric={c.total} href={campaignsLink({})} />
                <StatCard label="Programadas" value={n(c.scheduled)} href={campaignsLink({ status: 'SCHEDULED' })} />
                <StatCard label="Completadas" value={n(c.completed)} href={campaignsLink({ status: 'COMPLETED' })} />
                <StatCard label="Parciales" value={n(c.partial)} href={campaignsLink({ status: 'PARTIAL' })} hint="Con destinatarios que no se pudieron procesar" />
                <StatCard label="Fallidas" value={n(c.failed)} href={campaignsLink({ status: 'FAILED' })} />
                <StatCard label="Canceladas" value={n(c.cancelled)} href={campaignsLink({ status: 'CANCELLED' })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard label="Destinatarios coincidentes" value={n(c.matching)} hint="Según los filtros al confirmar cada campaña" />
                <StatCard label="Elegibles" value={n(c.eligible)} />
                <StatCard label="Excluidos" value={n(c.excluded)} hint="Ver los motivos en «Consentimientos»" />
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                <Panel title="Por estado"><BarList items={c.byStatus.map((s) => ({ key: s.key, label: statusLabel(s.key as MarketingCampaignStatus), count: s.count, href: campaignsLink({ status: s.key }) }))} empty="Sin campañas en el período." /></Panel>
                <Panel title="Por objetivo comercial"><BarList items={c.byObjective.map((s) => ({ key: s.key, label: objLabel(s.key), count: s.count, href: campaignsLink({ objective: s.key }) }))} empty="Sin campañas en el período." /></Panel>
                <Panel title="Por responsable"><BarList items={c.byOwner.map((s) => ({ key: s.key, label: s.label, count: s.count }))} empty="Sin campañas en el período." /></Panel>
              </div>
              <Panel title="Últimas campañas del período">
                {c.latest.length === 0 ? <p className="text-sm text-text-muted">Sin campañas en el período.</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[32rem] text-left text-sm">
                      <thead className="text-xs uppercase tracking-wide text-text-muted"><tr><th className="py-1 pr-3">Campaña</th><th className="pr-3">Estado</th><th className="pr-3">Objetivo</th><th className="pr-3 text-right">Destinatarios</th><th className="text-right">Aceptados SMTP</th></tr></thead>
                      <tbody>
                        {c.latest.map((r) => (
                          <tr key={r.id} className="border-t border-border/50">
                            <td className="py-1.5 pr-3"><Link className="underline-offset-2 hover:underline" href={`/marketing/campanas/${encodeURIComponent(r.id)}`}>{r.name}</Link></td>
                            <td className="pr-3">{statusLabel(r.status as MarketingCampaignStatus)}</td>
                            <td className="pr-3">{objLabel(r.objective ?? 'NONE')}</td>
                            <td className="pr-3 text-right">{n(r.recipients)}</td>
                            <td className="text-right">{n(r.smtpAccepted)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </>
          )}
        </WhenOk>
      </section>

      <section aria-labelledby="cmp-delivery" className="space-y-3">
        <h2 id="cmp-delivery" className="text-base font-semibold text-text">Resultados de envío de esas campañas</h2>
        <p className="text-xs text-text-muted">{SMTP_NOTE}</p>
        <WhenOk ind={d.delivery}>
          {(v) => (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Destinatarios" value={n(v.recipients)} hint="Uno por campaña y contacto: el mismo contacto en dos campañas cuenta dos veces" />
              <StatCard label="Contactos únicos" value={v.uniqueContacts === null ? 'No calculable' : n(v.uniqueContacts)} hint="Personas distintas alcanzadas por las campañas" />
              <StatCard label="Aceptados por SMTP" value={n(v.smtpAccepted)} hint="No es entrega confirmada" />
              <StatCard label="Fallidos" value={n(v.failed)} />
              <StatCard label="Resultado incierto" value={n(v.uncertain)} hint="El servidor no confirmó ni rechazó" />
              <StatCard label="Omitidos / cancelados" value={`${n(v.skipped)} / ${n(v.cancelled)}`} hint="Dejaron de ser elegibles o se canceló la campaña" />
              <StatCard label="En espera" value={n(v.waiting)} hint="Pendientes o en proceso" />
              <StatCard label="Reintentos" value={n(v.retries)} hint="Intentos posteriores al primero; no son destinatarios nuevos" />
              <StatCard label="Reenvíos manuales" value={n(v.manualResends)} />
              <StatCard label="Bajas por el enlace" value={n(v.unsubscribed)} hint="De los destinatarios de estas campañas" />
            </div>
          )}
        </WhenOk>
        <Unavailable label="Entrega efectiva, aperturas y conversión" reason={d.unavailable.reason} />
      </section>
    </div>
  );
}
