import { z } from 'zod';
import type { Indicator } from './contact-views';

/**
 * M5.3-S3 (D-MKT-76) — Captation indicators of the Marketing dashboard. Everything is computed from stored data with the SAME filters
 * as the contacts list (a number always matches the list it links to). An indicator that cannot be computed reliably says so; it is
 * never shown as zero. There is no campaign attribution here (M7): «converted» only means that an external contact later got an account.
 */
export const CAPTATION_PERIOD_DAYS = [7, 30, 90] as const;
export type CaptationPeriodDays = (typeof CAPTATION_PERIOD_DAYS)[number];

export const captationStatsQuerySchema = z
  .object({
    days: z
      .preprocess((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int())
      .refine((n) => (CAPTATION_PERIOD_DAYS as readonly number[]).includes(n), 'Período no admitido')
      .default(30),
  })
  .strict();
export type CaptationStatsQuery = z.infer<typeof captationStatsQuerySchema>;

export interface ImportTotals {
  imports: number;
  totalRows: number;
  created: number;
  matched: number;
  duplicatesInFile: number;
  invalid: number;
  conflicts: number;
  suppressed: number;
  skipped: number;
}

export interface CaptationStats {
  generatedAt: string;
  period: { days: CaptationPeriodDays; from: string };
  /** External contacts: no account and at least one external capture (D-MKT-73). */
  totalExternal: Indicator<number>;
  incorporatedInPeriod: Indicator<number>;
  /** A LIVE confirmation request (not the ledger pending state, which survives an expired request). */
  pendingConfirmation: Indicator<number>;
  expiredRequests: Indicator<number>;
  confirmedExternal: Indicator<number>;
  eligibleExternal: Indicator<number>;
  /** External contacts that later got an account (evidence: a capture before `linkedAt`). NOT attributed to any campaign. */
  convertedToUsers: Indicator<number>;
  /** Channel of the first interaction of each external contact. */
  byChannel: Indicator<Array<{ source: string; count: number }>>;
  /** Contacts with at least one capture declaring that source (a contact can appear under several sources). */
  byDeclaredSource: Indicator<Array<{ source: string; count: number }>>;
  imports: Indicator<{ allTime: ImportTotals; inPeriod: ImportTotals }>;
  /** Conversion attributed to a campaign needs attribution data that does not exist yet. */
  campaignAttribution: { status: 'UNAVAILABLE'; reason: string };
}
