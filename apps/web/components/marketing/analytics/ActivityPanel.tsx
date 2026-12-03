'use client';

import type { ActivityAnalytics, AnalyticsEnvelope } from '@yo-te-invito/shared';
import { BarList, MetricCard, Panel, Unavailable, WhenOk } from './AnalyticsBits';

/**
 * Platform activity: tenant-wide counts of records that already exist (favorites, expected events, follows, discount and coupon
 * requests, reviews). No identifier, amount or per-producer figure; what Marketing may not see is declared below.
 */
export function ActivityPanel({ env }: { env: AnalyticsEnvelope<ActivityAnalytics> }) {
  const d = env.data;
  return (
    <div className="space-y-5">
      <p className="text-xs text-text-muted">Conteos agregados de interacciones públicas ya registradas. No incluyen importes ni datos operativos de productores o locales.</p>
      <WhenOk ind={d.favorites}>
        {(f) => (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <MetricCard label="Favoritos agregados" metric={f.total} hint="Publicaciones guardadas por usuarios" />
            <Panel title="Favoritos por tipo de publicación"><BarList items={f.byEntity} empty="Sin favoritos nuevos en el período." /></Panel>
          </div>
        )}
      </WhenOk>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <WhenOk ind={d.expectedEvents}>{(m) => <MetricCard label="Eventos marcados «lo espero»" metric={m} />}</WhenOk>
        <WhenOk ind={d.follows}>{(m) => <MetricCard label="Nuevos seguimientos" metric={m} hint="Productores y locales gastronómicos" />}</WhenOk>
        <WhenOk ind={d.reviews}>{(m) => <MetricCard label="Valoraciones publicadas" metric={m} hint="Visibles al público" />}</WhenOk>
      </div>
      <section aria-labelledby="act-discounts" className="space-y-3">
        <h2 id="act-discounts" className="text-base font-semibold text-text">Descuentos gastronómicos</h2>
        <WhenOk ind={d.gastroDiscounts}>
          {(v) => (
            <div className="grid gap-3 sm:grid-cols-3">
              <MetricCard label="Solicitados" metric={v.requested} hint="Pedidos públicos (sin cortesías)" />
              <MetricCard label="Canjeados" metric={v.used} hint="Con la fecha de uso en el período" />
              <MetricCard label="Solicitados con cuenta" metric={v.requestedWithAccount} />
            </div>
          )}
        </WhenOk>
      </section>
      <section aria-labelledby="act-coupons" className="space-y-3">
        <h2 id="act-coupons" className="text-base font-semibold text-text">Cupones de actividades</h2>
        <WhenOk ind={d.activityCoupons}>
          {(v) => (
            <div className="grid gap-3 sm:grid-cols-3">
              <MetricCard label="Solicitados" metric={v.requested} />
              <MetricCard label="Usados" metric={v.used} hint="Con la fecha de uso en el período" />
              <MetricCard label="Solicitados con cuenta" metric={v.requestedWithAccount} />
            </div>
          )}
        </WhenOk>
      </section>
      <section aria-labelledby="act-na" className="space-y-3">
        <h2 id="act-na" className="text-base font-semibold text-text">No disponible para Marketing</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {d.unavailable.map((u) => <Unavailable key={u.key} label={u.label} reason={u.reason} />)}
        </div>
      </section>
    </div>
  );
}
