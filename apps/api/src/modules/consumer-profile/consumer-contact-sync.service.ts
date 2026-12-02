import { Injectable, Logger } from '@nestjs/common';
import { CONSUMER_DEFAULT_PHONE_COUNTRY } from '@yo-te-invito/shared/consumer-profile';
import { ContactsLinkService, accountFingerprint } from '../contacts/contacts-link.service';
import { ContactDomainError } from '../contacts/contacts.util';
import type { ConsumerAccount } from './consumer-context.service';
import { PrismaService } from '../../prisma/prisma.service';

export type ConsumerSyncOutcome =
  | { status: 'SYNCED'; contactId: string; changed: boolean }
  | { status: 'SKIPPED'; reason: string };

/**
 * M3-S3 (D-MKT-30) — Links an account to the centralized contact and keeps it in sync. LAZY and user-driven: it runs from an
 * authenticated request of an account whose email is verified (never from the registration, never from `verifyEmail`, never as
 * a backfill). `User` stays the source of truth; the contact mirrors it with `ACCOUNT` provenance.
 *
 * Idempotency key = account + data fingerprint + the version (`updatedAt`) of the account row: a legitimate sequence A → B → A
 * produces three different keys and is fully processed, an exact repetition is a replay, and `ContactsLinkService` re-reads the
 * account after locking the contact so a slow sync with old data can never overwrite a newer one.
 * Nunca falla la petición que lo invoca: un conflicto de identidad solo se informa (sin fusiones ni cambios).
 */
@Injectable()
export class ConsumerContactSyncService {
  private readonly logger = new Logger(ConsumerContactSyncService.name);

  constructor(
    private readonly link: ContactsLinkService,
    private readonly prisma: PrismaService,
  ) {}

  requestKeyFor(account: Pick<ConsumerAccount, 'id' | 'firstName' | 'lastName' | 'phone' | 'preferences' | 'updatedAt'>): string {
    return `acct:${account.id}:${accountFingerprint(account).slice(0, 24)}:${account.updatedAt.getTime()}`;
  }

  /** Runs the sync of an already trusted consumer account (see `ConsumerContextService.resolve`). */
  async sync(account: ConsumerAccount): Promise<ConsumerSyncOutcome> {
    if (!account.emailVerified) return { status: 'SKIPPED', reason: 'EMAIL_NOT_VERIFIED' };
    try {
      const result = await this.link.syncFromAccount({
        tenantId: account.tenantId,
        userId: account.id,
        requestKey: this.requestKeyFor(account),
        defaultPhoneCountry: CONSUMER_DEFAULT_PHONE_COUNTRY,
      });
      if (result.status === 'OK') return { status: 'SYNCED', contactId: result.contactId, changed: result.changed };
      if (result.status === 'NOT_ELIGIBLE') return { status: 'SKIPPED', reason: result.reason };
      if (result.status === 'CONFLICT') {
        this.logger.warn(`contact sync conflict (${result.reason})`);
        return { status: 'SKIPPED', reason: result.reason };
      }
      return { status: 'SKIPPED', reason: 'CONTACT_UNAVAILABLE' };
    } catch (error) {
      if (error instanceof ContactDomainError) {
        this.logger.warn(`contact sync failed (${error.code})`);
        return { status: 'SKIPPED', reason: error.code };
      }
      throw error;
    }
  }

  /** Links the account the first time it is seen in an authenticated request; a no-op when it already has a contact. */
  async ensureLinked(account: ConsumerAccount): Promise<ConsumerSyncOutcome> {
    if (!account.emailVerified) return { status: 'SKIPPED', reason: 'EMAIL_NOT_VERIFIED' };
    const existing = await this.prisma.contact.findFirst({ where: { tenantId: account.tenantId, linkedUserId: account.id }, select: { id: true } });
    if (existing) return { status: 'SYNCED', contactId: existing.id, changed: false };
    return this.sync(account);
  }
}
