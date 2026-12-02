'use client';

import Link from 'next/link';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import type { Indicator } from '@yo-te-invito/shared';
import { QueryError, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { DECLARED_SOURCE_LABELS, formatCalendarDate, sourceLabel } from '@/lib/marketing/contactsView';
import { CAMPAIGN_ATTRIBUTION_NOTE, PERIOD_OPTIONS, captationLinks, importTotalsLines, parsePeriod } from '@/lib/marketing/captationStatsView';
import { indicatorText } from '@/lib/marketing/segmentsView';
import { useCaptationStats } from '@/lib/query/marketing';
import { useMarketingIdentity } from './MarketingIdentityContext';

const tile = 'block rounded-xl border border-border p-4 transition-colors';

function Tile({ label, ind, hint, href }: { label: string; ind: Indicator<number>; hint?: string; href: string }) {
  const { text, ok } = indicatorText(ind);
  const body = (
    <>
      <p className="text-xs uppercase tracking-wide text-text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-text">{ok ? text : <span className="text-sm font-normal text-amber-300">{text}</span>}</p>
      {ok && hint ? <p className="mt-1 text-xs text-text-muted">{hint}</p> : null}
    </>
  );
  return ind.status === 'OK' ? <Link href={href} className={`${tile} hover:border-accent`}>{body}</Link> : <div className={tile}>{body}</div>;
}

const declaredLabel = (code: string): string => (DECLARED_SOURCE_LABELS as Record<string, string>)[code] ?? code;

/**
 * Captation indicators (M5.3-S3, D-MKT-76) inside the existing dashboard. Real stored data only: no campaign attribution, no opens or
 * clicks. A figure that cannot be computed is said so, never shown as zero. The period lives in the URL (`?periodo=`).
 * Indicadores de captación del tablero.
 */
export function CaptationIndicators() {
  const identity = useMarketingIdentity();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const days = parsePeriod(search?.get('periodo'));
  const q = useCaptationStats(identity.id, days);
  const d = q.data;

  return (
    <section aria-labelledby="marketing-captation" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="marketing-captation" className="text-base font-semibold text-text">Captación de contactos externos</h2>
          <p className="text-xs text-text-muted">Personas sin cuenta captadas por carga manual, importación o suscripción pública.</p>
        </div>
        <div className="w-48">
          <Select
            label="Período"
            value={String(days)}
            onChange={(e) => router.replace(e.target.value === '30' ? pathname : `${pathname}?periodo=${e.target.value}`)}
            options={PERIOD_OPTIONS.map((o) => ({ value: String(o.value), label: o.label }))}
          />
        </div>
      </div>

      {q.isError ? (
        <QueryError message={getErrorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : q.isLoading || !d ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Cargando indicadores de captación">
          {Array.from({ length: 7 }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" />)}
        </div>
      ) : (
        <>
          {(() => {
            const links = captationLinks(d);
            return (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Tile label="Contactos externos" ind={d.totalExternal} href={links.total} />
                <Tile label={`Incorporados (${PERIOD_OPTIONS.find((o) => o.value === days)?.label.toLowerCase()})`} ind={d.incorporatedInPeriod} href={links.incorporated} hint={`Desde el ${formatCalendarDate(d.period.from)}`} />
                <Tile label="Pendientes de confirmación" ind={d.pendingConfirmation} href={links.pending} hint="Con una solicitud vigente" />
                <Tile label="Solicitudes vencidas" ind={d.expiredRequests} href={links.expired} hint="Sin solicitud vigente ni confirmación" />
                <Tile label="Confirmados por el titular" ind={d.confirmedExternal} href={links.confirmed} hint="Confirmaron por doble opt-in" />
                <Tile label="Elegibles para Email" ind={d.eligibleExternal} href={links.eligible} hint="Con consentimiento vigente, verificados y mayores de 18" />
                <Tile label="Convertidos en usuarios" ind={d.convertedToUsers} href={links.converted} hint="Crearon una cuenta después de ser captados" />
              </div>
            );
          })()}
          <p className="text-xs text-text-muted">{CAMPAIGN_ATTRIBUTION_NOTE}</p>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-xl border border-border p-4" aria-label="Canal de captación">
              <h3 className="text-sm font-semibold text-text">Canal de captación</h3>
              {d.byChannel.status === 'OK' ? (
                d.byChannel.value.length === 0 ? <p className="mt-2 text-sm text-text-muted">Todavía no hay contactos externos.</p> : (
                  <ul className="mt-2 divide-y divide-border/60 text-sm">
                    {d.byChannel.value.map((s) => (
                      <li key={s.source} className="flex items-center justify-between py-1.5"><span>{s.source === 'SIN_DATO' ? 'Sin dato' : sourceLabel(s.source)}</span><span className="font-medium">{s.count.toLocaleString('es-AR')}</span></li>
                    ))}
                  </ul>
                )
              ) : <p className="mt-2 text-sm text-amber-300">{indicatorText(d.byChannel).text}</p>}
            </section>
            <section className="rounded-xl border border-border p-4" aria-label="Fuente declarada">
              <h3 className="text-sm font-semibold text-text">Fuente declarada</h3>
              {d.byDeclaredSource.status === 'OK' ? (
                d.byDeclaredSource.value.length === 0 ? <p className="mt-2 text-sm text-text-muted">Sin fuentes declaradas todavía.</p> : (
                  <ul className="mt-2 divide-y divide-border/60 text-sm">
                    {d.byDeclaredSource.value.map((s) => (
                      <li key={s.source} className="flex items-center justify-between py-1.5">
                        <Link className="underline-offset-2 hover:underline" href={`/marketing/contactos?population=EXTERNAL&declaredSource=${encodeURIComponent(s.source)}`}>{declaredLabel(s.source)}</Link>
                        <span className="font-medium">{s.count.toLocaleString('es-AR')}</span>
                      </li>
                    ))}
                  </ul>
                )
              ) : <p className="mt-2 text-sm text-amber-300">{indicatorText(d.byDeclaredSource).text}</p>}
              <p className="mt-2 text-xs text-text-muted">Declarada por quien cargó el contacto; un contacto puede figurar en más de una fuente.</p>
            </section>
          </div>

          <section className="rounded-xl border border-border p-4" aria-label="Resultados de importaciones">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text">Resultados acumulados de importaciones</h3>
              <Link href="/marketing/importaciones" className="text-sm underline">Ver importaciones</Link>
            </div>
            {d.imports.status === 'OK' ? (
              <div className="mt-2 grid gap-4 sm:grid-cols-2">
                {([['Histórico', d.imports.value.allTime], ['En el período', d.imports.value.inPeriod]] as const).map(([title, totals]) => (
                  <dl key={title} className="text-sm">
                    <dt className="mb-1 text-xs uppercase tracking-wide text-text-muted">{title}</dt>
                    {importTotalsLines(totals).map((l) => (
                      <dd key={l.label} className="flex justify-between border-b border-border/40 py-1"><span className="text-text-muted">{l.label}</span><span className="font-medium">{l.value.toLocaleString('es-AR')}</span></dd>
                    ))}
                  </dl>
                ))}
              </div>
            ) : <p className="mt-2 text-sm text-amber-300">{indicatorText(d.imports as Indicator<number>).text}</p>}
          </section>
        </>
      )}
    </section>
  );
}
