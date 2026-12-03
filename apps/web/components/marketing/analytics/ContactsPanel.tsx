'use client';

import type { AnalyticsEnvelope, ContactsAnalytics } from '@yo-te-invito/shared';
import { LINKS, createdInPeriodLink } from '@/lib/marketing/analyticsView';
import { sourceLabel } from '@/lib/marketing/contactsView';
import { BarList, IndicatorCard, LineChart, MetricCard, MetricIndicatorCard, Panel, StatCard, Unavailable, WhenOk } from './AnalyticsBits';

const n = (v: number) => v.toLocaleString('es-AR');

/** Contacts: the stock (state now, no comparison) and the events of the period (comparable). */
export function ContactsPanel({ env }: { env: AnalyticsEnvelope<ContactsAnalytics> }) {
  const { stock, events } = env.data;
  const period = env.period;
  return (
    <div className="space-y-5">
      <section aria-labelledby="contacts-stock" className="space-y-3">
        <h2 id="contacts-stock" className="text-base font-semibold text-text">Estado actual de la base</h2>
        <p className="text-xs text-text-muted">Foto de hoy: no depende del período ni se compara. «Contactos» son los de la base, <strong>no el total de usuarios de la plataforma</strong>.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Contactos" value={n(stock.total)} href={LINKS.contacts} />
          <StatCard label="Con cuenta vinculada" value={n(stock.registered)} href={LINKS.registered} hint="Usuarios registrados vinculados a un contacto" />
          <IndicatorCard label="Contactos externos" ind={stock.external} href={LINKS.external} hint="Sin cuenta y captados por carga, importación o suscripción" />
          <IndicatorCard label="Elegibles para Email" ind={stock.eligibleEmail} href={LINKS.eligible} hint="Consentimiento vigente, identidad verificada y mayores de 18" />
          <IndicatorCard label="No elegibles para Email" ind={stock.notEligibleEmail} hint="Total menos elegibles" />
        </div>
        <Unavailable label="Contactos activos" reason={stock.activeContacts.reason} />
      </section>

      <section aria-labelledby="contacts-events" className="space-y-3">
        <h2 id="contacts-events" className="text-base font-semibold text-text">Durante el período</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Nuevos contactos" metric={events.newContacts} href={createdInPeriodLink(period)} hint="Altas en la base" />
          <MetricCard label="Nuevos registros" metric={events.newRegistrations} hint="Cuentas vinculadas a un contacto en el período" />
          <MetricIndicatorCard label="Externos convertidos en usuarios" ind={events.convertedExternal} href={LINKS.converted} hint="Crearon una cuenta tras ser captados. No se atribuye a ninguna campaña" />
        </div>
        <Panel title="Evolución de altas" note={`Altas por ${period.granularity === 'DAY' ? 'día' : period.granularity === 'WEEK' ? 'semana (desde el lunes)' : 'mes'}.`}>
          <WhenOk ind={events.newContactsSeries}>{(series) => <LineChart series={series} label="Nuevos contactos" />}</WhenOk>
        </Panel>
      </section>

      <Panel title="Origen de los contactos" note="Fuente de la primera interacción de cada contacto (cada contacto figura una sola vez). «Sin dato»: sin interacciones registradas; no se infiere.">
        <WhenOk ind={stock.bySource}>{(rows) => <BarList items={rows.map((r) => ({ key: r.source ?? 'none', label: sourceLabel(r.source), count: r.count }))} empty="Todavía no hay contactos." />}</WhenOk>
      </Panel>
    </div>
  );
}
