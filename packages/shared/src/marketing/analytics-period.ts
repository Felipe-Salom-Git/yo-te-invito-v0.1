import { z } from 'zod';
import { DEFAULT_REFERENCE_TIME_ZONE, parseCalendarDate, todayCalendarDate, type CalendarDate } from '../contacts/calendar-date';

/**
 * M7-S2 (D-MKT-84) — Period of the Marketing analytics: presets, custom range, equivalent previous period and time buckets.
 * Calendar days in `America/Argentina/Buenos_Aires` (UTC−3 all year: Argentina has no daylight saving time since 2009, so a fixed
 * offset is exact for this zone). `to` is inclusive. Pure functions: no I/O.
 * Período de las métricas: días calendario en la zona de Buenos Aires, `to` inclusive, período anterior de igual duración.
 */
export const ANALYTICS_PRESETS = ['7d', '30d', '90d', '12m'] as const;
export type AnalyticsPreset = (typeof ANALYTICS_PRESETS)[number];
export const ANALYTICS_PRESET_DAYS: Record<AnalyticsPreset, number> = { '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
export const ANALYTICS_DEFAULT_PRESET: AnalyticsPreset = '30d';
export const ANALYTICS_MAX_RANGE_DAYS = 366;
export const ANALYTICS_TIME_ZONE = DEFAULT_REFERENCE_TIME_ZONE;
const ANALYTICS_UTC_OFFSET = '-03:00';
const DAY_MS = 86_400_000;

const calendarDateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida (AAAA-MM-DD)');

/** Query of every analytics endpoint: a preset OR an explicit `from` + `to`. Strict: unknown keys are rejected. */
export const analyticsQuerySchema = z
  .object({ preset: z.enum(ANALYTICS_PRESETS).optional(), from: calendarDateField.optional(), to: calendarDateField.optional() })
  .strict()
  .superRefine((q, ctx) => {
    const custom = q.from !== undefined || q.to !== undefined;
    if (custom && q.preset !== undefined) ctx.addIssue({ code: 'custom', path: ['preset'], message: 'Use un preajuste o un rango personalizado, no ambos' });
    if (custom && (q.from === undefined || q.to === undefined)) ctx.addIssue({ code: 'custom', path: [q.from === undefined ? 'from' : 'to'], message: 'El rango personalizado requiere desde y hasta' });
  });
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;

export type AnalyticsGranularity = 'DAY' | 'WEEK' | 'MONTH';

export interface AnalyticsRange {
  /** First day (inclusive). */
  from: CalendarDate;
  /** Last day (inclusive). */
  to: CalendarDate;
  days: number;
}

export interface AnalyticsPeriod extends AnalyticsRange {
  preset: AnalyticsPreset | null;
  timeZone: string;
  granularity: AnalyticsGranularity;
  /** Equivalent period immediately before this one (same number of days). */
  previous: AnalyticsRange;
}

/** Thrown for a semantically invalid period; the controller maps it to a 400 with the field. */
export class AnalyticsPeriodError extends Error {
  constructor(
    readonly field: 'from' | 'to',
    message: string,
  ) {
    super(message);
    this.name = 'AnalyticsPeriodError';
  }
}

function dayIndex(date: CalendarDate): number {
  const p = parseCalendarDate(date);
  if (!p) throw new AnalyticsPeriodError('from', 'Fecha inválida');
  return Math.round(Date.UTC(p.year, p.month - 1, p.day) / DAY_MS);
}

export function addCalendarDays(date: CalendarDate, days: number): CalendarDate {
  return new Date((dayIndex(date) + days) * DAY_MS).toISOString().slice(0, 10);
}

function rangeEndingAt(to: CalendarDate, days: number): AnalyticsRange {
  return { from: addCalendarDays(to, -(days - 1)), to, days };
}

export function granularityFor(days: number): AnalyticsGranularity {
  return days <= 31 ? 'DAY' : days <= 120 ? 'WEEK' : 'MONTH';
}

/** Resolves and validates the period. `now` is injectable so tests do not depend on the clock. */
export function resolveAnalyticsPeriod(query: AnalyticsQuery, now: Date = new Date()): AnalyticsPeriod {
  const today = todayCalendarDate(now, ANALYTICS_TIME_ZONE);
  let range: AnalyticsRange;
  let preset: AnalyticsPreset | null = null;
  if (query.from !== undefined && query.to !== undefined) {
    if (!parseCalendarDate(query.from)) throw new AnalyticsPeriodError('from', 'La fecha inicial no existe');
    if (!parseCalendarDate(query.to)) throw new AnalyticsPeriodError('to', 'La fecha final no existe');
    if (query.from > query.to) throw new AnalyticsPeriodError('from', 'La fecha inicial no puede ser posterior a la final');
    if (query.to > today) throw new AnalyticsPeriodError('to', 'La fecha final no puede ser futura');
    const days = dayIndex(query.to) - dayIndex(query.from) + 1;
    if (days > ANALYTICS_MAX_RANGE_DAYS) throw new AnalyticsPeriodError('to', `El período no puede superar ${ANALYTICS_MAX_RANGE_DAYS} días`);
    range = { from: query.from, to: query.to, days };
  } else {
    preset = query.preset ?? ANALYTICS_DEFAULT_PRESET;
    range = rangeEndingAt(today, ANALYTICS_PRESET_DAYS[preset]);
  }
  return { ...range, preset, timeZone: ANALYTICS_TIME_ZONE, granularity: granularityFor(range.days), previous: rangeEndingAt(addCalendarDays(range.from, -1), range.days) };
}

/** Instant of 00:00 of `date` in the analytics time zone. */
export function dayStartInstant(date: CalendarDate): Date {
  return new Date(`${date}T00:00:00${ANALYTICS_UTC_OFFSET}`);
}

/** Half-open instants `[gte, lt)` covering the whole range. */
export function rangeInstants(range: AnalyticsRange): { gte: Date; lt: Date } {
  return { gte: dayStartInstant(range.from), lt: dayStartInstant(addCalendarDays(range.to, 1)) };
}

export function bucketKey(date: CalendarDate, granularity: AnalyticsGranularity): string {
  if (granularity === 'DAY') return date;
  if (granularity === 'MONTH') return date.slice(0, 7);
  // Week starting on Monday: 1970-01-01 (day 0) was a Thursday.
  const idx = dayIndex(date);
  const mondayOffset = (((idx + 3) % 7) + 7) % 7;
  return addCalendarDays(date, -mondayOffset);
}

export interface SeriesPoint {
  /** `YYYY-MM-DD` (day or Monday of the week) or `YYYY-MM`. */
  bucket: string;
  count: number;
}

/** Zero-filled series of event counts: a bucket without events is a REAL zero because the whole range was read. */
export function buildSeries(range: AnalyticsRange, granularity: AnalyticsGranularity, instants: readonly Date[]): SeriesPoint[] {
  const counts = new Map<string, number>();
  for (let i = 0; i < range.days; i++) counts.set(bucketKey(addCalendarDays(range.from, i), granularity), 0);
  for (const at of instants) {
    const key = bucketKey(todayCalendarDate(at, ANALYTICS_TIME_ZONE), granularity);
    if (counts.has(key)) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].map(([bucket, count]) => ({ bucket, count }));
}

export interface EventMetric {
  current: number;
  /** `null` when the comparison is not available (see the envelope). */
  previous: number | null;
  /** Absolute difference; `null` without comparison. */
  delta: number | null;
  /** Percentage change; `null` without comparison or when the previous value is 0 (a rate over zero is undefined). */
  deltaPct: number | null;
}

export function eventMetric(current: number, previous: number | null): EventMetric {
  if (previous === null) return { current, previous: null, delta: null, deltaPct: null };
  return { current, previous, delta: current - previous, deltaPct: previous === 0 ? null : Math.round(((current - previous) / previous) * 1000) / 10 };
}
