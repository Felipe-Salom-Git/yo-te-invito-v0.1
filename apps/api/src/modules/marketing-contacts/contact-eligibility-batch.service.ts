import { Injectable } from '@nestjs/common';
import {
  CONSENT_CHANNELS,
  dbDateToCalendarDate,
  deriveConsentDisplayStatus,
  deriveEffectiveConsent,
  evaluateCommercialEligibility,
  type CommercialEligibilityResult,
  type ConsentChannel,
  type ConsentDisplayStatus,
  type EffectiveConsentState,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { toFacts } from '../consent/consent.util';

/** Ids per `IN (...)` query. Bigger sets are processed in several lots (never one query per contact). */
export const ELIGIBILITY_LOT_SIZE = 1000;

export interface ContactChannelEvaluation {
  contactId: string;
  channel: ConsentChannel;
  result: CommercialEligibilityResult;
  consent: EffectiveConsentState;
  consentStatus: ConsentDisplayStatus;
  /** The active primary identity of the channel is verified (account email evidence or a confirmed double opt-in). */
  identityVerified: boolean;
  /** Legacy `UserMarketingPreference` of the linked account (informational). `null` = no record. */
  legacyOptIn: boolean | null;
  /** A registration intention waits for the holder's confirmation (informational: it never grants anything). */
  pendingIntent: boolean;
}

export type EligibilityMap = Map<string, Partial<Record<ConsentChannel, ContactChannelEvaluation>>>;

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

function group<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const list = map.get(k);
    if (list) list.push(row);
    else map.set(k, [row]);
  }
  return map;
}

/**
 * M4-S2 (D-MKT-36) — Commercial eligibility for MANY contacts with a constant number of queries per lot of 1.000 ids
 * (no N+1). READ-ONLY. It assembles exactly the same facts as the individual eligibility evaluator of the consent module (`evaluate`) and feeds the same pure
 * functions (`deriveEffectiveConsent`, `evaluateCommercialEligibility`); the individual service is NOT modified and an
 * equivalence test (`test:marketing-eligibility-batch`) keeps both aligned. No table of eligibility exists: the ledger stays
 * the single source of truth.
 *
 * Every query is scoped by `tenantId`; a contact of another tenant is simply absent here (CONTACT_NOT_FOUND).
 */
@Injectable()
export class ContactEligibilityBatchService {
  constructor(private readonly prisma: PrismaService) {}

  async evaluate(
    tenantId: string,
    contactIds: readonly string[],
    channels: readonly ConsentChannel[],
    referenceDate?: Date,
  ): Promise<EligibilityMap> {
    const out: EligibilityMap = new Map();
    const wanted = [...new Set(channels)].filter((c) => (CONSENT_CHANNELS as readonly string[]).includes(c));
    const ids = [...new Set(contactIds)];
    for (const lot of chunk(ids, ELIGIBILITY_LOT_SIZE)) {
      await this.evaluateLot(tenantId, lot, wanted, referenceDate, out);
    }
    return out;
  }

  private async evaluateLot(
    tenantId: string,
    ids: string[],
    channels: ConsentChannel[],
    referenceDate: Date | undefined,
    out: EligibilityMap,
  ): Promise<void> {
    const now = referenceDate ?? new Date();
    const contacts = await this.prisma.contact.findMany({ where: { tenantId, id: { in: ids } } });
    const contactById = new Map(contacts.map((c) => [c.id, c]));

    const linkedUserIds = [...new Set(contacts.map((c) => c.linkedUserId).filter((v): v is string => Boolean(v)))];
    const [users, staff, scanners, prefs, intents] = linkedUserIds.length
      ? await Promise.all([
          this.prisma.user.findMany({ where: { tenantId, id: { in: linkedUserIds } }, select: { id: true, status: true, deletedAt: true, role: true } }),
          this.prisma.marketingStaffAccount.findMany({ where: { userId: { in: linkedUserIds } }, select: { userId: true } }),
          this.prisma.scannerAccount.findMany({ where: { scannerUserId: { in: linkedUserIds } }, select: { scannerUserId: true } }),
          this.prisma.userMarketingPreference.findMany({ where: { tenantId, userId: { in: linkedUserIds } } }),
          this.prisma.pendingConsentIntent.findMany({ where: { tenantId, userId: { in: linkedUserIds }, status: 'PENDING', expiresAt: { gt: now } }, select: { userId: true, channel: true } }),
        ])
      : [[], [], [], [], []];
    const userById = new Map(users.map((u) => [u.id, u]));
    const staffIds = new Set(staff.map((s) => s.userId));
    const scannerIds = new Set(scanners.map((s) => s.scannerUserId));
    const prefByUser = new Map(prefs.map((p) => [p.userId, p]));
    const intentKeys = new Set(intents.map((i) => `${i.userId}|${i.channel}`));

    for (const channel of channels) {
      const type = channel === 'EMAIL' ? 'EMAIL' : 'PHONE';
      const [identities, events] = await Promise.all([
        this.prisma.contactIdentity.findMany({ where: { tenantId, contactId: { in: ids }, type, isPrimary: true, retiredAt: null } }),
        this.prisma.commercialConsentEvent.findMany({ where: { tenantId, contactId: { in: ids }, channel } }),
      ]);
      const identityByContact = new Map(identities.map((i) => [i.contactId, i]));
      const eventsByContact = group(events, (e) => e.contactId);

      for (const contactId of ids) {
        const contact = contactById.get(contactId);
        let evaluation: CommercialEligibilityResult;
        let consent: EffectiveConsentState;
        let identityVerified = false;
        let legacyOptIn: boolean | null = null;
        let pendingIntent = false;

        if (!contact) {
          consent = deriveEffectiveConsent([], null);
          evaluation = evaluateCommercialEligibility(contactId, {
            channel, channelOperational: channel === 'EMAIL', contact: null, identity: null,
            consent, legacy: null, account: null, linkedAccountMissing: false, referenceDate,
          });
        } else {
          const identityRow = identityByContact.get(contactId) ?? null;
          consent = deriveEffectiveConsent((eventsByContact.get(contactId) ?? []).map(toFacts), identityRow?.id ?? null);

          let account = null;
          let legacy = null;
          let linkedAccountMissing = false;
          if (contact.linkedUserId) {
            const user = userById.get(contact.linkedUserId);
            if (!user) {
              linkedAccountMissing = true;
            } else {
              account = {
                status: user.status,
                deletedAt: user.deletedAt,
                role: user.role,
                hasStaffAccount: staffIds.has(user.id),
                hasScannerAccount: scannerIds.has(user.id),
              };
              const pref = prefByUser.get(user.id);
              if (pref) {
                legacy = { emailOptIn: pref.emailOptIn, emailOptOutAt: pref.emailOptOutAt };
                legacyOptIn = pref.emailOptIn;
              }
              pendingIntent = intentKeys.has(`${user.id}|${channel}`);
            }
          }
          if (consent.grantEvent?.subjectProof === 'ACCOUNT_SESSION' && !contact.linkedUserId) linkedAccountMissing = true;

          identityVerified = Boolean(identityRow?.verifiedAt) || consent.grantEvent?.subjectProof === 'DOUBLE_OPT_IN';
          evaluation = evaluateCommercialEligibility(contactId, {
            channel,
            channelOperational: channel === 'EMAIL',
            contact: {
              exists: true,
              deletedAt: contact.deletedAt,
              anonymizedAt: contact.anonymizedAt,
              birthDate: contact.birthDate ? dbDateToCalendarDate(contact.birthDate) : null,
            },
            identity: identityRow ? { id: identityRow.id, verified: identityVerified } : null,
            consent,
            legacy,
            account,
            linkedAccountMissing,
            referenceDate,
          });
        }

        const consentStatus = deriveConsentDisplayStatus({
          consent: consent.consent,
          suppressed: consent.suppressed,
          pending: consent.pendingRequest || pendingIntent,
          reasons: evaluation.reasons,
        });
        const entry = out.get(contactId) ?? {};
        entry[channel] = { contactId, channel, result: evaluation, consent, consentStatus, identityVerified, legacyOptIn, pendingIntent };
        out.set(contactId, entry);
      }
    }
  }
}
