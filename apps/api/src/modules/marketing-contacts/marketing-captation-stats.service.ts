import { Injectable } from '@nestjs/common';
import {
  CONTACT_ACQUISITION_SOURCES,
  MARKETING_CANDIDATE_LIMIT,
  todayCalendarDate,
  type CaptationPeriodDays,
  type CaptationStats,
  type ContactFilters,
  type ImportTotals,
  type Indicator,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { ResolvedContacts } from './marketing-contacts.service';
import { MarketingContactsService } from './marketing-contacts.service';

const DAY_MS = 86_400_000;
const ORDER = { sort: 'createdAt', direction: 'desc' } as const;
const IMPORT_SCAN_LIMIT = 2000;

const toIndicator = (r: ResolvedContacts): Indicator<number> =>
  r.complete ? { status: 'OK', value: r.total } : { status: 'NOT_COMPUTABLE', reason: r.reason, limit: r.limit };

const emptyTotals = (): ImportTotals => ({ imports: 0, totalRows: 0, created: 0, matched: 0, duplicatesInFile: 0, invalid: 0, conflicts: 0, suppressed: 0, skipped: 0 });

/**
 * M5.3-S3 (D-MKT-76) — Captation indicators. Each number reuses `MarketingContactsService.resolve` with the same filters as the
 * contacts list, so the figure on the dashboard and the list it links to always agree. Read-only; nothing here writes, sends or
 * attributes anything to a campaign (M7). Indicadores de captación: mismos filtros que el listado.
 */
@Injectable()
export class MarketingCaptationStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: MarketingContactsService,
  ) {}

  async stats(ctx: MarketingContext, days: CaptationPeriodDays, referenceDate?: Date): Promise<CaptationStats> {
    const now = referenceDate ?? new Date();
    const from = todayCalendarDate(new Date(now.getTime() - days * DAY_MS));
    const count = async (filters: ContactFilters): Promise<Indicator<number>> => toIndicator(await this.contacts.resolve(ctx.tenantId, filters, ORDER, 0, 0, now));
    const external = { population: 'EXTERNAL' } as const;

    const [totalExternal, incorporatedInPeriod, pendingConfirmation, expiredRequests, confirmedExternal, eligibleExternal, convertedToUsers] = await Promise.all([
      count(external),
      count({ ...external, createdFrom: from }),
      count({ ...external, confirmation: 'PENDING' }),
      count({ ...external, confirmation: 'EXPIRED' }),
      count({ ...external, confirmation: 'CONFIRMED' }),
      count({ ...external, eligibleEmail: true }),
      count({ population: 'CONVERTED' }),
    ]);

    const declared = await Promise.all(CONTACT_ACQUISITION_SOURCES.map(async (source) => ({ source, ind: await count({ ...external, declaredSource: source }) })));
    const byDeclaredSource: CaptationStats['byDeclaredSource'] = declared.every((d) => d.ind.status === 'OK')
      ? {
          status: 'OK',
          value: declared
            .flatMap((d) => (d.ind.status === 'OK' && d.ind.value > 0 ? [{ source: d.source, count: d.ind.value }] : []))
            .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source)),
        }
      : { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };

    return {
      generatedAt: now.toISOString(),
      period: { days, from },
      totalExternal,
      incorporatedInPeriod,
      pendingConfirmation,
      expiredRequests,
      confirmedExternal,
      eligibleExternal,
      convertedToUsers,
      byChannel: await this.byChannel(ctx.tenantId, now),
      byDeclaredSource,
      imports: await this.imports(ctx.tenantId, now, days),
      campaignAttribution: {
        status: 'UNAVAILABLE',
        reason: 'La atribución de registros a campañas todavía no existe (corresponde a las métricas avanzadas): no se atribuye un registro a la última campaña enviada.',
      },
    };
  }

  /** Channel of the FIRST interaction of each external contact; exact only while the external base fits the evaluation limit. */
  private async byChannel(tenantId: string, now: Date): Promise<CaptationStats['byChannel']> {
    const all = await this.contacts.resolve(tenantId, { population: 'EXTERNAL' }, ORDER, 0, MARKETING_CANDIDATE_LIMIT + 1, now);
    if (!all.complete || all.total > MARKETING_CANDIDATE_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };
    const summary = await this.contacts.interactionSummary(tenantId, all.rows.map((r) => r.id));
    const counts = new Map<string, number>();
    for (const r of all.rows) {
      const origin = summary.get(r.id)?.origin ?? 'SIN_DATO';
      counts.set(origin, (counts.get(origin) ?? 0) + 1);
    }
    return { status: 'OK', value: [...counts.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count || a.source.localeCompare(b.source)) };
  }

  /** Accumulated import counters (counts only: an import never stores personal values). */
  private async imports(tenantId: string, now: Date, days: number): Promise<CaptationStats['imports']> {
    const rows = await this.prisma.contactImport.findMany({
      where: { tenantId },
      select: { createdAt: true, totalRows: true, createdCount: true, matchedCount: true, duplicateInFileCount: true, invalidCount: true, conflictCount: true, suppressedCount: true, skippedCount: true },
      orderBy: [{ createdAt: 'desc' }],
      take: IMPORT_SCAN_LIMIT + 1,
    });
    if (rows.length > IMPORT_SCAN_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: IMPORT_SCAN_LIMIT };
    const since = now.getTime() - days * DAY_MS;
    const allTime = emptyTotals();
    const inPeriod = emptyTotals();
    for (const r of rows) {
      for (const t of r.createdAt.getTime() >= since ? [allTime, inPeriod] : [allTime]) {
        t.imports += 1;
        t.totalRows += r.totalRows;
        t.created += r.createdCount;
        t.matched += r.matchedCount;
        t.duplicatesInFile += r.duplicateInFileCount;
        t.invalid += r.invalidCount;
        t.conflicts += r.conflictCount;
        t.suppressed += r.suppressedCount;
        t.skipped += r.skippedCount;
      }
    }
    return { status: 'OK', value: { allTime, inPeriod } };
  }
}
