'use client';

import Link from 'next/link';
import type { AnalyticsIndicator, Distribution, EventMetric, SeriesPoint } from '@yo-te-invito/shared';
import { barWidths, bucketLabel, deltaView, indicatorNumber, lineGeometry, unavailableText } from '@/lib/marketing/analyticsView';

const card = 'block rounded-xl border border-border p-4 transition-colors';
const TONE: Record<string, string> = { up: 'text-emerald-400', down: 'text-amber-300', flat: 'text-text-muted', none: 'text-text-muted' };
const n = (v: number) => v.toLocaleString('es-AR');

/** A figure with an optional comparison and an optional link to the list that backs it. */
export function StatCard({ label, value, hint, href, metric }: { label: string; value: React.ReactNode; hint?: string; href?: string; metric?: EventMetric }) {
  const delta = metric ? deltaView(metric) : null;
  const body = (
    <>
      <p className="text-xs uppercase tracking-wide text-text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-text">{value}</p>
      {delta ? <p className={`mt-1 text-xs ${TONE[delta.tone]}`}>{delta.text}</p> : null}
      {hint ? <p className="mt-1 text-xs text-text-muted">{hint}</p> : null}
    </>
  );
  return href ? <Link href={href} className={`${card} hover:border-accent`}>{body}</Link> : <div className={card}>{body}</div>;
}

/** Card of an indicator that may not be computable: the reason replaces the number (never a zero). */
export function IndicatorCard({ label, ind, hint, href }: { label: string; ind: AnalyticsIndicator<number>; hint?: string; href?: string }) {
  const { text, ok } = indicatorNumber(ind);
  return <StatCard label={label} href={ok ? href : undefined} hint={ok ? hint : undefined} value={ok ? text : <span className="text-sm font-normal text-amber-300">{text}</span>} />;
}

/** Card of an event metric (current value + comparison). */
export function MetricCard({ label, metric, hint, href }: { label: string; metric: EventMetric; hint?: string; href?: string }) {
  return <StatCard label={label} value={n(metric.current)} metric={metric} hint={hint} href={href} />;
}

/** Card of an event metric wrapped in an indicator. */
export function MetricIndicatorCard({ label, ind, hint, href }: { label: string; ind: AnalyticsIndicator<EventMetric>; hint?: string; href?: string }) {
  if (ind.status !== 'OK') return <IndicatorCard label={label} ind={ind as AnalyticsIndicator<number>} />;
  return <MetricCard label={label} metric={ind.value} hint={hint} href={href} />;
}

export function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border p-4" aria-label={title}>
      <h3 className="text-sm font-semibold text-text">{title}</h3>
      {note ? <p className="mt-1 text-xs text-text-muted">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** What cannot be shown, with its reason: a dashed note instead of a number. */
export function Unavailable({ label, reason }: { label: string; reason: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-bg-muted/30 p-4" role="note">
      <p className="text-sm font-medium text-text">{label}</p>
      <p className="mt-1 text-xs text-text-muted">No disponible: {reason}</p>
    </div>
  );
}

/** Renders an indicator when it is OK; otherwise explains why it cannot be shown. */
export function WhenOk<T>({ ind, children }: { ind: AnalyticsIndicator<T>; children: (value: T) => React.ReactNode }) {
  if (ind.status === 'OK') return <>{children(ind.value)}</>;
  return <p className="text-sm text-amber-300">{unavailableText(ind)}</p>;
}

export interface BarItem {
  key: string;
  label: string;
  count: number;
  href?: string;
}

/** Horizontal bars (CSS only) relative to the largest value; empty list says so. */
export function BarList({ items, empty = 'Sin datos en el período.' }: { items: BarItem[]; empty?: string }) {
  if (items.length === 0) return <p className="text-sm text-text-muted">{empty}</p>;
  const widths = barWidths(items.map((i) => i.count));
  return (
    <ul className="space-y-2 text-sm">
      {items.map((item, i) => (
        <li key={item.key}>
          <div className="flex items-center justify-between gap-3">
            {item.href ? <Link href={item.href} className="underline-offset-2 hover:underline">{item.label}</Link> : <span>{item.label}</span>}
            <span className="font-medium text-text">{n(item.count)}</span>
          </div>
          <div className="mt-1 h-1.5 rounded-full bg-bg-muted" aria-hidden="true">
            <div className="h-1.5 rounded-full bg-accent" style={{ width: `${widths[i]}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Aggregated distribution with the small-group protection already applied by the server. */
export function DistributionView({ dist, unknownLabel = 'Sin dato u omitido' }: { dist: Distribution; unknownLabel?: string }) {
  const rows: BarItem[] = dist.buckets.map((b) => ({ key: b.key, label: b.label, count: b.count }));
  return (
    <div className="space-y-3">
      <BarList items={rows} empty="Todavía no hay datos suficientes para mostrar esta distribución." />
      <dl className="space-y-1 border-t border-border/60 pt-2 text-xs text-text-muted">
        {dist.smallGroups > 0 ? <div className="flex justify-between"><dt>Grupos pequeños (menos de {dist.minGroupSize} contactos)</dt><dd className="font-medium text-text">{n(dist.smallGroups)}</dd></div> : null}
        <div className="flex justify-between"><dt>{unknownLabel}</dt><dd className="font-medium text-text">{dist.unknown === null ? 'Incluido en grupos pequeños' : n(dist.unknown)}</dd></div>
      </dl>
    </div>
  );
}

const W = 640;
const H = 160;

/** Line chart drawn with plain SVG (no library). Accessible: it is an image with a text summary and a table for screen readers. */
export function LineChart({ series, label, series2, label2 }: { series: SeriesPoint[]; label: string; series2?: SeriesPoint[]; label2?: string }) {
  if (series.length === 0) return <p className="text-sm text-text-muted">Sin datos en el período.</p>;
  // Both series share one scale (the Y axis starts at 0), so their heights are comparable.
  const scale = Math.max(1, ...series.map((p) => p.count), ...(series2 ?? []).map((p) => p.count));
  const geo = lineGeometry(series, W, H, 8, scale);
  const geo2 = series2 ? lineGeometry(series2, W, H, 8, scale) : null;
  const total = series.reduce((s, p) => s + p.count, 0);
  const first = series[0].bucket;
  const last = series[series.length - 1].bucket;
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${n(total)} en el período, máximo ${n(geo.max)} por intervalo`} className="h-40 w-full">
        <line x1="8" y1={H - 8} x2={W - 8} y2={H - 8} stroke="currentColor" className="text-border" strokeWidth="1" />
        <polyline fill="none" stroke="currentColor" className="text-accent" strokeWidth="2" points={geo.points} />
        {geo2 ? <polyline fill="none" stroke="currentColor" className="text-amber-300" strokeWidth="2" strokeDasharray="5 4" points={geo2.points} /> : null}
      </svg>
      <figcaption className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
        <span>{bucketLabel(first)} – {bucketLabel(last)} · máximo {n(scale)}</span>
        <span className="flex gap-3">
          <span><span className="text-accent">▬</span> {label}</span>
          {label2 ? <span><span className="text-amber-300">╌</span> {label2}</span> : null}
        </span>
      </figcaption>
      <table className="sr-only">
        <caption>{label}</caption>
        <thead><tr><th>Intervalo</th><th>{label}</th>{series2 ? <th>{label2}</th> : null}</tr></thead>
        <tbody>
          {series.map((p, i) => <tr key={p.bucket}><td>{bucketLabel(p.bucket)}</td><td>{p.count}</td>{series2 ? <td>{series2[i]?.count ?? 0}</td> : null}</tr>)}
        </tbody>
      </table>
    </figure>
  );
}

export function SkeletonGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true" aria-label="Cargando métricas">
      {Array.from({ length: count }, (_, i) => <div key={i} className="h-24 animate-pulse rounded-xl border border-border/60 bg-bg-muted/40" />)}
    </div>
  );
}
