import { Injectable } from '@nestjs/common';
import {
  CONSENT_CHANNELS,
  dbDateToCalendarDate,
  deriveEffectiveConsent,
  evaluateCommercialEligibility,
  type CommercialEligibilityResult,
  type ConsentChannel,
} from '@yo-te-invito/shared';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsentDomainError, toFacts } from './consent.util';

const MAX_BATCH = 1000;

const inputSchema = z.object({
  tenantId: z.string().min(1).max(64),
  contactId: z.string().min(1).max(64),
  channel: z.enum(CONSENT_CHANNELS),
});

/**
 * M2.1-S4 — Central, READ-ONLY commercial eligibility per channel (D-MKT-20/22/24). INTERNAL service: no controller.
 * Evaluación centralizada y de solo lectura. No escribe nada y NO activa audiencias: ninguna campaña la consume todavía
 * (la audiencia de campañas sigue leyendo `UserMarketingPreference`; la migración es M3/M5 con plan aprobado).
 *
 * Reads: contact, active primary identity of the channel, the consent stream, the linked account (+ staff/scanner
 * accounts) and — only to be conservative — the legacy `UserMarketingPreference`. Legacy opt-ins never grant anything;
 * a legacy unsubscribe made after the new grant revokes it.
 */
@Injectable()
export class CommercialEligibilityService {
  constructor(private readonly prisma: PrismaService) {}

  async evaluate(tenantId: string, contactId: string, channel: ConsentChannel, referenceDate?: Date): Promise<CommercialEligibilityResult> {
    const parsed = inputSchema.safeParse({ tenantId, contactId, channel });
    if (!parsed.success) throw new ConsentDomainError('INVALID_INPUT', 'Invalid eligibility input', ['input']);

    // Everything is scoped by tenant: a contact of another tenant simply does not exist here.
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, tenantId } });
    if (!contact) {
      return evaluateCommercialEligibility(contactId, {
        channel, channelOperational: channel === 'EMAIL', contact: null, identity: null,
        consent: deriveEffectiveConsent([], null), legacy: null, account: null, linkedAccountMissing: false, referenceDate,
      });
    }

    const type = channel === 'EMAIL' ? 'EMAIL' : 'PHONE';
    const identityRow = await this.prisma.contactIdentity.findFirst({ where: { contactId, tenantId, type, isPrimary: true, retiredAt: null } });
    const events = await this.prisma.commercialConsentEvent.findMany({ where: { tenantId, contactId, channel } });
    const consent = deriveEffectiveConsent(events.map(toFacts), identityRow?.id ?? null);

    let account = null;
    let legacy = null;
    let linkedAccountMissing = false;
    if (contact.linkedUserId) {
      const user = await this.prisma.user.findFirst({
        where: { id: contact.linkedUserId, tenantId },
        select: { id: true, status: true, deletedAt: true, role: true },
      });
      if (!user) {
        linkedAccountMissing = true;
      } else {
        const [staff, scanner] = await Promise.all([
          this.prisma.marketingStaffAccount.findFirst({ where: { userId: user.id }, select: { id: true } }),
          this.prisma.scannerAccount.findFirst({ where: { scannerUserId: user.id }, select: { id: true } }),
        ]);
        account = { status: user.status, deletedAt: user.deletedAt, role: user.role, hasStaffAccount: Boolean(staff), hasScannerAccount: Boolean(scanner) };
        const pref = await this.prisma.userMarketingPreference.findFirst({ where: { tenantId, userId: user.id } });
        if (pref) legacy = { emailOptIn: pref.emailOptIn, emailOptOutAt: pref.emailOptOutAt };
      }
    }

    // A grant backed by an account session needs that account to still hold the contact (deleted account => unlinked).
    if (consent.grantEvent?.subjectProof === 'ACCOUNT_SESSION' && !contact.linkedUserId) linkedAccountMissing = true;

    // The identity is verified by the account email evidence, or by a confirmed double opt-in grant (future).
    const verified = Boolean(identityRow?.verifiedAt) || consent.grantEvent?.subjectProof === 'DOUBLE_OPT_IN';
    return evaluateCommercialEligibility(contactId, {
      channel,
      // WhatsApp: no provider configured (D-MKT-3) and no phone verification (D-MKT-23).
      channelOperational: channel === 'EMAIL',
      contact: {
        exists: true,
        deletedAt: contact.deletedAt,
        anonymizedAt: contact.anonymizedAt,
        birthDate: contact.birthDate ? dbDateToCalendarDate(contact.birthDate) : null,
      },
      identity: identityRow ? { id: identityRow.id, verified } : null,
      consent,
      legacy,
      account,
      linkedAccountMissing,
      referenceDate,
    });
  }

  /** Evaluates a bounded list of contacts of ONE tenant (sequentially; no cross-tenant data can leak). */
  async evaluateMany(tenantId: string, contactIds: readonly string[], channel: ConsentChannel, referenceDate?: Date): Promise<CommercialEligibilityResult[]> {
    if (contactIds.length > MAX_BATCH) throw new ConsentDomainError('INVALID_INPUT', `At most ${MAX_BATCH} contacts per evaluation`, ['contactIds']);
    const out: CommercialEligibilityResult[] = [];
    for (const id of new Set(contactIds)) out.push(await this.evaluate(tenantId, id, channel, referenceDate));
    return out;
  }
}
