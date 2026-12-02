import { Injectable } from '@nestjs/common';
import { MARKETING_CANDIDATE_LIMIT, type Indicator, type MarketingContactStats } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import type { ResolvedContacts } from './marketing-contacts.service';
import { MarketingContactsService } from './marketing-contacts.service';

const DAY_MS = 86_400_000;
const ORDER = { sort: 'createdAt', direction: 'desc' } as const;

function toIndicator(r: ResolvedContacts): Indicator<number> {
  return r.complete ? { status: 'OK', value: r.total } : { status: 'NOT_COMPUTABLE', reason: r.reason, limit: r.limit };
}

/**
 * M4-S4 (D-MKT-36) — Real indicators of the Marketing dashboard. Everything is computed from stored data (no invented metric,
 * no campaign performance). An indicator that cannot be computed reliably says so (`NOT_COMPUTABLE`); it is never shown as zero.
 *
 * - `totalContacts` counts CONTACTS of the base, not registered users: the link User↔Contact is lazy and has no backfill.
 * - «Sin consentimiento» = contacts whose Email consent is neither granted, revoked nor suppressed (none, pending request or
 *   unconfirmed legacy preference): computed as total − granted − revoked − suppressed (the statuses are mutually exclusive).
 * - Indicators that need the consent state reuse the SAME filters as the contacts list, so a number on the dashboard and the list
 *   it links to always agree.
 */
@Injectable()
export class MarketingStatsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: MarketingContactsService,
  ) {}

  async stats(ctx: MarketingContext, referenceDate?: Date): Promise<MarketingContactStats> {
    const now = referenceDate ?? new Date();
    const live = { tenantId: ctx.tenantId, deletedAt: null, anonymizedAt: null };
    const [totalContacts, newLast30Days, linkedToAccount] = await Promise.all([
      this.prisma.contact.count({ where: live }),
      this.prisma.contact.count({ where: { ...live, createdAt: { gte: new Date(now.getTime() - 30 * DAY_MS) } } }),
      this.prisma.contact.count({ where: { ...live, linkedUserId: { not: null } } }),
    ]);

    const email = { consentChannel: 'EMAIL' } as const;
    const [eligible, granted, revoked, suppressed, birthdays] = await Promise.all([
      this.contacts.resolve(ctx.tenantId, { eligibleEmail: true }, ORDER, 0, 0, now),
      this.contacts.resolve(ctx.tenantId, { ...email, consentStatus: 'GRANTED' }, ORDER, 0, 0, now),
      this.contacts.resolve(ctx.tenantId, { ...email, consentStatus: 'REVOKED' }, ORDER, 0, 0, now),
      this.contacts.resolve(ctx.tenantId, { ...email, consentStatus: 'SUPPRESSED' }, ORDER, 0, 0, now),
      this.contacts.resolve(ctx.tenantId, { eligibleEmail: true, upcomingBirthdayDays: 30 }, ORDER, 0, 0, now),
    ]);

    const withoutConsentEmail: Indicator<number> =
      granted.complete && revoked.complete && suppressed.complete
        ? { status: 'OK', value: Math.max(0, totalContacts - granted.total - revoked.total - suppressed.total) }
        : { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };

    return {
      generatedAt: now.toISOString(),
      totalContacts,
      newLast30Days,
      linkedToAccount,
      withoutAccount: totalContacts - linkedToAccount,
      sources: await this.sources(ctx.tenantId, live, totalContacts),
      eligibleEmail: toIndicator(eligible),
      withoutConsentEmail,
      revokedEmail: toIndicator(revoked),
      upcomingBirthdaysEligibleEmail: toIndicator(birthdays),
      whatsapp: { status: 'UNAVAILABLE', reason: 'Todavía no hay proveedor ni verificación de teléfono.' },
    };
  }

  /** Origin of every contact (source of its first interaction); exact only while the whole base fits the evaluation limit. */
  private async sources(tenantId: string, live: object, total: number): Promise<MarketingContactStats['sources']> {
    if (total > MARKETING_CANDIDATE_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };
    const rows = await this.prisma.contact.findMany({ where: live, select: { id: true }, take: MARKETING_CANDIDATE_LIMIT + 1 });
    if (rows.length > MARKETING_CANDIDATE_LIMIT) return { status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };
    const summary = await this.contacts.interactionSummary(tenantId, rows.map((r) => r.id));
    const counts = new Map<string | null, number>();
    for (const r of rows) {
      const origin = summary.get(r.id)?.origin ?? null;
      counts.set(origin, (counts.get(origin) ?? 0) + 1);
    }
    const value = [...counts.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count || String(a.source).localeCompare(String(b.source)));
    return { status: 'OK', value };
  }
}
