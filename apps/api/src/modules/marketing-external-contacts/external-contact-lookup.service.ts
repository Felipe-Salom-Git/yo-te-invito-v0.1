import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/** What an incoming email means for the tenant's contact base (read-only; used by manual capture and imports). */
export type EmailState =
  | { state: 'NEW' }
  | { state: 'EXISTING'; contactId: string }
  /** Linked to an account or with a verified identity: anonymous data never changes it (D-MKT-14). */
  | { state: 'RESTRICTED'; contactId: string; fullName: string | null; city: string | null; phones: string[] }
  | { state: 'SUPPRESSED'; contactId: string }
  | { state: 'UNAVAILABLE' };

const CHUNK = 500;

/**
 * M5.2 — Read-only classification of emails against the tenant's contacts. Never writes. A SUPPRESSED contact is never touched by a
 * capture or an import (no reactivation, D-MKT-61); an unavailable (deleted/anonymized) one is never reused.
 */
@Injectable()
export class ExternalContactLookupService {
  constructor(private readonly prisma: PrismaService) {}

  async classifyEmails(tenantId: string, emails: string[]): Promise<Map<string, EmailState>> {
    const result = new Map<string, EmailState>();
    const unique = [...new Set(emails)];
    for (let i = 0; i < unique.length; i += CHUNK) {
      const chunk = unique.slice(i, i + CHUNK);
      const identities = await this.prisma.contactIdentity.findMany({
        where: { tenantId, emailUniqueKey: { in: chunk } },
        select: { id: true, contactId: true, emailUniqueKey: true },
      });
      const contactIds = [...new Set(identities.map((x) => x.contactId))];
      const contacts = contactIds.length
        ? await this.prisma.contact.findMany({
            where: { tenantId, id: { in: contactIds } },
            select: { id: true, fullName: true, city: true, linkedUserId: true, deletedAt: true, anonymizedAt: true },
          })
        : [];
      const allIdentities = contactIds.length
        ? await this.prisma.contactIdentity.findMany({
            where: { tenantId, contactId: { in: contactIds }, retiredAt: null },
            select: { contactId: true, type: true, valueNormalized: true, verifiedAt: true },
          })
        : [];
      const suppressionEvents = contactIds.length
        ? await this.prisma.commercialConsentEvent.findMany({
            where: { tenantId, contactId: { in: contactIds }, channel: 'EMAIL', action: { in: ['SUPPRESSED', 'SUPPRESSION_LIFTED'] } },
            select: { contactId: true, action: true, streamSeq: true },
          })
        : [];
      const contactById = new Map(contacts.map((c) => [c.id, c]));
      for (const email of chunk) {
        const identity = identities.find((x) => x.emailUniqueKey === email);
        if (!identity) {
          result.set(email, { state: 'NEW' });
          continue;
        }
        const contact = contactById.get(identity.contactId);
        if (!contact || contact.deletedAt || contact.anonymizedAt) {
          result.set(email, { state: 'UNAVAILABLE' });
          continue;
        }
        const last = suppressionEvents.filter((e) => e.contactId === contact.id).sort((a, b) => b.streamSeq - a.streamSeq)[0];
        if (last && last.action === 'SUPPRESSED') {
          result.set(email, { state: 'SUPPRESSED', contactId: contact.id });
          continue;
        }
        const mine = allIdentities.filter((x) => x.contactId === contact.id);
        const restricted = contact.linkedUserId !== null || mine.some((x) => x.verifiedAt !== null);
        result.set(
          email,
          restricted
            ? { state: 'RESTRICTED', contactId: contact.id, fullName: contact.fullName, city: contact.city, phones: mine.filter((x) => x.type === 'PHONE').map((x) => x.valueNormalized) }
            : { state: 'EXISTING', contactId: contact.id },
        );
      }
    }
    return result;
  }
}

/** A row carries data a RESTRICTED contact would not accept (it differs from what is stored): an identity-data conflict. */
export function conflictsWithRestricted(state: Extract<EmailState, { state: 'RESTRICTED' }>, person: { fullName: string | null; phone: string | null; city: string | null }): boolean {
  if (person.fullName !== null && person.fullName !== state.fullName) return true;
  if (person.city !== null && person.city !== state.city) return true;
  if (person.phone !== null && !state.phones.includes(person.phone)) return true;
  return false;
}
