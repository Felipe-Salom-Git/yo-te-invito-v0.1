import { Injectable, Logger } from '@nestjs/common';
import type { MarketingCampaignRecipient, Prisma } from '@prisma/client';
import {
  buildMarketingUnsubscribePreview,
  buildMarketingUnsubscribeResult,
  type PublicMarketingUnsubscribePreview,
  type PublicMarketingUnsubscribeResponse,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { hashUnsubscribeToken } from '../marketing-campaigns/campaign-token.util';
import { ConsentOptOutService } from '../consent/consent-opt-out.service';
import { ConsentService } from '../consent/consent.service';
import { ConsentDomainError } from '../consent/consent.util';

type Tx = Prisma.TransactionClient;

/** Code stored on a confirmation request that the holder's unsubscribe made void (the column is free text, no enum). */
const REQUEST_REVOKED_CODE = 'REVOKED_BY_HOLDER';

export type ExternalRevocationOutcome = 'REVOKED' | 'NOOP' | 'LEDGER_UNAVAILABLE';

/**
 * M5-S4 (D-MKT-47, D-MKT-28/31) + M5.3-H12 (D-MKT-80) — Unsubscribe link of a Marketing CAMPAIGN recipient. Public (no session),
 * idempotent and independent of the campaign state. The token is only looked up by its HASH (never stored raw).
 *
 * - Contact WITH a linked account: the revocation goes through the same `ConsentOptOutService` as the legacy token and the account
 *   preferences (ledger event + legacy flag + pending intents in ONE transaction).
 * - Contact WITHOUT an account (external contact, H-12): the SAME `ConsentService.revokeConsent` writes a `SUBJECT` revocation with NO
 *   user (the holder is proven by the valid link of THAT recipient, bound to its concrete e-mail identity). The recipient mark and the
 *   invalidation of the identity's open confirmation requests run in the SAME transaction (`afterWrite`). No second writer of the ledger.
 *
 * A revocation is honoured even if the ledger cannot record it (D-MKT-31): the recipient mark alone keeps blocking every send (the
 * send guard), the failure is logged WITHOUT personal data and the consent is NOT presented as updated; using the same link again (or
 * `reconcile`) retries the ledger write idempotently (the request key is derived from the recipient). Scope: EMAIL only — a revocation
 * never touches WhatsApp, suppressions or transactional mail. Baja pública por token de destinatario de campaña.
 */
@Injectable()
export class RecipientUnsubscribeService {
  private readonly logger = new Logger(RecipientUnsubscribeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly optOut: ConsentOptOutService,
    private readonly consent: ConsentService,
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
    const { changed } = await this.apply(recipient, new Date());
    return buildMarketingUnsubscribeResult(changed || recipient.unsubscribedAt === null);
  }

  /**
   * Controlled, idempotent recovery of the ledger for a recipient that already used its link while the ledger could not take the event.
   * Never automatic (no job, no backfill): an operator or a script calls it explicitly. A recipient that never unsubscribed is ignored.
   */
  async reconcile(recipientId: string): Promise<ExternalRevocationOutcome | 'NOT_APPLICABLE'> {
    const recipient = await this.prisma.marketingCampaignRecipient.findFirst({ where: { id: recipientId } });
    if (!recipient || !recipient.unsubscribedAt) return 'NOT_APPLICABLE';
    const contact = await this.prisma.contact.findFirst({ where: { id: recipient.contactId, tenantId: recipient.tenantId } });
    if (!contact || contact.linkedUserId) return 'NOT_APPLICABLE';
    return (await this.apply(recipient, recipient.unsubscribedAt)).ledger;
  }

  private async apply(recipient: MarketingCampaignRecipient, now: Date): Promise<{ changed: boolean; ledger: ExternalRevocationOutcome }> {
    let changed = false;
    const markRecipient = async (tx: Pick<Tx, 'marketingCampaignRecipient'>) => {
      const res = await tx.marketingCampaignRecipient.updateMany({ where: { id: recipient.id, unsubscribedAt: null }, data: { unsubscribedAt: now } });
      if (res.count === 1) changed = true;
    };
    const contact = await this.prisma.contact.findFirst({ where: { id: recipient.contactId, tenantId: recipient.tenantId } });
    if (contact?.linkedUserId) {
      const userId = contact.linkedUserId;
      const r = await this.optOut.recordOptOut({
        tenantId: recipient.tenantId,
        userId,
        source: 'UNSUBSCRIBE_TOKEN',
        legacyWrite: async (tx) => {
          await markRecipient(tx as never);
          // Legacy flag off (never on): keeps the legacy engine and the ledger consistent; it never writes an opt-in.
          await tx.userMarketingPreference.updateMany({ where: { userId, tenantId: recipient.tenantId, emailOptIn: true }, data: { emailOptIn: false, emailOptOutAt: now, source: 'UNSUBSCRIBE' } });
        },
      });
      return { changed, ledger: r.ledger === 'REVOKED' ? 'REVOKED' : r.ledger === 'LEDGER_UNAVAILABLE' ? 'LEDGER_UNAVAILABLE' : 'NOOP' };
    }
    const ledger = await this.revokeExternal(recipient, now, markRecipient);
    return { changed, ledger };
  }

  /** H-12: ledger revocation (SUBJECT, no user) + recipient mark + open requests of the identity, in ONE transaction. */
  private async revokeExternal(
    recipient: MarketingCampaignRecipient,
    now: Date,
    markRecipient: (tx: Pick<Tx, 'marketingCampaignRecipient'>) => Promise<void>,
  ): Promise<ExternalRevocationOutcome> {
    const afterWrite = async (tx: Tx) => {
      await markRecipient(tx);
      // The holder just asked not to be contacted: a confirmation link requested before cannot bring the consent back.
      await tx.contactConfirmationRequest.updateMany({
        where: { tenantId: recipient.tenantId, contactId: recipient.contactId, identityId: recipient.identityId, status: 'PENDING' },
        data: { status: 'INVALIDATED', activeKey: null, resolvedAt: now, resolutionCode: REQUEST_REVOKED_CODE },
      });
    };
    try {
      const result = await this.consent.revokeConsent(
        {
          tenantId: recipient.tenantId,
          contactId: recipient.contactId,
          identityId: recipient.identityId,
          channel: 'EMAIL',
          sourceChannel: 'UNSUBSCRIBE_TOKEN',
          sourceEntityType: 'MarketingCampaignRecipient',
          sourceEntityId: recipient.id,
          requestKey: `unsub-${recipient.id}`,
          actorType: 'SUBJECT',
        },
        { tolerateNothingToRevoke: true, afterWrite },
      );
      return result.status === 'OK' ? 'REVOKED' : 'NOOP';
    } catch (error) {
      if (!(error instanceof ConsentDomainError)) throw error;
      // The ledger could not take the event (deleted contact, missing identity, exhausted retries): the whole attempt was rolled back.
      // The recipient mark alone keeps every send blocked; only a code is logged (no address, no token).
      this.logger.warn(`Recipient unsubscribe honoured without a ledger event (code=${error.code}, recipient=${recipient.id})`);
      await this.prisma.$transaction((tx) => markRecipient(tx));
      return 'LEDGER_UNAVAILABLE';
    }
  }
}
