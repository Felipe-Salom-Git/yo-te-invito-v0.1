'use client';

import type { AnalyticsEnvelope, DemographicsAnalytics } from '@yo-te-invito/shared';
import { DEMOGRAPHICS_NOTE } from '@/lib/marketing/analyticsView';
import { DistributionView, Panel, Unavailable, WhenOk } from './AnalyticsBits';

/** Demographics: aggregates only, with small groups hidden by the server. What is not recorded is declared, never inferred. */
export function DemographicsPanel({ env }: { env: AnalyticsEnvelope<DemographicsAnalytics> }) {
  const d = env.data;
  return (
    <div className="space-y-5">
      <p className="text-xs text-text-muted">
        Foto de hoy sobre {d.total.toLocaleString('es-AR')} contactos de la base (no depende del período). {DEMOGRAPHICS_NOTE}
      </p>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Rangos de edad" note="Calculados con la fecha de nacimiento cargada, a hoy. La edad nunca se guarda.">
          <WhenOk ind={d.ageRanges}>{(dist) => <DistributionView dist={dist} unknownLabel="Sin fecha de nacimiento (o menores de 18)" />}</WhenOk>
        </Panel>
        <Panel title="Ciudades" note="Texto libre normalizado (mayúsculas, tildes y espacios); se muestran las principales.">
          <WhenOk ind={d.cities}>{(dist) => <DistributionView dist={dist} unknownLabel="Sin ciudad" />}</WhenOk>
        </Panel>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Unavailable label="Género" reason={d.gender.reason} />
        <Unavailable label="Provincia" reason={d.province.reason} />
      </div>
    </div>
  );
}
