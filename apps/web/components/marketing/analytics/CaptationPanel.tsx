'use client';

import type { AnalyticsEnvelope, CaptationAnalytics, ImportTotalsView } from '@yo-te-invito/shared';
import { LINKS, createdInPeriodLink } from '@/lib/marketing/analyticsView';
import { DECLARED_SOURCE_LABELS, sourceLabel } from '@/lib/marketing/contactsView';
import { BarList, IndicatorCard, MetricIndicatorCard, Panel, StatCard, Unavailable, WhenOk } from './AnalyticsBits';

const n = (v: number) => v.toLocaleString('es-AR');
const EXT = '/marketing/contactos?population=EXTERNAL';
const declaredLabel = (code: string): string => (DECLARED_SOURCE_LABELS as Record<string, string>)[code] ?? code;

const IMPORT_LINES: Array<[keyof ImportTotalsView, string]> = [
  ['imports', 'Importaciones'], ['totalRows', 'Filas procesadas'], ['created', 'Contactos creados'], ['matched', 'Ya existían'], ['duplicatesInFile', 'Duplicados en el archivo'],
  ['invalid', 'Filas inválidas'], ['conflicts', 'Conflictos'], ['suppressed', 'Suprimidos (no se importan)'], ['skipped', 'Omitidas'],
];

/** Captation and conversion. «Converted» only says that an external contact later got an account: nothing is attributed to a campaign. */
export function CaptationPanel({ env }: { env: AnalyticsEnvelope<CaptationAnalytics> }) {
  const { stock, events } = env.data;
  const cur = events.requestCohort.current;
  const prev = events.requestCohort.previous;
  return (
    <div className="space-y-5">
      <section aria-labelledby="cap-stock" className="space-y-3">
        <h2 id="cap-stock" className="text-base font-semibold text-text">Estado actual de los contactos externos</h2>
        <p className="text-xs text-text-muted">Foto de hoy, sin comparación. Externo: sin cuenta y con al menos una captura manual, importada o por suscripción pública.</p>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <IndicatorCard label="Contactos externos" ind={stock.totalExternal} href={EXT} />
          <IndicatorCard label="Con solicitud vigente" ind={stock.pendingConfirmation} href={`${EXT}&confirmation=PENDING`} hint="Esperan que el titular confirme" />
          <IndicatorCard label="Solicitud vencida" ind={stock.expiredRequests} href={`${EXT}&confirmation=EXPIRED`} hint="Sin solicitud vigente ni confirmación. No es una confirmación pendiente" />
          <IndicatorCard label="Confirmados por el titular" ind={stock.confirmedExternal} href={`${EXT}&confirmation=CONFIRMED`} hint="Doble opt-in completado" />
          <IndicatorCard label="Elegibles para Email" ind={stock.eligibleExternal} href={`${EXT}&eligibleEmail=true`} />
          <IndicatorCard label="Convertidos en usuarios" ind={stock.convertedToUsers} href={LINKS.converted} hint="Crearon una cuenta después de ser captados" />
        </div>
      </section>

      <section aria-labelledby="cap-events" className="space-y-3">
        <h2 id="cap-events" className="text-base font-semibold text-text">Durante el período</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricIndicatorCard label="Externos incorporados" ind={events.incorporated} href={createdInPeriodLink(env.period, 'EXTERNAL')} />
          <StatCard label="Solicitudes de confirmación" value={n(cur.requested)} hint={prev ? `Período anterior: ${n(prev.requested)}` : 'Creadas en el período'} />
          <StatCard label="Confirmadas" value={n(cur.confirmed)} hint="De las solicitudes creadas en el período" />
          <StatCard label="Vigentes" value={n(cur.live)} hint="Todavía pueden confirmarse" />
          <StatCard label="Vencidas o invalidadas" value={n(cur.lapsed)} hint="Ya no pueden confirmarse" />
          <StatCard label="Tasa de confirmación" value={cur.confirmationRate === null ? 'Sin solicitudes' : `${cur.confirmationRate.toLocaleString('es-AR')} %`} hint={`Confirmadas ÷ solicitudes creadas en el período${prev?.confirmationRate != null ? ` · antes: ${prev.confirmationRate.toLocaleString('es-AR')} %` : ''}`} />
        </div>
        <Panel title="Resultados de importaciones" note="Contadores de las importaciones realizadas en el período (nunca valores personales).">
          <WhenOk ind={events.imports}>
            {(v) => (
              <dl className="grid gap-x-8 sm:grid-cols-2 text-sm">
                {IMPORT_LINES.map(([key, label]) => (
                  <div key={key} className="flex justify-between border-b border-border/40 py-1">
                    <dt className="text-text-muted">{label}</dt>
                    <dd className="font-medium text-text">{n(v.current[key])}{v.previous ? <span className="ml-2 text-xs font-normal text-text-muted">(antes: {n(v.previous[key])})</span> : null}</dd>
                  </div>
                ))}
              </dl>
            )}
          </WhenOk>
        </Panel>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Canal de captación" note="Canal de la primera interacción de cada contacto externo.">
          <WhenOk ind={stock.byChannel}>{(rows) => <BarList items={rows.map((r) => ({ key: r.source, label: r.source === 'SIN_DATO' ? 'Sin dato' : sourceLabel(r.source), count: r.count }))} empty="Todavía no hay contactos externos." />}</WhenOk>
        </Panel>
        <Panel title="Fuente declarada" note="Declarada por quien cargó el contacto; un contacto puede figurar en más de una fuente.">
          <WhenOk ind={stock.byDeclaredSource}>{(rows) => <BarList items={rows.map((r) => ({ key: r.source, label: declaredLabel(r.source), count: r.count, href: `${EXT}&declaredSource=${encodeURIComponent(r.source)}` }))} empty="Sin fuentes declaradas todavía." />}</WhenOk>
        </Panel>
      </div>
      <Unavailable label="Conversión atribuida a campañas" reason={env.data.campaignAttribution.reason} />
    </div>
  );
}
