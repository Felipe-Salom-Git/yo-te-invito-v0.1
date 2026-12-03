/**
 * M7-S3 (D-MKT-81…85) — Pure view logic of the Marketing analytics (no React, no HTTP): period in the URL, texts, comparison wording,
 * links to the existing lists and chart geometry. Nothing here computes an indicator: the server does; this only presents it.
 * A figure that is not computable is said so; it is never turned into a zero.
 * Lógica de presentación de las métricas: período en la URL, textos, enlaces y geometría de gráficos.
 */
import {
  ANALYTICS_CATEGORIES,
  type AnalyticsCategory,
  type AnalyticsEnvelope,
  type AnalyticsIndicator,
  type AnalyticsPreset,
  type AnalyticsQuery,
  type EventMetric,
  type SeriesPoint,
} from '@yo-te-invito/shared';
import { ELIGIBILITY_REASON_LABELS } from './contactsView';

export const ANALYTICS_TABS: { id: AnalyticsCategory; label: string; help: string }[] = [
  { id: 'contacts', label: 'Contactos', help: 'Base de contactos: altas, registros, elegibilidad y origen.' },
  { id: 'demographics', label: 'Demografía', help: 'Edades y ciudades, solo en forma agregada.' },
  { id: 'captation', label: 'Captación', help: 'Contactos externos, confirmaciones e importaciones.' },
  { id: 'consents', label: 'Consentimientos', help: 'Otorgamientos, revocaciones y supresiones del libro.' },
  { id: 'campaigns', label: 'Campañas Email', help: 'Campañas creadas en el período y sus resultados de envío.' },
  { id: 'activity', label: 'Actividad', help: 'Interacciones agregadas de la plataforma.' },
];
export const DEFAULT_TAB: AnalyticsCategory = 'contacts';
export const isAnalyticsCategory = (v: string | null | undefined): v is AnalyticsCategory => (ANALYTICS_CATEGORIES as readonly string[]).includes(v ?? '');

export const PRESET_OPTIONS: { value: AnalyticsPreset; label: string }[] = [
  { value: '7d', label: 'Últimos 7 días' },
  { value: '30d', label: 'Últimos 30 días' },
  { value: '90d', label: 'Últimos 90 días' },
  { value: '12m', label: 'Últimos 12 meses' },
];
const PRESETS = PRESET_OPTIONS.map((o) => o.value) as string[];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface PeriodState {
  preset: AnalyticsPreset | null;
  from: string;
  to: string;
}

/** Period of the URL (`?periodo=7d` or `?desde=&hasta=`); anything invalid falls back to the default preset (30 days). */
export function parsePeriodParams(params: URLSearchParams | null): { query: AnalyticsQuery; state: PeriodState } {
  const preset = params?.get('periodo') ?? null;
  const from = params?.get('desde') ?? '';
  const to = params?.get('hasta') ?? '';
  if (DATE.test(from) && DATE.test(to)) return { query: { from, to }, state: { preset: null, from, to } };
  const p = (preset && PRESETS.includes(preset) ? preset : '30d') as AnalyticsPreset;
  return { query: { preset: p }, state: { preset: p, from: '', to: '' } };
}

/** URL params of a period; the default preset is omitted to keep the address clean. */
export function periodToParams(state: PeriodState, tab: AnalyticsCategory): URLSearchParams {
  const params = new URLSearchParams();
  if (tab !== DEFAULT_TAB) params.set('tab', tab);
  if (state.preset === null && DATE.test(state.from) && DATE.test(state.to)) {
    params.set('desde', state.from);
    params.set('hasta', state.to);
  } else if (state.preset && state.preset !== '30d') params.set('periodo', state.preset);
  return params;
}

export const formatDay = (iso: string): string => (DATE.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

export function periodLabel(p: AnalyticsEnvelope<unknown>['period']): string {
  return `${formatDay(p.from)} al ${formatDay(p.to)} (${p.days} ${p.days === 1 ? 'día' : 'días'}) · Zona horaria ${p.timeZone}`;
}

export function comparisonNote(c: AnalyticsEnvelope<unknown>['comparison']): string {
  if (c.available) return `Comparado con el período anterior equivalente: ${formatDay(c.from)} al ${formatDay(c.to)}.`;
  if (c.reason === 'NO_DATA') return 'Sin comparación: todavía no hay datos.';
  return `Sin comparación: la base de contactos empezó el ${c.dataSince ? formatDay(c.dataSince.slice(0, 10)) : '—'}, después del inicio del período anterior.`;
}

const n = (v: number) => v.toLocaleString('es-AR');

export interface NumberText {
  text: string;
  ok: boolean;
}

/** Text of a numeric indicator; what cannot be computed is explained and never rendered as zero. */
export function indicatorNumber(ind: AnalyticsIndicator<number>): NumberText {
  if (ind.status === 'OK') return { text: n(ind.value), ok: true };
  return { text: unavailableText(ind), ok: false };
}

export function unavailableText(ind: Exclude<AnalyticsIndicator<unknown>, { status: 'OK' }>): string {
  if (ind.status === 'NOT_COMPUTABLE') {
    return ind.reason === 'PERIOD_VOLUME_EXCEEDED'
      ? `No calculable: el período tiene demasiados registros (más de ${n(ind.limit)}). Elegí un período más corto.`
      : `No calculable (más de ${n(ind.limit)} contactos a evaluar)`;
  }
  return `No disponible: ${ind.reason}`;
}

export interface DeltaView {
  text: string;
  tone: 'up' | 'down' | 'flat' | 'none';
}

/** Wording of the comparison. A change against a zero base has no percentage (it would be infinite). */
export function deltaView(m: EventMetric): DeltaView {
  if (m.previous === null || m.delta === null) return { text: 'Sin comparación', tone: 'none' };
  if (m.delta === 0) return { text: `Sin cambios (antes: ${n(m.previous)})`, tone: 'flat' };
  const sign = m.delta > 0 ? '+' : '−';
  const abs = n(Math.abs(m.delta));
  const pct = m.deltaPct === null ? '' : ` (${sign}${Math.abs(m.deltaPct).toLocaleString('es-AR')} %)`;
  return { text: `${sign}${abs}${pct} · antes: ${n(m.previous)}`, tone: m.delta > 0 ? 'up' : 'down' };
}

/** Bar widths in % relative to the largest value (a lone zero stays 0, never a fake bar). */
export function barWidths(values: readonly number[]): number[] {
  const max = Math.max(0, ...values);
  return values.map((v) => (max === 0 ? 0 : Math.round((v / max) * 1000) / 10));
}

export interface LineGeometry {
  points: string;
  max: number;
  coords: { x: number; y: number; bucket: string; count: number }[];
}

/** Coordinates of a line chart in a `width × height` box with padding; the Y axis always starts at 0 (`sharedMax` lets two series share a scale). */
export function lineGeometry(series: readonly SeriesPoint[], width: number, height: number, pad = 8, sharedMax = 1): LineGeometry {
  const max = Math.max(1, sharedMax, ...series.map((p) => p.count));
  const step = series.length > 1 ? (width - pad * 2) / (series.length - 1) : 0;
  const coords = series.map((p, i) => ({ x: Math.round((pad + step * i) * 10) / 10, y: Math.round((height - pad - (p.count / max) * (height - pad * 2)) * 10) / 10, bucket: p.bucket, count: p.count }));
  return { points: coords.map((c) => `${c.x},${c.y}`).join(' '), max, coords };
}

export function bucketLabel(bucket: string): string {
  if (/^\d{4}-\d{2}$/.test(bucket)) return `${bucket.slice(5, 7)}/${bucket.slice(0, 4)}`;
  return DATE.test(bucket) ? `${bucket.slice(8, 10)}/${bucket.slice(5, 7)}` : bucket;
}

// ---------------------------------------------------------------------------------------------------- links to the existing lists
export const LINKS = {
  contacts: '/marketing/contactos',
  registered: '/marketing/contactos?account=REGISTERED',
  external: '/marketing/contactos?population=EXTERNAL',
  eligible: '/marketing/contactos?eligibleEmail=true',
  converted: '/marketing/contactos?population=CONVERTED',
  campaigns: '/marketing/campanas',
} as const;

export const createdInPeriodLink = (period: { from: string; to: string }, population?: 'EXTERNAL'): string =>
  `/marketing/contactos?${population ? `population=${population}&` : ''}createdFrom=${period.from}&createdTo=${period.to}`;

export const consentLink = (status: 'GRANTED' | 'REVOKED' | 'SUPPRESSED'): string => `/marketing/contactos?consentChannel=EMAIL&consentStatus=${status}`;
export const campaignsLink = (f: { status?: string; objective?: string }): string => {
  const p = new URLSearchParams();
  if (f.status) p.set('status', f.status);
  if (f.objective) p.set('objective', f.objective);
  const s = p.toString();
  return s ? `/marketing/campanas?${s}` : '/marketing/campanas';
};

// ---------------------------------------------------------------------------------------------------- labels
export const LEDGER_NOTE = 'El libro de consentimientos es la fuente de verdad; Análisis solo lo lee y no puede modificarlo.';
export const exclusionReasonLabel = (code: string): string => (ELIGIBILITY_REASON_LABELS as Record<string, string>)[code] ?? code;
export const SMTP_NOTE = '«Aceptado por SMTP» significa que el servidor de correo recibió el mensaje; no es una entrega confirmada. No hay aperturas, clics ni seguimiento.';
export const COHORT_NOTE = 'Se cuentan las campañas creadas en el período, en su estado actual. Los reintentos y reenvíos no se suman como destinatarios.';
export const DEMOGRAPHICS_NOTE = 'Solo datos agregados. Los grupos de menos de 5 contactos se ocultan y se suman en «Grupos pequeños»; los menores de 18 no se desglosan por edad.';
