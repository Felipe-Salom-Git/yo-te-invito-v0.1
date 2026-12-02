/**
 * M5.3-S3 (D-MKT-76) — Pure view logic of the captation indicators (no React, no HTTP). Every tile links to the contacts list with the
 * SAME filters the server used to compute it, so the number and the list always agree. Nothing here computes an indicator.
 * Enlaces y textos de los indicadores de captación.
 */
import type { CaptationPeriodDays, CaptationStats, ContactFilters, ImportTotals } from '@yo-te-invito/shared';
import { contactsStateToParams } from './contactsView';

export const PERIOD_OPTIONS: { value: CaptationPeriodDays; label: string }[] = [
  { value: 7, label: 'Últimos 7 días' },
  { value: 30, label: 'Últimos 30 días' },
  { value: 90, label: 'Últimos 90 días' },
];

export const parsePeriod = (v: string | null | undefined): CaptationPeriodDays => (v === '7' ? 7 : v === '90' ? 90 : 30);

const href = (filters: ContactFilters): string => `/marketing/contactos?${contactsStateToParams({ filters }).toString()}`;

/** Where each indicator's number can be checked (the filters are exactly the ones used by the backend). */
export function captationLinks(s: Pick<CaptationStats, 'period'>): Record<'total' | 'incorporated' | 'pending' | 'expired' | 'confirmed' | 'eligible' | 'converted', string> {
  return {
    total: href({ population: 'EXTERNAL' }),
    incorporated: href({ population: 'EXTERNAL', createdFrom: s.period.from }),
    pending: href({ population: 'EXTERNAL', confirmation: 'PENDING' }),
    expired: href({ population: 'EXTERNAL', confirmation: 'EXPIRED' }),
    confirmed: href({ population: 'EXTERNAL', confirmation: 'CONFIRMED' }),
    eligible: href({ population: 'EXTERNAL', eligibleEmail: true }),
    converted: href({ population: 'CONVERTED' }),
  };
}

/** One line per import counter, in the order of the import report (counts only). */
export function importTotalsLines(t: ImportTotals): { label: string; value: number }[] {
  return [
    { label: 'Importaciones', value: t.imports },
    { label: 'Filas procesadas', value: t.totalRows },
    { label: 'Contactos creados', value: t.created },
    { label: 'Ya existentes', value: t.matched },
    { label: 'Duplicadas en el archivo', value: t.duplicatesInFile },
    { label: 'Inválidas', value: t.invalid },
    { label: 'Con conflicto', value: t.conflicts },
    { label: 'Suprimidas', value: t.suppressed },
    { label: 'Omitidas', value: t.skipped },
  ];
}

export const CAMPAIGN_ATTRIBUTION_NOTE = 'Convertido = un contacto externo que después creó una cuenta. No es una conversión atribuida a una campaña: eso todavía no está disponible.';
