import { randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { MarketingCampaign, Prisma } from '@prisma/client';
import { CAMPAIGN_MAX_RECIPIENTS, maskEmail, segmentFiltersSchema, type ContactFilters } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ELIGIBILITY_LOT_SIZE, ContactEligibilityBatchService } from '../marketing-contacts/contact-eligibility-batch.service';
import { MarketingContactsService } from '../marketing-contacts/marketing-contacts.service';
import { CampaignConfigService } from './campaign-config';
import { CampaignError } from './campaign-errors';
import { contentHashOf, sha256 } from './campaign-policy';
import { deriveUnsubscribeToken, hashUnsubscribeToken } from './campaign-token.util';

const ORDER = { sort: 'createdAt', direction: 'asc' } as const;
const INSERT_LOT = 500;

export interface MaterializationResult {
  matching: number | null;
  eligible: number;
  excluded: number | null;
  excludedReasons: Record<string, number> | null;
  recipients: number;
}

function lots<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Integrity of what the person confirmed: the frozen content and filters must still hash to what was recorded. A mismatch means the
 * row was altered outside the application (or by a bug): the campaign is NOT executed.
 */
export function verifyFrozenIntegrity(c: Pick<MarketingCampaign, 'frozenContent' | 'contentHash' | 'frozenFilters' | 'filtersHash'>): boolean {
  if (!c.frozenContent || !c.contentHash || !c.frozenFilters || !c.filtersHash) return false;
  return contentHashOf(c.frozenContent) === c.contentHash && contentHashOf(c.frozenFilters) === c.filtersHash;
}

/**
 * M5-S4 (D-MKT-47) — Materialises the recipients of a campaign when it STARTS, from the FROZEN filters (never from the segment as it
 * is now). It reuses the M4 query and batch-eligibility services (the same pure functions as the single evaluator) and keeps the
 * counters: matching, eligible, excluded and the exclusion reasons (counts only, no personal data). Each recipient is bound to the
 * CONCRETE identity that was selected (id + fingerprint); the e-mail itself is not copied. Re-running it is safe (unique
 * (campaign, contact) + skip duplicates). Materializa los destinatarios al iniciar, desde los filtros congelados.
 */
@Injectable()
export class CampaignAudienceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: MarketingContactsService,
    private readonly batch: ContactEligibilityBatchService,
    private readonly cfg: CampaignConfigService,
  ) {}

  async materialize(campaign: MarketingCampaign, now: Date = new Date()): Promise<MaterializationResult> {
    if (!verifyFrozenIntegrity(campaign)) throw new CampaignError('INVALID_CONTENT', { reason: 'INTEGRITY' });
    const secret = this.cfg.get().unsubscribeSecret;
    if (!secret) throw new CampaignError('SENDING_BLOCKED', { blockers: ['NO_UNSUBSCRIBE_SECRET'] });
    const parsed = segmentFiltersSchema.safeParse(campaign.frozenFilters);
    if (!parsed.success) throw new CampaignError('AUDIENCE_REQUIRED');
    const filters: ContactFilters = parsed.data;
    const tenantId = campaign.tenantId;

    // Eligible now (explicit consent, verified identity, 18+, no suppression, active account, no staff...), by the M4 services.
    const eligible =
      filters.eligibleEmail === false
        ? ({ complete: true, total: 0, rows: [] } as const)
        : await this.contacts.resolve(tenantId, { ...filters, eligibleEmail: true }, ORDER, 0, CAMPAIGN_MAX_RECIPIENTS + 1, now);
    if (!eligible.complete) throw new CampaignError('AUDIENCE_INCOMPLETE');
    if (eligible.total > CAMPAIGN_MAX_RECIPIENTS) throw new CampaignError('AUDIENCE_TOO_LARGE');

    // Counters: how many matched, and why the others were left out (counts only).
    const matching = await this.contacts.resolve(tenantId, filters, ORDER, 0, 0, now);
    let excludedReasons: Record<string, number> | null = null;
    let matchingTotal: number | null = null;
    if (matching.complete) {
      matchingTotal = matching.total;
      if (matching.total <= CAMPAIGN_MAX_RECIPIENTS) excludedReasons = await this.reasonsOfExcluded(tenantId, filters, eligible.rows.map((r) => r.id), now);
    }

    // Bind each recipient to the concrete primary e-mail identity that made it eligible.
    const ids = eligible.rows.map((r) => r.id);
    const identities = new Map<string, { id: string; valueNormalized: string }>();
    for (const lot of lots(ids, ELIGIBILITY_LOT_SIZE)) {
      const rows = await this.prisma.contactIdentity.findMany({ where: { tenantId, contactId: { in: lot }, type: 'EMAIL', isPrimary: true, retiredAt: null } });
      for (const r of rows) identities.set(r.contactId, { id: r.id, valueNormalized: r.valueNormalized });
    }
    const data: Prisma.MarketingCampaignRecipientCreateManyInput[] = [];
    for (const contact of eligible.rows) {
      const identity = identities.get(contact.id);
      if (!identity) continue; // lost its primary identity between the two reads: not eligible any more
      const id = randomUUID();
      data.push({
        id,
        tenantId,
        campaignId: campaign.id,
        contactId: contact.id,
        identityId: identity.id,
        identityFingerprint: sha256(identity.valueNormalized),
        targetHint: maskEmail(identity.valueNormalized) ?? '***',
        messageKey: `m${randomBytes(15).toString('hex')}`,
        // Every pending recipient is due from now: the reconciler (not an in-memory timer) drives the dispatch.
        nextAttemptAt: now,
        unsubscribeTokenHash: hashUnsubscribeToken(deriveUnsubscribeToken(secret, id)),
      });
    }
    for (const lot of lots(data, INSERT_LOT)) {
      await this.prisma.marketingCampaignRecipient.createMany({ data: lot, skipDuplicates: true });
    }
    const recipients = await this.prisma.marketingCampaignRecipient.count({ where: { tenantId, campaignId: campaign.id } });
    const excluded = matchingTotal === null ? null : Math.max(0, matchingTotal - recipients);
    return { matching: matchingTotal, eligible: eligible.total, excluded, excludedReasons, recipients };
  }

  /** Counts of exclusion reasons for a calculation that fits the technical limit; null when it cannot be completed (never a partial table). */
  async excludedReasonsFor(tenantId: string, filters: ContactFilters, now: Date = new Date()): Promise<Record<string, number> | null> {
    if (filters.eligibleEmail === false) return null;
    const eligible = await this.contacts.resolve(tenantId, { ...filters, eligibleEmail: true }, ORDER, 0, CAMPAIGN_MAX_RECIPIENTS + 1, now);
    if (!eligible.complete || eligible.total > CAMPAIGN_MAX_RECIPIENTS) return null;
    const all = await this.contacts.resolve(tenantId, filters, ORDER, 0, 0, now);
    if (!all.complete || all.total > CAMPAIGN_MAX_RECIPIENTS) return null;
    return this.reasonsOfExcluded(tenantId, filters, eligible.rows.map((r) => r.id), now);
  }

  private async reasonsOfExcluded(tenantId: string, filters: ContactFilters, eligibleIds: string[], now: Date): Promise<Record<string, number>> {
    const all = await this.contacts.resolve(tenantId, filters, ORDER, 0, CAMPAIGN_MAX_RECIPIENTS, now);
    if (!all.complete) return {};
    const keep = new Set(eligibleIds);
    const excludedIds = all.rows.map((r) => r.id).filter((id) => !keep.has(id));
    const out: Record<string, number> = {};
    if (excludedIds.length === 0) return out;
    const evals = await this.batch.evaluate(tenantId, excludedIds, ['EMAIL'], now);
    for (const id of excludedIds) {
      const reasons = evals.get(id)?.EMAIL?.result.reasons ?? ['CONTACT_NOT_FOUND'];
      for (const reason of reasons) out[reason] = (out[reason] ?? 0) + 1;
    }
    return out;
  }
}
