'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { MarketingCampaignObjective, MarketingCampaignStatus } from '@yo-te-invito/shared';
import { Button, EmptyState, QueryError, SectionTitle, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import {
  CALENDAR_DEFAULT_ZONE,
  MONTH_LABELS,
  WEEKDAY_LABELS,
  chronological,
  dayHeading,
  gridRange,
  groupByDay,
  monthGrid,
  monthKey,
  monthOfDay,
  placementOf,
  shiftMonth,
  todayKey,
  type CalendarEntry,
  type YearMonth,
} from '@/lib/marketing/calendarGrid';
import { CAMPAIGN_STATUS_LABELS, CAMPAIGN_STATUS_TONE, OBJECTIVE_FILTER_OPTIONS, formatInZone, objectiveLabel, parseObjectiveFilter } from '@/lib/marketing/campaignsView';
import { MARKETING_CAMPAIGN_STATUSES } from '@yo-te-invito/shared';
import { useCampaignCalendar, useCampaignCapabilities } from '@/lib/query/marketing-campaigns';
import { SendingNotice, SkeletonRows, SupervisionNotice } from '../campaigns/CampaignBits';
import { useMarketingIdentity } from '../MarketingIdentityContext';

type Entry = CalendarEntry<MarketingCampaignStatus>;

function parseMonth(raw: string | null, fallback: YearMonth): YearMonth {
  const m = /^(\d{4})-(\d{2})$/.exec(raw ?? '');
  if (!m) return fallback;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year: Number(m[1]), month } : fallback;
}

function Chip({ e, zone, compact }: { e: Entry; zone: string; compact?: boolean }) {
  return (
    <Link href={e.href} className={`block truncate rounded border px-1.5 py-0.5 text-xs ${CAMPAIGN_STATUS_TONE[e.status]}`} title={`${e.title} · ${CAMPAIGN_STATUS_LABELS[e.status]} · Objetivo: ${objectiveLabel(e.objective as MarketingCampaignObjective | null)} · ${formatInZone(e.at, zone)}`}>
      {compact ? '' : `${formatInZone(e.at, zone).slice(-5)} `}{e.title}
    </Link>
  );
}

function Legend() {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Referencias de estado">
      {MARKETING_CAMPAIGN_STATUSES.filter((s) => s !== 'DRAFT').map((s) => (
        <li key={s} className={`rounded-full border px-2 py-0.5 text-xs ${CAMPAIGN_STATUS_TONE[s]}`}>{CAMPAIGN_STATUS_LABELS[s]}</li>
      ))}
    </ul>
  );
}

/**
 * Planning calendar (M5.1-S4): month grid + chronological list, built with Date/Intl only (no library). Dates are placed in the
 * campaign time zone and only when REAL (scheduled / started / completed): a draft has none and never appears. No recurrence.
 * Calendario de planificación: cuadrícula mensual y listado cronológico.
 */
export function CalendarPageClient() {
  const identity = useMarketingIdentity();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const caps = useCampaignCapabilities(identity.id);
  const zone = caps.data?.defaultTimezone ?? CALENDAR_DEFAULT_ZONE;
  const today = todayKey(zone);
  const ym = parseMonth(search?.get('mes') ?? null, monthOfDay(today));
  const view = search?.get('vista') === 'lista' ? 'lista' : 'mes';
  const objectiveFilter = parseObjectiveFilter(search?.get('objetivo') ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const cal = useCampaignCalendar(identity.id, gridRange(ym, zone));

  const go = (next: YearMonth, v: 'mes' | 'lista' = view) => {
    setSelected(null);
    const p = new URLSearchParams();
    p.set('mes', monthKey(next));
    if (objectiveFilter) p.set('objetivo', objectiveFilter);
    if (v === 'lista') p.set('vista', 'lista');
    router.replace(`${pathname}?${p.toString()}`);
  };

  const entries: Entry[] = (cal.data?.items ?? []).flatMap((c) => {
    const at = placementOf(c);
    if (objectiveFilter && (objectiveFilter === 'NONE' ? c.objective !== null : c.objective !== objectiveFilter)) return [];
    return at ? [{ id: c.id, title: c.name, status: c.status, at, channel: 'EMAIL' as const, href: `/marketing/campanas/${encodeURIComponent(c.id)}`, mine: c.mine, objective: c.objective }] : [];
  });
  const byDay = groupByDay(entries, zone);
  const list = chronological(entries, ym, zone);
  const weeks = monthGrid(ym);
  const dayEntries = selected ? byDay.get(selected) ?? [] : [];

  return (
    <div className="space-y-5">
      <header>
        <SectionTitle>Calendario de Marketing</SectionTitle>
        <p className="mt-1 max-w-3xl text-sm text-text-muted">Campañas Email con fecha real de envío, en la zona horaria {zone}. Los borradores sin fecha no aparecen. Para reprogramar, abrí la campaña.</p>
      </header>
      <SupervisionNotice />
      <SendingNotice />

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => go(shiftMonth(ym, -1))} aria-label="Mes anterior">←</Button>
        <h2 className="min-w-[10rem] text-center text-lg font-medium text-text" aria-live="polite">{MONTH_LABELS[ym.month - 1]} {ym.year}</h2>
        <Button size="sm" variant="outline" onClick={() => go(shiftMonth(ym, 1))} aria-label="Mes siguiente">→</Button>
        <Button size="sm" variant="outline" onClick={() => go(monthOfDay(today))}>Hoy</Button>
        <div className="w-48">
          <Select
            label="Objetivo"
            value={objectiveFilter ?? ''}
            onChange={(e) => {
              const p = new URLSearchParams();
              p.set('mes', monthKey(ym));
              if (view === 'lista') p.set('vista', 'lista');
              const o = parseObjectiveFilter(e.target.value);
              if (o) p.set('objetivo', o);
              router.replace(`${pathname}?${p.toString()}`);
            }}
            options={OBJECTIVE_FILTER_OPTIONS}
          />
        </div>
        <div className="ml-auto inline-flex overflow-hidden rounded border border-border" role="group" aria-label="Vista">
          {(['mes', 'lista'] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => go(ym, v)} className={`px-3 py-1.5 text-sm ${view === v ? 'bg-bg-muted text-text' : 'text-text-muted hover:bg-bg-muted/60'}`}>{v === 'mes' ? 'Mes' : 'Lista'}</button>
          ))}
        </div>
      </div>
      <Legend />

      {cal.isError ? (
        <QueryError message={getErrorMessage(cal.error)} onRetry={() => cal.refetch()} />
      ) : cal.isLoading ? (
        <SkeletonRows rows={3} label="Cargando calendario" />
      ) : (
        <>
          {cal.data?.truncated ? <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200" role="status">Este período tiene más campañas de las que se pueden mostrar: el calendario está incompleto. Usá el listado de campañas con filtros de fecha.</p> : null}
          {view === 'mes' ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] table-fixed border-collapse" role="grid" aria-label={`${MONTH_LABELS[ym.month - 1]} ${ym.year}`}>
                <thead>
                  <tr>{WEEKDAY_LABELS.map((d) => <th key={d} scope="col" className="border border-border bg-bg-muted/40 py-1 text-xs font-medium text-text-muted">{d}</th>)}</tr>
                </thead>
                <tbody>
                  {weeks.map((week) => (
                    <tr key={week[0].date}>
                      {week.map((d) => {
                        const list = byDay.get(d.date) ?? [];
                        const isSel = selected === d.date;
                        return (
                          <td key={d.date} className={`h-24 border border-border p-1 align-top ${d.inMonth ? '' : 'bg-bg-muted/20 opacity-60'} ${isSel ? 'ring-2 ring-primary' : ''}`}>
                            <button type="button" onClick={() => setSelected(isSel ? null : d.date)} aria-pressed={isSel} aria-label={`${dayHeading(d.date)}: ${list.length === 0 ? 'sin campañas' : `${list.length} campaña${list.length === 1 ? '' : 's'}`}`} className={`mb-1 block w-full rounded text-left text-xs ${d.date === today ? 'font-bold text-primary' : 'text-text-muted'}`}>
                              {Number(d.date.slice(8))}
                            </button>
                            <div className="space-y-0.5">
                              {list.slice(0, 2).map((e) => <Chip key={e.id} e={e} zone={zone} compact />)}
                              {list.length > 2 ? <button type="button" onClick={() => setSelected(d.date)} className="text-xs text-text-muted underline">+{list.length - 2} más</button> : null}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : list.length === 0 ? (
            <EmptyState title="No hay campañas con fecha en este mes" description="Probá con otro mes o programá una campaña desde su detalle." />
          ) : (
            <ol className="space-y-2" aria-label="Campañas del mes en orden cronológico">
              {list.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-bg-muted/30 px-3 py-2 text-sm">
                  <span className="w-44 shrink-0 text-text-muted">{formatInZone(e.at, zone)}</span>
                  <Link href={e.href} className="min-w-0 flex-1 truncate font-medium text-text hover:underline">{e.title}</Link>
                  <span className="rounded-full border border-border px-2 py-0.5 text-xs text-text-muted">{objectiveLabel(e.objective as MarketingCampaignObjective | null)}</span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${CAMPAIGN_STATUS_TONE[e.status]}`}>{CAMPAIGN_STATUS_LABELS[e.status]}</span>
                </li>
              ))}
            </ol>
          )}
          {view === 'mes' && selected ? (
            <section className="space-y-2 rounded-xl border border-border p-4" aria-label={`Campañas del ${dayHeading(selected)}`}>
              <h3 className="font-medium text-text">{dayHeading(selected)}</h3>
              {dayEntries.length === 0 ? <p className="text-sm text-text-muted">No hay campañas con fecha este día.</p> : (
                <ul className="space-y-1">{dayEntries.map((e) => <li key={e.id}><Chip e={e} zone={zone} /></li>)}</ul>
              )}
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
