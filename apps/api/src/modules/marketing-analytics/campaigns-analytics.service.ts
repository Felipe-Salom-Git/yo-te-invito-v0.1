import { Injectable } from '@nestjs/common';
import { type AnalyticsIndicator, type CampaignRow, type CampaignsAnalytics, type CountItem } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { AnalyticsWindow, InstantRange } from './analytics-window.service';

const CAMPAIGN_SCAN_LIMIT = 2000;
const UNIQUE_CONTACTS_LIMIT = 20_000;
const LATEST = 10;
const NO_OBJECTIVE = 'NONE';
const NO_OWNER = 'UNKNOWN';

const tally = (keys: Array<string | null>, label: (k: string) => string): CountItem[] => {
  const m = new Map<string, number>();
  for (const k of keys) m.set(k ?? NO_OBJECTIVE, (m.get(k ?? NO_OBJECTIVE) ?? 0) + 1);
  return [...m.entries()].map(([key, count]) => ({ key, label: label(key), count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
};

/**
 * M7-S2 (D-MKT-85) — Email campaign analytics. The unit is the COHORT of campaigns CREATED in the period, read in their CURRENT state
 * (the state history is not stored: no «completed in the period» is invented). Recipients are rows (one per campaign and contact);
 * retries and manual resends are kept apart and never added to the recipients; «accepted by SMTP» is not delivery; there are no opens,
 * clicks, tracking or attribution. Per-campaign detail stays in the existing results; the ids here let the interface link to them.
 * Campañas: cohorte de las creadas en el período; reintentos ≠ destinatarios; SMTP aceptado ≠ entrega.
 */
@Injectable()
export class CampaignsAnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async analytics(ctx: MarketingContext, w: AnalyticsWindow): Promise<CampaignsAnalytics> {
    const cohort = await this.cohort(ctx.tenantId, w.current);
    if (cohort.status !== 'OK') return { basis: 'COHORT_CREATED_IN_PERIOD', campaigns: cohort, delivery: cohort, unavailable: unavailable() };
    const previousCount = w.previous ? await this.prisma.marketingCampaign.count({ where: { tenantId: ctx.tenantId, createdAt: { gte: w.previous.gte, lt: w.previous.lt } } }) : null;
    const rows = cohort.value;
    const ids = rows.map((r) => r.id);
    const delivery = await this.delivery(ctx.tenantId, ids);
    const per = delivery.status === 'OK' ? delivery.perCampaign : new Map<string, { recipients: number; smtpAccepted: number }>();
    const status = (...s: string[]) => rows.filter((r) => s.includes(r.status)).length;
    const sum = (f: (r: (typeof rows)[number]) => number | null) => rows.reduce((t, r) => t + (f(r) ?? 0), 0);
    const latest: CampaignRow[] = [...rows]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, LATEST)
      .map((r) => ({ id: r.id, name: r.name, status: r.status, objective: r.objective, createdAt: r.createdAt.toISOString(), recipients: per.get(r.id)?.recipients ?? 0, smtpAccepted: per.get(r.id)?.smtpAccepted ?? 0 }));

    return {
      basis: 'COHORT_CREATED_IN_PERIOD',
      campaigns: {
        status: 'OK',
        value: {
          total: w.metric(rows.length, previousCount),
          byStatus: tally(rows.map((r) => r.status), (k) => k),
          byObjective: tally(rows.map((r) => r.objective), (k) => k),
          byOwner: tally(rows.map((r) => r.createdByName ?? NO_OWNER), (k) => (k === NO_OWNER ? 'Sin responsable' : k)),
          scheduled: status('SCHEDULED'),
          completed: status('COMPLETED'),
          partial: status('PARTIAL'),
          failed: status('FAILED'),
          cancelled: status('CANCELLED'),
          matching: sum((r) => r.matchingCount),
          eligible: sum((r) => r.eligibleCount),
          excluded: sum((r) => r.excludedCount),
          latest,
        },
      },
      delivery: delivery.status === 'OK' ? { status: 'OK', value: delivery.value } : delivery,
      unavailable: unavailable(),
    };
  }

  private async cohort(tenantId: string, r: InstantRange): Promise<AnalyticsIndicator<CampaignDbRow[]>> {
    const rows = await this.prisma.marketingCampaign.findMany({
      where: { tenantId, createdAt: { gte: r.gte, lt: r.lt } },
      select: { id: true, name: true, status: true, objective: true, createdByName: true, createdAt: true, matchingCount: true, eligibleCount: true, excludedCount: true },
      orderBy: { createdAt: 'desc' },
      take: CAMPAIGN_SCAN_LIMIT + 1,
    });
    if (rows.length > CAMPAIGN_SCAN_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'PERIOD_VOLUME_EXCEEDED', limit: CAMPAIGN_SCAN_LIMIT };
    return { status: 'OK', value: rows as CampaignDbRow[] };
  }

  private async delivery(tenantId: string, campaignIds: string[]): Promise<DeliveryResult> {
    const empty = { recipients: 0, uniqueContacts: 0, smtpAccepted: 0, failed: 0, uncertain: 0, skipped: 0, cancelled: 0, waiting: 0, retries: 0, manualResends: 0, unsubscribed: 0 };
    if (campaignIds.length === 0) return { status: 'OK', value: empty, perCampaign: new Map() };
    const where = { tenantId, campaignId: { in: campaignIds } };
    const [byStatus, byCampaign, unsubscribed, retried, contacts] = await Promise.all([
      this.prisma.marketingCampaignRecipient.groupBy({ by: ['status'], where, _count: { _all: true }, _sum: { resendCount: true } }),
      this.prisma.marketingCampaignRecipient.groupBy({ by: ['campaignId', 'status'], where, _count: { _all: true } }),
      this.prisma.marketingCampaignRecipient.count({ where: { ...where, unsubscribedAt: { not: null } } }),
      this.prisma.marketingCampaignRecipient.aggregate({ where: { ...where, attempts: { gt: 1 } }, _sum: { attempts: true }, _count: { _all: true } }),
      // Distinct contacts by a database GROUP BY (not `distinct`, which Prisma may resolve in memory); capped, never partial.
      this.prisma.marketingCampaignRecipient.groupBy({ by: ['contactId'], where, orderBy: { contactId: 'asc' }, take: UNIQUE_CONTACTS_LIMIT + 1 }),
    ]);
    const n = (s: string) => byStatus.find((g) => g.status === s)?._count._all ?? 0;
    const perCampaign = new Map<string, { recipients: number; smtpAccepted: number }>();
    for (const g of byCampaign) {
      const cur = perCampaign.get(g.campaignId) ?? { recipients: 0, smtpAccepted: 0 };
      perCampaign.set(g.campaignId, { recipients: cur.recipients + g._count._all, smtpAccepted: cur.smtpAccepted + (g.status === 'SENT' ? g._count._all : 0) });
    }
    return {
      status: 'OK',
      perCampaign,
      value: {
        recipients: byStatus.reduce((s, g) => s + g._count._all, 0),
        uniqueContacts: contacts.length > UNIQUE_CONTACTS_LIMIT ? null : contacts.length,
        smtpAccepted: n('SENT'),
        failed: n('FAILED'),
        uncertain: n('UNCERTAIN'),
        skipped: n('SKIPPED'),
        cancelled: n('CANCELLED'),
        waiting: n('PENDING') + n('SENDING'),
        // Attempts beyond the first, over the recipients that were retried (attempts > 1): never new recipients.
        retries: (retried._sum.attempts ?? 0) - retried._count._all,
        manualResends: byStatus.reduce((s, g) => s + (g._sum.resendCount ?? 0), 0),
        unsubscribed,
      },
    };
  }
}

interface CampaignDbRow {
  id: string;
  name: string;
  status: string;
  objective: string | null;
  createdByName: string | null;
  createdAt: Date;
  matchingCount: number | null;
  eligibleCount: number | null;
  excludedCount: number | null;
}

type DeliveryValue = Extract<CampaignsAnalytics['delivery'], { status: 'OK' }>['value'];
type DeliveryResult = { status: 'OK'; value: DeliveryValue; perCampaign: Map<string, { recipients: number; smtpAccepted: number }> };

function unavailable(): CampaignsAnalytics['unavailable'] {
  return {
    status: 'UNAVAILABLE',
    reason: 'Aperturas, clics, entrega efectiva y conversión atribuida no existen: no hay seguimiento ni eventos del proveedor. «Aceptado por SMTP» no significa entregado.',
  };
}
