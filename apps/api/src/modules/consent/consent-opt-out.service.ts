import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { INTENT_RESOLUTION, resolveOpenIntents } from '../consumer-profile/consent-intent.util';
import { ConsentService } from './consent.service';
import { ConsentDomainError } from './consent.util';

type Tx = Prisma.TransactionClient;

/** Where the opt-out came from. It is only an origin code of the event; it is NOT an authorization (see below). */
export type OptOutSource = 'ACCOUNT_PREFERENCES' | 'UNSUBSCRIBE_TOKEN';

export interface OptOutResult {
  /**
   * `REVOKED` = a ledger revocation was written; `NOOP` = the ledger had nothing to revoke; `NO_CONTACT` = the account has no contact yet;
   * `LEDGER_UNAVAILABLE` = the ledger could not take the event (e.g. a deleted contact): the opt-out was honoured anyway.
   */
  ledger: 'REVOKED' | 'NOOP' | 'NO_CONTACT' | 'LEDGER_UNAVAILABLE';
}

/**
 * M3-S4 (D-MKT-28) — One-directional compatibility of opt-outs between the legacy preferences and the ledger.
 * An opt-out (from the account preferences or from the legacy unsubscribe token) is recorded, in ONE transaction:
 *   1. a `REVOKED` event in the ledger, when the account has a linked contact;
 *   2. the legacy write (`UserMarketingPreference.emailOptIn = false`), supplied by the caller;
 *   3. the invalidation of every pending consent intent of the user (also when there is no contact yet).
 * If any step fails everything is rolled back. It runs even if the legacy flag was already false (a new ledger grant may exist).
 * It NEVER writes an opt-in: a grant in the ledger does not turn `emailOptIn` on, and nothing legacy is imported as consent.
 *
 * Authorization: the revocation is a regular `SUBJECT` revocation evaluated by `ConsentService` (the account must be the holder of
 * the contact). The caller proves the holder by a validated session (preferences) or by the validated unsubscribe token (the
 * token row identifies the user); no session is simulated and `ConsentService` has no bypass.
 */
@Injectable()
export class ConsentOptOutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
  ) {}

  async recordOptOut(input: {
    tenantId: string;
    userId: string;
    source: OptOutSource;
    legacyWrite: (tx: Tx) => Promise<void>;
    now?: Date;
  }): Promise<OptOutResult> {
    const now = input.now ?? new Date();
    const inTx = async (tx: Tx) => {
      await input.legacyWrite(tx);
      await resolveOpenIntents(tx, { tenantId: input.tenantId, userId: input.userId }, INTENT_RESOLUTION.OPT_OUT, now);
    };
    const contact = await this.prisma.contact.findFirst({
      where: { tenantId: input.tenantId, linkedUserId: input.userId },
      select: { id: true },
    });
    if (!contact) {
      await this.prisma.$transaction((tx) => inTx(tx));
      return { ledger: 'NO_CONTACT' };
    }
    try {
      const result = await this.consent.revokeConsent(
        {
          tenantId: input.tenantId,
          contactId: contact.id,
          channel: 'EMAIL',
          sourceChannel: input.source,
          requestKey: `optout-${randomUUID()}`,
          actorType: 'SUBJECT',
          actorUserId: input.userId,
        },
        { tolerateNothingToRevoke: true, afterWrite: (tx) => inTx(tx) },
      );
      return { ledger: result.status === 'OK' ? 'REVOKED' : 'NOOP' };
    } catch (error) {
      // An opt-out must NEVER fail because the ledger cannot take the event (deleted contact, missing identity, exhausted retries):
      // the legacy opt-out and the intent invalidation still happen (the failed ledger attempt was rolled back as a whole).
      if (!(error instanceof ConsentDomainError)) throw error;
      await this.prisma.$transaction((tx) => inTx(tx));
      return { ledger: 'LEDGER_UNAVAILABLE' };
    }
  }
}
