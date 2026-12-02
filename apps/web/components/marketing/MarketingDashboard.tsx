'use client';

import { SectionTitle } from '@/components';
import { MARKETING_NAV_GROUPS, MARKETING_SOON_LABEL } from '@/lib/marketing/marketingNavConfig';
import { marketingDisplayName, useMarketingIdentity } from './MarketingIdentityContext';

/**
 * Initial dashboard of the Marketing portal. It intentionally contains NO data, counters or metrics:
 * contacts, campaigns and analytics arrive in later stages (M2+).
 * Dashboard inicial sin datos ni métricas: las herramientas llegan en etapas posteriores.
 */
export function MarketingDashboard() {
  const identity = useMarketingIdentity();
  const upcoming = MARKETING_NAV_GROUPS.flatMap((group) =>
    group.items.filter((item) => item.soon).map((item) => ({ ...item, group: group.label })),
  );

  return (
    <div className="space-y-6">
      <header>
        <SectionTitle>Hola, {marketingDisplayName(identity)}</SectionTitle>
        <p className="mt-1 max-w-2xl text-sm text-text-muted">
          Bienvenido al portal interno de Marketing de Yo Te Invito. Todavía no hay herramientas
          habilitadas: se irán incorporando en las próximas etapas, y aparecerán aquí.
        </p>
      </header>

      <section aria-labelledby="marketing-upcoming">
        <h2 id="marketing-upcoming" className="mb-3 text-base font-semibold text-text">
          Herramientas en preparación
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {upcoming.map((item) => (
            <li
              key={item.id}
              aria-disabled="true"
              className="rounded-xl border border-dashed border-border bg-bg-muted/30 p-4 opacity-80"
            >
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
