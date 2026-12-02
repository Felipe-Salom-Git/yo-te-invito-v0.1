/**
 * M5.1-S4 — Pure logic of the planning calendar (no React, no HTTP, no calendar library). Lógica pura del calendario.
 *
 * Everything is computed in ONE time zone (default America/Argentina/Buenos_Aires): a campaign belongs to the calendar day it has in
 * that zone, not in the browser's. Only REAL dates are placed (scheduled / started / completed): a draft has none and is never drawn.
 * The entry type is channel-neutral so WhatsApp campaigns (M6) can reuse the same grid.
 */
import { addDays, startOfZonedDay } from './campaignsView';

export const CALENDAR_DEFAULT_ZONE = 'America/Argentina/Buenos_Aires';
export const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;
export const MONTH_LABELS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'] as const;

/** A calendar entry, whatever the channel. `status` is the backend status of the campaign (never invented here). */
export interface CalendarEntry<S extends string = string> {
  id: string;
  title: string;
  status: S;
  /** The real instant it is placed at (ISO). */
  at: string;
  channel: 'EMAIL' | 'WHATSAPP';
  href: string;
  mine: boolean;
  /** M5.3: commercial objective label of the entry; `null` = unclassified. Optional (other channels have none). */
  objective?: string | null;
}

export interface YearMonth {
  year: number;
  /** 1..12 */
  month: number;
}

export interface GridDay {
  /** YYYY-MM-DD */
  date: string;
  inMonth: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const monthKey = (ym: YearMonth) => `${ym.year}-${pad(ym.month)}`;
export const firstOfMonth = (ym: YearMonth) => `${ym.year}-${pad(ym.month)}-01`;

export function shiftMonth(ym: YearMonth, delta: number): YearMonth {
  const idx = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

/** The calendar date (YYYY-MM-DD) of an instant in a zone. */
export function dayKeyInZone(iso: string, zone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  } catch {
    parts = new Intl.DateTimeFormat('en-CA', { timeZone: CALENDAR_DEFAULT_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const todayKey = (zone: string, now: Date = new Date()): string => dayKeyInZone(now.toISOString(), zone);
export const monthOfDay = (day: string): YearMonth => ({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)) });

/** Monday-first weeks covering the month (always full weeks: 4 to 6 rows). */
export function monthGrid(ym: YearMonth): GridDay[][] {
  const first = firstOfMonth(ym);
  const [y, m, d] = first.split('-').map(Number);
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // 0 = Monday
  const start = addDays(first, -weekday);
  const lastDay = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const total = Math.ceil((weekday + lastDay) / 7) * 7;
  const weeks: GridDay[][] = [];
  for (let i = 0; i < total; i += 7) {
    weeks.push(Array.from({ length: 7 }, (_, k) => {
      const date = addDays(start, i + k);
      return { date, inMonth: date.slice(0, 7) === monthKey(ym) };
    }));
  }
  return weeks;
}

/** API range [from, to) of the visible grid, in instants (the grid is at most 42 days, within the 62-day server limit). */
export function gridRange(ym: YearMonth, zone: string): { from: string; to: string } {
  const weeks = monthGrid(ym);
  const first = weeks[0][0].date;
  const last = weeks[weeks.length - 1][6].date;
  return { from: startOfZonedDay(first, zone), to: startOfZonedDay(addDays(last, 1), zone) };
}

/** Groups entries by calendar day (zone), each day sorted by time then title. Entries outside `allowed` days are dropped. */
export function groupByDay<S extends string>(entries: readonly CalendarEntry<S>[], zone: string): Map<string, CalendarEntry<S>[]> {
  const map = new Map<string, CalendarEntry<S>[]>();
  for (const e of entries) {
    const key = dayKeyInZone(e.at, zone);
    if (!key) continue;
    map.set(key, [...(map.get(key) ?? []), e]);
  }
  for (const [k, list] of map) map.set(k, [...list].sort((a, b) => a.at.localeCompare(b.at) || a.title.localeCompare(b.title)));
  return map;
}

/** Chronological list of the month (zone), oldest first. */
export function chronological<S extends string>(entries: readonly CalendarEntry<S>[], ym: YearMonth, zone: string): CalendarEntry<S>[] {
  return entries
    .filter((e) => dayKeyInZone(e.at, zone).slice(0, 7) === monthKey(ym))
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime() || a.title.localeCompare(b.title));
}

/** The REAL instant a campaign is placed at, or null (a draft has none). Order: planned date, then start, then completion. */
export function placementOf(c: { scheduledAt: string | null; startedAt: string | null; completedAt: string | null }): string | null {
  return c.scheduledAt ?? c.startedAt ?? c.completedAt ?? null;
}

export function dayHeading(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const wd = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return `${WEEKDAY_LABELS[wd]} ${d} de ${MONTH_LABELS[m - 1].toLowerCase()}`;
}
