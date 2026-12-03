'use client';

import Link from 'next/link';
import type { ConsentsAnalytics, ContactsAnalytics } from '@yo-te-invito/shared';
import { QueryError } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { LINKS, createdInPeriodLink, periodLabel } from '@/lib/marketing/analyticsView';
import { useMarketingAnalytics } from '@/lib/query/marketing';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { MetricCard, MetricIndicatorCard, SkeletonGrid, WhenOk } from './AnalyticsBits';

const QUERY = { preset: '30d' } as const;

/**
 * Period summary of the dashboard (last 30 days, with the comparison when there is history). It reuses the SAME endpoints and cards as the
 * metrics page: two reads (contacts and consents), no figure computed here. The detail lives in «Métricas».
 * Resumen del período del dashboard: mismas consultas y tarjetas que la página de métricas.
 */
export function AnalyticsSummary() {
  const identity = useMarketingIdentity();
  const contacts = useMarketingAnalytics(identity.id, 'contacts', QUERY);
  const consents = useMarketingAnalytics(identity.id, 'consents', QUERY);
  const c = contacts.data?.category === 'contacts' ? (contacts.data.data as ContactsAnalytics) : null;
  const k = consents.data?.category === 'consents' ? (consents.data.data as ConsentsAnalytics) : null;

  return (
    <section aria-labelledby="marketing-summary" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="marketing-summary" className="text-base font-semibold text-text">Resumen de los últimos 30 días</h2>
          {contacts.data ? <p className="text-xs text-text-muted">{periodLabel(contacts.data.period)}</p> : null}
        </div>
        <Link href="/marketing/metricas" className="text-sm underline">Ver todas las métricas</Link>
      </div>
      {contacts.isError || consents.isError ? (
        <QueryError message={getErrorMessage(contacts.error ?? consents.error)} onRetry={() => { void contacts.refetch(); void consents.refetch(); }} />
      ) : !c || !k ? (
        <SkeletonGrid count={4} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard label="Nuevos contactos" metric={c.events.newContacts} href={createdInPeriodLink(contacts.data!.period)} />
          <MetricIndicatorCard label="Externos convertidos en usuarios" ind={c.events.convertedExternal} href={LINKS.converted} />
          <WhenOk ind={k.events}>{(e) => <MetricCard label="Consentimientos otorgados" metric={e.granted} hint="Email" />}</WhenOk>
          <WhenOk ind={k.events}>{(e) => <MetricCard label="Revocaciones" metric={e.revoked} hint="Email" />}</WhenOk>
        </div>
      )}
    </section>
  );
}
