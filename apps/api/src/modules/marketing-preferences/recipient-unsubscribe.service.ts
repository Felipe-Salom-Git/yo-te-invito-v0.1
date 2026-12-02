import { Injectable } from '@nestjs/common';
import {
  buildMarketingUnsubscribePreview,
  buildMarketingUnsubscribeResult,
  type PublicMarketingUnsubscribePreview,
  type PublicMarketingUnsubscribeResponse,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { hashUnsubscribeToken } from '../marketing-campaigns/campaign-token.util';
import { ConsentOptOutService } from '../consent/consent-opt-out.service';

/**
 * M5-S4 (D-MKT-47, D-MKT-28/31) — Unsubscribe link of a Marketing CAMPAIGN recipient. Public (no session), idempotent and
 * independent of the campaign state. The token is only looked up by its HASH (never stored raw). The revocation goes through the
 * SAME `ConsentOptOutService` as the legacy token and the account preferences: ledger event + legacy flag + pending intents in ONE
 * transaction, and a revocation is honoured even if the ledger cannot record it (D-MKT-31). The recipient is marked so that no
 * campaign ever sends to it again. Baja pública por token de destinatario de campaña.
 */
@Injectable()
export class RecipientUnsubscribeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly optOut: ConsentOptOutService,
  ) {}

  private find(token: string) {
    return this.prisma.marketingCampaignRecipient.findFirst({ where: { unsubscribeTokenHash: hashUnsubscribeToken(token) } });
  }

  /** `null` when the token does not belong to any recipient (the caller answers like for any invalid link). */
  async preview(token: string): Promise<PublicMarketingUnsubscribePreview | null> {
    const recipient = await this.find(token);
    if (!recipient) return null;
    return buildMarketingUnsubscribePreview(recipient.unsubscribedAt === null);
  }

  async unsubscribe(token: string): Promise<PublicMarketingUnsubscribeResponse | null> {
    const recipient = await this.find(token);
    if (!recipient) return null;
    const now = new Date();
    let changed = false;
    const markRecipient = async (tx: Pick<PrismaService, 'marketingCampaignRecipient'>) => {
      const res = await tx.marketingCampaignRecipient.updateMany({ where: { id: recipient.id, unsubscribedAt: null }, data: { unsubscribedAt: now } });
      if (res.count === 1) changed = true;
    };
    const contact = await this.prisma.contact.findFirst({ where: { id: recipient.contactId, tenantId: recipient.tenantId } });
    if (contact?.linkedUserId) {
      const userId = contact.linkedUserId;
      await this.optOut.recordOptOut({
        tenantId: recipient.tenantId,
        userId,
        source: 'UNSUBSCRIBE_TOKEN',
        legacyWrite: async (tx) => {
          await markRecipient(tx as never);
          // Legacy flag off (never on): keeps the legacy engine and the ledger consistent; it never writes an opt-in.
          await tx.userMarketingPreference.updateMany({ where: { userId, tenantId: recipient.tenantId, emailOptIn: true }, data: { emailOptIn: false, emailOptOutAt: now, source: 'UNSUBSCRIBE' } });
        },
      });
    } else {
      // No account to revoke through: the recipient mark alone stops every campaign (the send guard checks it).
      await markRecipient(this.prisma);
    }
    return buildMarketingUnsubscribeResult(changed || recipient.unsubscribedAt === null);
  }
}
