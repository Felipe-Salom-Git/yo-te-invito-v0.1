import { Injectable } from '@nestjs/common';
import type { MarketingCampaignRecipient } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CommercialEligibilityService } from '../consent/commercial-eligibility.service';
import { firstNameOf, sha256 } from './campaign-policy';

export type RecipientCheck = { ok: true; email: string; firstName: string | null } | { ok: false; skipReason: string };

/**
 * M5-S4 (D-MKT-47, D-MKT-22/31) — The check that runs IMMEDIATELY before EVERY send attempt (first attempts, retries, recovered
 * jobs and manual resends). It never trusts the materialization: it asks `CommercialEligibilityService` (the ledger is the only
 * source of consent; legacy opt-ins grant nothing and a legacy opt-out after the grant revokes it), and it verifies that the
 * recipient is still bound to the SAME e-mail identity (a changed address invalidates the recipient; it is never replaced).
 * A recipient who used the unsubscribe link is never sent to again.
 * Reevaluación inmediatamente antes de cada intento.
 */
@Injectable()
export class CampaignRecipientGuardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: CommercialEligibilityService,
  ) {}

  async check(recipient: Pick<MarketingCampaignRecipient, 'tenantId' | 'contactId' | 'identityId' | 'identityFingerprint' | 'unsubscribedAt'>): Promise<RecipientCheck> {
    const { tenantId, contactId } = recipient;
    if (recipient.unsubscribedAt) return { ok: false, skipReason: 'UNSUBSCRIBED_LINK' };
    // The link may have been used through ANOTHER campaign of the same contact (e.g. when the contact has no linked account to revoke).
    const other = await this.prisma.marketingCampaignRecipient.findFirst({ where: { tenantId, contactId, unsubscribedAt: { not: null } } });
    if (other) return { ok: false, skipReason: 'UNSUBSCRIBED_LINK' };

    const identity = await this.prisma.contactIdentity.findFirst({ where: { id: recipient.identityId, tenantId, contactId, type: 'EMAIL' } });
    if (!identity || identity.retiredAt || identity.anonymizedAt || sha256(identity.valueNormalized) !== recipient.identityFingerprint) {
      return { ok: false, skipReason: 'IDENTITY_CHANGED' };
    }
    const result = await this.eligibility.evaluate(tenantId, contactId, 'EMAIL');
    if (!result.eligible) return { ok: false, skipReason: result.reasons[0] ?? 'NOT_ELIGIBLE' };
    // The evaluator looks at the CURRENT primary identity: it must be the one this recipient was bound to.
    if (result.identityId !== recipient.identityId) return { ok: false, skipReason: 'IDENTITY_CHANGED' };
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, tenantId } });
    return { ok: true, email: identity.valueNormalized, firstName: firstNameOf(contact?.fullName) };
  }
}
