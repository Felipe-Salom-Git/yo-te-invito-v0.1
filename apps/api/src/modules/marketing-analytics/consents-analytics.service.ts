import { Injectable } from '@nestjs/common';
import { DOI_SOURCE_CHANNELS, buildSeries, type AnalyticsIndicator, type ConsentsAnalytics, type CountItem, type EventMetric } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { MarketingContactsService } from '../marketing-contacts/marketing-contacts.service';
import { toAnalyticsIndicator } from './contacts-analytics.service';
import { SERIES_ROW_LIMIT, type AnalyticsWindow, type InstantRange } from './analytics-window.service';
import { sumExcludedReasons } from './excluded-reasons.util';

const ORDER = { sort: 'createdAt', direction: 'desc' } as const;
const CAMPAIGN_SCAN_LIMIT = 2000;
const ACTOR_LABELS: Record<string, string> = { SUBJECT: 'El propio titular', ADMIN: 'Equipo interno', SYSTEM: 'Sistema' };
const CHANNEL_LABELS: Record<string, string> = { EMAIL: 'Email', WHATSAPP: 'WhatsApp' };

interface LedgerRow {
  occurredAt: Date;
  action: string;
  channel: string;
  sourceChannel: string;
  actorType: string;
}

const inRange = (d: Date, r: InstantRange) => d.getTime() >= r.gte.getTime() && d.getTime() < r.lt.getTime();

/**
 * M7-S2 (D-MKT-80/85) — Consent analytics. The ledger (`CommercialConsentEvent`) is the source of truth: the stocks use the SAME filters
 * as the CRM (`consentStatus`), the events are counted by `action` and `occurredAt`. A lapsed confirmation request is never a live
 * pending one (see the captation cohort) and nobody revoked or suppressed is ever shown as eligible. This service only READS: Analysis
 * cannot change a consent. The stock history is NOT reconstructed (the ledger gives events, not a reliable historical stock).
 * Consentimientos: el libro es la fuente de verdad; solo lectura; sin reconstrucción del stock histórico.
 */
@Injectable()
export class ConsentsAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: MarketingContactsService,
  ) {}

  async analytics(ctx: MarketingContext, w: AnalyticsWindow): Promise<ConsentsAnalytics> {
    const email = { consentChannel: 'EMAIL' } as const;
    const stock = (consentStatus: 'GRANTED' | 'REVOKED' | 'SUPPRESSED') => this.contacts.resolve(ctx.tenantId, { ...email, consentStatus }, ORDER, 0, 0, w.now);
    const [granted, revoked, suppressed, events, exclusionReasons] = await Promise.all([stock('GRANTED'), stock('REVOKED'), stock('SUPPRESSED'), this.events(ctx, w), this.reasons(ctx, w)]);
    return {
      stock: {
        granted: toAnalyticsIndicator(granted),
        revoked: toAnalyticsIndicator(revoked),
        suppressed: toAnalyticsIndicator(suppressed),
        whatsapp: { status: 'UNAVAILABLE', reason: 'Todavía no hay proveedor ni verificación de teléfono (M6).' },
      },
      events,
      exclusionReasons,
      stockHistory: {
        status: 'UNAVAILABLE',
        reason: 'El libro registra eventos, no el estado vigente en cada fecha pasada: no se reconstruye la evolución del stock ni se usa el valor actual como pasado.',
      },
    };
  }

  /** Counts of ledger events of the EMAIL channel (headline) in the period and, when comparable, in the previous one. */
  private async events(ctx: MarketingContext, w: AnalyticsWindow): Promise<ConsentsAnalytics['events']> {
    const from = (w.previous ?? w.current).gte;
    const rows: LedgerRow[] = await this.prisma.commercialConsentEvent.findMany({
      where: { tenantId: ctx.tenantId, occurredAt: { gte: from, lt: w.current.lt } },
      select: { occurredAt: true, action: true, channel: true, sourceChannel: true, actorType: true },
      take: SERIES_ROW_LIMIT + 1,
    });
    if (rows.length > SERIES_ROW_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'PERIOD_VOLUME_EXCEEDED', limit: SERIES_ROW_LIMIT };

    const email = rows.filter((r) => r.channel === 'EMAIL');
    const count = (r: InstantRange | null, pred: (x: LedgerRow) => boolean): number | null => (r ? email.filter((x) => inRange(x.occurredAt, r) && pred(x)).length : null);
    const metric = (pred: (x: LedgerRow) => boolean): EventMetric => w.metric(count(w.current, pred) ?? 0, count(w.previous, pred));
    const action = (a: string) => (x: LedgerRow) => x.action === a;
    const inCurrent = (pred: (x: LedgerRow) => boolean) => rows.filter((x) => inRange(x.occurredAt, w.current) && pred(x));
    const tally = (items: LedgerRow[], key: (x: LedgerRow) => string, labels: Record<string, string>): CountItem[] => {
      const m = new Map<string, number>();
      for (const x of items) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
      return [...m.entries()].map(([k, c]) => ({ key: k, label: labels[k] ?? k, count: c })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    };
    const series = (a: string) => buildSeries(w.period, w.period.granularity, email.filter((x) => x.action === a && inRange(x.occurredAt, w.current)).map((x) => x.occurredAt));

    return {
      status: 'OK',
      value: {
        granted: metric(action('GRANTED')),
        revoked: metric(action('REVOKED')),
        suppressed: metric(action('SUPPRESSED')),
        suppressionLifted: metric(action('SUPPRESSION_LIFTED')),
        requested: metric(action('REQUESTED')),
        doubleOptInConfirmed: metric((x) => x.action === 'GRANTED' && x.sourceChannel === DOI_SOURCE_CHANNELS.CONFIRM),
        byChannel: tally(inCurrent((x) => x.action === 'GRANTED'), (x) => x.channel, CHANNEL_LABELS),
        revokedByActor: tally(inCurrent((x) => x.channel === 'EMAIL' && x.action === 'REVOKED'), (x) => x.actorType, ACTOR_LABELS),
        grantedSeries: series('GRANTED'),
        revokedSeries: series('REVOKED'),
      },
    };
  }

  /** Reasons the campaign engine excluded recipients, summed over the campaigns created in the period (already stored per campaign). */
  private async reasons(ctx: MarketingContext, w: AnalyticsWindow): Promise<AnalyticsIndicator<CountItem[]>> {
    const rows = await this.prisma.marketingCampaign.findMany({
      where: { tenantId: ctx.tenantId, createdAt: { gte: w.current.gte, lt: w.current.lt } },
      select: { excludedReasons: true },
      take: CAMPAIGN_SCAN_LIMIT + 1,
    });
    if (rows.length > CAMPAIGN_SCAN_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'PERIOD_VOLUME_EXCEEDED', limit: CAMPAIGN_SCAN_LIMIT };
    return { status: 'OK', value: sumExcludedReasons(rows.map((r) => r.excludedReasons)) };
  }
}
