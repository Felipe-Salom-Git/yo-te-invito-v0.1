import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { COMMERCIAL_PROMOTIONS_PURPOSE, type MeConsentActionResult, type MeConsentState } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsentOptOutService } from '../consent/consent-opt-out.service';
import { ConsentService } from '../consent/consent.service';
import { ConsentDomainError } from '../consent/consent.util';
import { applyLegacyEmailOptOut } from '../marketing-preferences/legacy-opt-out.util';
import { INTENT_RESOLUTION, findCurrentEmailText, resolveOpenIntents, type IntentResolution } from './consent-intent.util';
import type { ConsumerAccount } from './consumer-context.service';
import { ConsumerContactSyncService } from './consumer-contact-sync.service';

type Tx = Prisma.TransactionClient;

/** Thrown INSIDE the confirmation transaction to roll the grant back when the intent can no longer be confirmed. */
class IntentNotConfirmable extends Error {
  constructor(readonly resolution: IntentResolution) {
    super('INTENT_NOT_CONFIRMABLE');
  }
}

const BAJA_ACTIONS = ['REVOKED', 'SUPPRESSED'];

/**
 * M3-S4 (D-MKT-26, D-MKT-28) — The holder's own commercial consent (e-mail only): confirmation of the sign-up intent,
 * explicit (re)confirmation, voluntary revocation and the state shown in the profile. Everything goes through `ConsentService`
 * (the only writer of the ledger) with `ACCOUNT_SESSION` proof and the `actorUserId` of the authenticated account.
 *
 *  - An intent never becomes a consent by itself: the holder confirms it from an authenticated session with a verified e-mail.
 *  - Consuming the intent and the `GRANTED` event are ONE transaction; a conditional UPDATE (`PENDING` and not expired) makes
 *    concurrent confirmations / revocations mutually exclusive, and the current text is revalidated.
 *  - A grant NEVER touches `UserMarketingPreference` (no `emailOptIn = true`) and a legacy opt-in is never imported or pre-checked.
 *  - Revocation is atomic with the legacy opt-out and the invalidation of pending intents (`ConsentOptOutService`).
 *  - WhatsApp is not available (D-MKT-3).
 */
@Injectable()
export class ConsumerConsentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
    private readonly optOut: ConsentOptOutService,
    private readonly sync: ConsumerContactSyncService,
  ) {}

  async getState(account: ConsumerAccount, now: Date = new Date()): Promise<MeConsentState> {
    const linked = await this.sync.ensureLinked(account);
    const text = await findCurrentEmailText(this.prisma, account.tenantId);
    const legacy = await this.prisma.userMarketingPreference.findFirst({ where: { tenantId: account.tenantId, userId: account.id } });
    const base: MeConsentState = {
      email: text ? { textVersionId: text.id, version: text.version, text: text.text } : null,
      whatsapp: { available: false },
      status: 'NOT_GRANTED',
      grantedCurrentText: false,
      canGrant: false,
      pendingIntent: null,
      legacyOptIn: Boolean(legacy?.emailOptIn),
    };
    if (linked.status !== 'SYNCED') return base;
    const state = await this.consent.getEffectiveState(account.tenantId, linked.contactId, 'EMAIL');
    const effective = state.suppressed ? 'NOT_GRANTED' : state.consent === 'GRANTED' ? 'GRANTED' : state.consent === 'REVOKED' ? 'REVOKED' : 'NOT_GRANTED';
    const intent = await this.prisma.pendingConsentIntent.findFirst({ where: { tenantId: account.tenantId, userId: account.id, status: 'PENDING' } });
    const liveIntent = intent && intent.expiresAt.getTime() > now.getTime() ? intent : null;
    return {
      ...base,
      status: effective,
      grantedCurrentText: effective === 'GRANTED' && Boolean(text) && state.grantEvent?.textVersionId === text?.id,
      // An administrative restriction is not disclosed: the holder simply cannot grant.
      canGrant: Boolean(text) && !state.suppressed,
      pendingIntent: liveIntent ? { confirmable: Boolean(text) && liveIntent.textVersionId === text?.id && !state.suppressed, expiresAt: liveIntent.expiresAt.toISOString() } : null,
    };
  }

  /** Explicit confirmation of the sign-up intent. */
  async confirmIntent(account: ConsumerAccount, now: Date = new Date()): Promise<MeConsentActionResult> {
    const linked = await this.sync.ensureLinked(account);
    if (linked.status !== 'SYNCED') return { status: 'UNAVAILABLE' };
    const intent = await this.prisma.pendingConsentIntent.findFirst({ where: { tenantId: account.tenantId, userId: account.id, status: 'PENDING' } });
    if (!intent) return { status: 'NO_INTENT' };
    if (intent.expiresAt.getTime() <= now.getTime()) {
      await this.resolve(intent.id, INTENT_RESOLUTION.EXPIRED, now, 'EXPIRED');
      return { status: 'EXPIRED' };
    }
    const text = await findCurrentEmailText(this.prisma, account.tenantId);
    if (!text || text.id !== intent.textVersionId) {
      await this.resolve(intent.id, INTENT_RESOLUTION.TEXT_SUPERSEDED, now);
      return { status: 'TEXT_CHANGED' };
    }
    try {
      await this.consent.grantConsent(
        {
          tenantId: account.tenantId,
          contactId: linked.contactId,
          channel: 'EMAIL',
          purpose: COMMERCIAL_PROMOTIONS_PURPOSE,
          sourceChannel: 'REGISTRATION_INTENT',
          sourceEntityType: 'PendingConsentIntent',
          sourceEntityId: intent.id,
          requestKey: `intent-${intent.id}`,
          textVersionId: intent.textVersionId,
          proof: 'ACCOUNT_SESSION',
          actorUserId: account.id,
        },
        { afterWrite: (tx, outcome) => this.consumeIntent(tx, account, intent, linked.contactId, outcome, now) },
      );
      return { status: 'CONFIRMED' };
    } catch (error) {
      if (error instanceof IntentNotConfirmable) {
        await this.resolve(intent.id, error.resolution, now);
        return { status: 'INVALIDATED' };
      }
      if (error instanceof ConsentDomainError && (error.code === 'TEXT_VERSION_SUPERSEDED' || error.code === 'TEXT_VERSION_NOT_FOUND')) {
        await this.resolve(intent.id, INTENT_RESOLUTION.TEXT_SUPERSEDED, now);
        return { status: 'TEXT_CHANGED' };
      }
      if (error instanceof ConsentDomainError && ['SUPPRESSED', 'ACTOR_NOT_ALLOWED', 'IDENTITY_NOT_VERIFIED', 'CHANNEL_UNAVAILABLE'].includes(error.code)) {
        return { status: 'UNAVAILABLE' };
      }
      throw error;
    }
  }

  /** Explicit (re)confirmation from the profile: the holder ticks the (never pre-checked) box for the CURRENT text. */
  async grant(account: ConsumerAccount, textVersionId: string, now: Date = new Date()): Promise<MeConsentActionResult> {
    const linked = await this.sync.ensureLinked(account);
    if (linked.status !== 'SYNCED') return { status: 'UNAVAILABLE' };
    const text = await findCurrentEmailText(this.prisma, account.tenantId);
    if (!text || text.id !== textVersionId) return { status: 'TEXT_CHANGED' };
    const events = await this.prisma.commercialConsentEvent.findMany({ where: { tenantId: account.tenantId, contactId: linked.contactId, channel: 'EMAIL' } });
    const lastSeq = events.reduce((max, e) => Math.max(max, e.streamSeq), 0);
    try {
      const result = await this.consent.grantConsent(
        {
          tenantId: account.tenantId,
          contactId: linked.contactId,
          channel: 'EMAIL',
          purpose: COMMERCIAL_PROMOTIONS_PURPOSE,
          sourceChannel: 'ACCOUNT_PROFILE',
          // Bound to the server state: a double click replays, a later grant (after a revocation) has a new key.
          requestKey: `grant-${account.id}-${text.id}-${lastSeq}`,
          textVersionId: text.id,
          proof: 'ACCOUNT_SESSION',
          actorUserId: account.id,
        },
        // The explicit act supersedes any pending intent of the same user.
        { afterWrite: async (tx) => void (await resolveOpenIntents(tx, { tenantId: account.tenantId, userId: account.id }, INTENT_RESOLUTION.SUPERSEDED, now)) },
      );
      return { status: result.status === 'NOOP' ? 'ALREADY_GRANTED' : 'GRANTED' };
    } catch (error) {
      if (error instanceof ConsentDomainError) {
        if (error.code === 'TEXT_VERSION_SUPERSEDED') return { status: 'TEXT_CHANGED' };
        if (['SUPPRESSED', 'ACTOR_NOT_ALLOWED', 'IDENTITY_NOT_VERIFIED', 'CHANNEL_UNAVAILABLE'].includes(error.code)) return { status: 'UNAVAILABLE' };
      }
      throw error;
    }
  }

  /** Voluntary revocation: ledger + legacy opt-out + pending intents, atomically. */
  async revoke(account: ConsumerAccount, now: Date = new Date()): Promise<MeConsentActionResult> {
    await this.sync.ensureLinked(account);
    const result = await this.optOut.recordOptOut({
      tenantId: account.tenantId,
      userId: account.id,
      source: 'ACCOUNT_PREFERENCES',
      now,
      legacyWrite: async (tx) => void (await applyLegacyEmailOptOut(tx, { tenantId: account.tenantId, userId: account.id, now, source: 'ACCOUNT' })),
    });
    return { status: result.ledger === 'REVOKED' ? 'REVOKED' : 'NOTHING_TO_REVOKE' };
  }

  /** Inside the grant transaction, under the contact lock: consume the intent only if it is still valid and no opt-out followed it. */
  private async consumeIntent(
    tx: Tx,
    account: ConsumerAccount,
    intent: { id: string; createdAt: Date },
    contactId: string,
    outcome: { status: string; replayed?: boolean },
    now: Date,
  ): Promise<void> {
    if (outcome.status === 'OK' && (outcome as { replayed?: boolean }).replayed) return;
    // An opt-out recorded AFTER the intent (legacy flag/token or the ledger) makes it incompatible.
    const legacy = await tx.userMarketingPreference.findFirst({ where: { tenantId: account.tenantId, userId: account.id } });
    if (legacy?.emailOptOutAt && legacy.emailOptOutAt.getTime() > intent.createdAt.getTime()) throw new IntentNotConfirmable(INTENT_RESOLUTION.BAJA_AFTER_INTENT);
    const events = await tx.commercialConsentEvent.findMany({ where: { tenantId: account.tenantId, contactId, channel: 'EMAIL' } });
    if (events.some((e) => BAJA_ACTIONS.includes(e.action) && e.occurredAt.getTime() > intent.createdAt.getTime())) throw new IntentNotConfirmable(INTENT_RESOLUTION.BAJA_AFTER_INTENT);
    // Conditional consumption: exactly one of {confirm, revoke/opt-out, expiry, supersede} wins.
    const consumed = await tx.pendingConsentIntent.updateMany({
      where: { id: intent.id, status: 'PENDING', expiresAt: { gt: now } },
      data: { status: 'CONFIRMED', resolutionCode: INTENT_RESOLUTION.CONFIRMED, resolvedAt: now, activeKey: null },
    });
    if (consumed.count !== 1) throw new IntentNotConfirmable(INTENT_RESOLUTION.REVOKED);
  }

  private async resolve(intentId: string, code: IntentResolution, now: Date, status: 'INVALIDATED' | 'EXPIRED' = 'INVALIDATED') {
    await this.prisma.pendingConsentIntent.updateMany({
      where: { id: intentId, status: 'PENDING' },
      data: { status, resolutionCode: code, resolvedAt: now, activeKey: null },
    });
  }
}
