'use client';

import type { AnalyticsEnvelope, ConsentsAnalytics } from '@yo-te-invito/shared';
import { LEDGER_NOTE, consentLink, exclusionReasonLabel } from '@/lib/marketing/analyticsView';
import { BarList, IndicatorCard, LineChart, MetricCard, Panel, Unavailable, WhenOk } from './AnalyticsBits';

const CHANNELS: Record<string, string> = { EMAIL: 'Email', WHATSAPP: 'WhatsApp' };

/** Consents: the ledger is the source of truth and this screen only reads it. Nobody revoked or suppressed is ever shown as eligible. */
export function ConsentsPanel({ env }: { env: AnalyticsEnvelope<ConsentsAnalytics> }) {
  const d = env.data;
  return (
    <div className="space-y-5">
      <p className="text-xs text-text-muted">{LEDGER_NOTE}</p>
      <section aria-labelledby="con-stock" className="space-y-3">
        <h2 id="con-stock" className="text-base font-semibold text-text">Estado actual (Email)</h2>
        <p className="text-xs text-text-muted">Foto de hoy, con los mismos filtros de la base de contactos. No depende del período.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <IndicatorCard label="Consentimiento vigente" ind={d.stock.granted} href={consentLink('GRANTED')} hint="Otorgado y no revocado ni suprimido" />
          <IndicatorCard label="Revocados" ind={d.stock.revoked} href={consentLink('REVOKED')} />
          <IndicatorCard label="Suprimidos" ind={d.stock.suppressed} href={consentLink('SUPPRESSED')} hint="Supresión vigente: no se les escribe" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Unavailable label="WhatsApp" reason={d.stock.whatsapp.reason} />
          <Unavailable label="Evolución histórica del estado" reason={d.stockHistory.reason} />
        </div>
      </section>

      <section aria-labelledby="con-events" className="space-y-3">
        <h2 id="con-events" className="text-base font-semibold text-text">Eventos del libro durante el período (Email)</h2>
        <WhenOk ind={d.events}>
          {(e) => (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard label="Otorgamientos" metric={e.granted} hint="Consentimientos otorgados" />
                <MetricCard label="Confirmaciones por doble opt-in" metric={e.doubleOptInConfirmed} hint="Otorgados confirmando el correo" />
                <MetricCard label="Revocaciones" metric={e.revoked} />
                <MetricCard label="Supresiones" metric={e.suppressed} />
                <MetricCard label="Supresiones levantadas" metric={e.suppressionLifted} />
                <MetricCard label="Solicitudes de consentimiento" metric={e.requested} hint="Una solicitud no es un otorgamiento" />
              </div>
              <Panel title="Otorgamientos y revocaciones" note="Cantidad de eventos por intervalo, en la misma escala.">
                <LineChart series={e.grantedSeries} label="Otorgamientos" series2={e.revokedSeries} label2="Revocaciones" />
              </Panel>
              <div className="grid gap-4 lg:grid-cols-2">
                <Panel title="Otorgamientos por canal"><BarList items={e.byChannel.map((c) => ({ key: c.key, label: CHANNELS[c.key] ?? c.label, count: c.count }))} /></Panel>
                <Panel title="Quién revocó" note="Quién registró la revocación en el libro.">
                  <BarList items={e.revokedByActor.map((c) => ({ key: c.key, label: c.label, count: c.count }))} empty="Sin revocaciones en el período." />
                </Panel>
              </div>
            </>
          )}
        </WhenOk>
      </section>

      <Panel title="Motivos de exclusión de destinatarios" note="Suma de los motivos por los que las campañas creadas en el período dejaron fuera a contactos coincidentes.">
        <WhenOk ind={d.exclusionReasons}>{(rows) => <BarList items={rows.map((r) => ({ key: r.key, label: exclusionReasonLabel(r.key), count: r.count }))} empty="Ninguna campaña del período excluyó contactos." />}</WhenOk>
      </Panel>
    </div>
  );
}
