'use client';

import Link from 'next/link';
import type { Indicator } from '@yo-te-invito/shared';
import { QueryError, SectionTitle } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { sourceLabel } from '@/lib/marketing/contactsView';
import { MARKETING_NAV_GROUPS, MARKETING_SOON_LABEL } from '@/lib/marketing/marketingNavConfig';
import { calendarDaysBefore, indicatorText } from '@/lib/marketing/segmentsView';
import { useMarketingStats } from '@/lib/query/marketing';
import { AnalyticsSummary } from './analytics/AnalyticsSummary';
import { CaptationIndicators } from './CaptationIndicators';
import { marketingDisplayName, useMarketingIdentity } from './MarketingIdentityContext';

const tile = 'block rounded-xl border border-border p-4 transition-colors';

function Tile({ label, value, hint, href }: { label: string; value: React.ReactNode; hint?: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs uppercase tracking-wide text-text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-text">{value}</p>
      {hint ? <p className="mt-1 text-xs text-text-muted">{hint}</p> : null}
    </>
  );
  return href ? (
    <Link href={href} className={`${tile} hover:border-accent`}>
      {body}
    </Link>
  ) : (
    <div className={tile}>{body}</div>
  );
}

function IndicatorTile({ label, ind, hint, href }: { label: string; ind: Indicator<number>; hint?: string; href?: string }) {
  const { text, ok } = indicatorText(ind);
  return <Tile label={label} href={ind.status === 'OK' ? href : undefined} hint={ok ? hint : undefined} value={ok ? text : <span className="text-sm font-normal text-amber-300">{text}</span>} />;
}

/**
 * Marketing dashboard (M4-S4). Every figure comes from `GET /marketing/contacts/stats`: real stored data, no invented metric and no
 * campaign performance. An indicator that cannot be computed reliably says so; it is never displayed as zero.
 */
export function MarketingDashboard() {
  const identity = useMarketingIdentity();
  const stats = useMarketingStats(identity.id);
  const d = stats.data;
  const upcoming = MARKETING_NAV_GROUPS.flatMap((group) => group.items.filter((item) => item.soon).map((item) => ({ ...item, group: group.label })));

  return (
    <div className="space-y-6">
      <header>
        <SectionTitle>Hola, {marketingDisplayName(identity)}</SectionTitle>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Indicadores reales de la base de contactos de Yo Te Invito. El detalle por categoría, período y comparación está en{' '}
          <Link href="/marketing/metricas" className="underline">Métricas</Link>.
        </p>
      </header>

      <AnalyticsSummary />

      {stats.isError ? (
        <QueryError message={getErrorMessage(stats.error)} onRetry={() => stats.refetch()} />
      ) : stats.isLoading || !d ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Cargando indicadores">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" />
          ))}
        </div>
      ) : (
        <section aria-labelledby="marketing-kpis" className="space-y-3">
          <h2 id="marketing-kpis" className="text-base font-semibold text-text">
            Base de contactos
          </h2>
          <p className="text-xs text-text-muted">
            «Contactos capturados» cuenta contactos de la base, <strong>no el total de usuarios registrados</strong>: un usuario pasa a ser
            contacto cuando se vincula con el email verificado. Actualizado: {new Date(d.generatedAt).toLocaleString('es-AR')}.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Contactos capturados" value={d.totalContacts.toLocaleString('es-AR')} href="/marketing/contactos" />
            <Tile
              label="Nuevos (últimos 30 días)"
              value={d.newLast30Days.toLocaleString('es-AR')}
              href={`/marketing/contactos?createdFrom=${calendarDaysBefore(d.generatedAt, 30)}`}
            />
            <Tile label="Vinculados a una cuenta" value={d.linkedToAccount.toLocaleString('es-AR')} href="/marketing/contactos?account=REGISTERED" />
            <Tile label="Sin cuenta" value={d.withoutAccount.toLocaleString('es-AR')} href="/marketing/contactos?account=NO_ACCOUNT" />
            <IndicatorTile label="Elegibles para Email" ind={d.eligibleEmail} href="/marketing/contactos?eligibleEmail=true" hint="Con consentimiento vigente, identidad verificada y mayores de 18" />
            <IndicatorTile label="Sin consentimiento (Email)" ind={d.withoutConsentEmail} hint="Ni otorgado, ni revocado, ni suprimido" />
            <IndicatorTile label="Consentimiento revocado (Email)" ind={d.revokedEmail} href="/marketing/contactos?consentChannel=EMAIL&consentStatus=REVOKED" />
            <IndicatorTile
              label="Próximos cumpleaños elegibles (30 días)"
              ind={d.upcomingBirthdaysEligibleEmail}
              href="/marketing/contactos?eligibleEmail=true&upcomingBirthdayDays=30"
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-xl border border-border p-4" aria-label="Fuentes de captación">
              <h3 className="text-sm font-semibold text-text">Origen de los contactos</h3>
              {d.sources.status === 'OK' ? (
                <ul className="mt-2 divide-y divide-border/60 text-sm">
                  {d.sources.value.map((s) => (
                    <li key={s.source ?? 'none'} className="flex items-center justify-between py-1.5">
                      <span className="text-text">{sourceLabel(s.source)}</span>
                      <span className="font-medium text-text">{s.count.toLocaleString('es-AR')}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-amber-300">{indicatorText({ status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: d.sources.status === 'NOT_COMPUTABLE' ? d.sources.limit : 0 }).text}</p>
              )}
              <p className="mt-2 text-xs text-text-muted">«Sin dato»: contactos sin interacciones registradas. No se infieren fuentes.</p>
            </section>
            <section className="rounded-xl border border-border p-4" aria-label="WhatsApp">
              <h3 className="text-sm font-semibold text-text">WhatsApp</h3>
              <p className="mt-2 text-sm text-text-muted">No disponible: {d.whatsapp.reason}</p>
            </section>
          </div>
        </section>
      )}

      <CaptationIndicators />

      <section aria-labelledby="marketing-upcoming">
        <h2 id="marketing-upcoming" className="mb-3 text-base font-semibold text-text">
          Herramientas en preparación
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {upcoming.map((item) => (
            <li key={item.id} aria-disabled="true" className="rounded-xl border border-dashed border-border bg-bg-muted/30 p-4 opacity-80">
              <p className="text-xs uppercase tracking-wide text-text-muted">{item.group}</p>
              <p className="mt-1 text-sm font-medium text-text">{item.label}</p>
              <span className="mt-2 inline-block rounded-full border border-border px-2 py-0.5 text-[0.65rem] uppercase tracking-wide text-text-muted">
                {MARKETING_SOON_LABEL}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
