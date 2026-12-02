import { Injectable } from '@nestjs/common';
import { classifyContactRetention, deriveEffectiveConsent, type RetentionAssessment } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsentDomainError, toFacts } from './consent.util';

/**
 * M2.1-S4 — READ-ONLY assessment of the retention policy (D-MKT-19). INTERNAL service.
 * It RECOMMENDS (`executes: false`); it never deletes, anonymizes or writes. The destructive implementation needs its own
 * approval, authorized and audited ADMIN procedures, and legal review before real data.
 */
@Injectable()
export class ContactRetentionService {
  constructor(private readonly prisma: PrismaService) {}

  async assess(tenantId: string, contactId: string, now: Date = new Date()): Promise<RetentionAssessment> {
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, tenantId } });
    if (!contact) throw new ConsentDomainError('CONTACT_NOT_FOUND', 'Contact not found');

    const interactions = await this.prisma.contactInteraction.findMany({ where: { tenantId, contactId } });
    const events = await this.prisma.commercialConsentEvent.findMany({ where: { tenantId, contactId } });
    const last = [contact.createdAt, ...interactions.map((i) => i.occurredAt), ...events.map((e) => e.occurredAt)].reduce((a, b) => (a > b ? a : b));

    let hasActiveAccount = false;
    if (contact.linkedUserId) {
      const user = await this.prisma.user.findFirst({ where: { id: contact.linkedUserId, tenantId }, select: { status: true, deletedAt: true } });
      hasActiveAccount = Boolean(user && user.status === 'ACTIVE' && !user.deletedAt);
    }
    const identities = await this.prisma.contactIdentity.findMany({ where: { contactId, tenantId, retiredAt: null } });
    let hasCommercialConsent = false;
    let hasSuppression = false;
    for (const channel of ['EMAIL', 'WHATSAPP'] as const) {
      const stream = events.filter((e) => e.channel === channel).map(toFacts);
      hasSuppression = hasSuppression || deriveEffectiveConsent(stream, null).suppressed;
      for (const identity of identities) {
        if (deriveEffectiveConsent(stream, identity.id).consent === 'GRANTED') hasCommercialConsent = true;
      }
    }

    return classifyContactRetention(
      {
        anonymized: Boolean(contact.anonymizedAt || contact.deletedAt),
        // The erasure request is recorded as a suppression with DATA_ERASURE_REQUEST (see ConsentService.suppress).
        erasureRequested: events.some((e) => e.action === 'SUPPRESSED' && e.reasonCode === 'DATA_ERASURE_REQUEST'),
        hasActiveAccount,
        hasCommercialConsent,
        hasSuppression,
        // Economic records are not reachable from the contact model; the future procedure must check orders/settlements.
        hasEconomicRecords: false,
        lastRelevantActivityAt: last,
      },
      now,
    );
  }
}
