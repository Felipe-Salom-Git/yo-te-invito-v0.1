import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  deriveEffectiveConsent,
  confirmDoubleOptInInputSchema,
  grantConsentInputSchema,
  liftSuppressionInputSchema,
  requestConsentInputSchema,
  revokeConsentInputSchema,
  suppressConsentInputSchema,
  type ConsentAction,
  type ConsentActorType,
  type ConsentChannel,
  type ConsentRecordResult,
  type EffectiveConsentState,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { computePayloadHash, isRetryable } from '../contacts/contacts.util';
import { CONSENT_EXCLUDED_ROLES, ConsentDomainError, assertActiveAdmin, derivedRequestKey, toFacts } from './consent.util';

const MAX_ATTEMPTS = 3;

type Tx = Prisma.TransactionClient;

/**
 * M3 (D-MKT-28, D-MKT-30) — Optional hooks of a ledger operation. `afterWrite` runs INSIDE the same transaction, under the contact
 * lock, after the ledger write (or no-op): whatever it writes commits or rolls back together with the ledger event, and a throw
 * undoes everything. It is NOT a bypass: authorization, proofs and rules are evaluated exactly as before.
 * `tolerateNothingToRevoke` turns the `NOTHING_TO_REVOKE` error of a revocation into a no-op (opt-out bridges must still finish).
 */
export interface ConsentCallOptions {
  afterWrite?: (tx: Tx, outcome: ConsentRecordResult) => Promise<void>;
  tolerateNothingToRevoke?: boolean;
}

/**
 * M5.2-S3 (D-MKT-60) — Mandatory hooks of the double opt-in confirmation. `verifyRequest` runs INSIDE the ledger transaction, under the
 * contact lock, and must throw unless the confirmation request is valid (token, vigencia, identity, state); `afterWrite` runs in the same
 * transaction after the ledger event (consume the request, store the holder's data). Both are required: there is no way to write a
 * double-opt-in grant without them.
 */
export interface DoubleOptInHooks {
  verifyRequest: (tx: Tx, ctx: { contact: ContactRow; identity: IdentityRow; state: EffectiveConsentState }) => Promise<void>;
  afterWrite: (tx: Tx, outcome: ConsentRecordResult) => Promise<void>;
}

const ADMIN_AUDIT_ACTION = { SUPPRESS: 'CONSENT_SUPPRESSED', LIFT: 'CONSENT_SUPPRESSION_LIFTED', REVOKE: 'CONSENT_REVOCATION_RECORDED' } as const;
type ContactRow = NonNullable<Awaited<ReturnType<Tx['contact']['findFirst']>>>;
type IdentityRow = NonNullable<Awaited<ReturnType<Tx['contactIdentity']['findFirst']>>>;

interface Base {
  tenantId: string;
  contactId: string;
  channel: ConsentChannel;
  purpose: string;
  sourceChannel: string;
  sourceEntityType?: string | null;
  sourceEntityId?: string | null;
  requestKey: string;
  identityId?: string | null;
}

interface Planned {
  action: ConsentAction;
  actorType: ConsentActorType;
  actorUserId: string | null;
  userId: string | null;
  subjectProof: string | null;
  reasonCode: string | null;
  textVersionId: string | null;
}

/**
 * M2.1-S3 — The ONLY writer of the commercial consent ledger (D-MKT-21). INTERNAL service: no controller.
 * Único escritor del libro de consentimientos: sin controller y sin invocación desde flujos existentes.
 *
 *  - Append-only; the effective state is DERIVED from events (`deriveEffectiveConsent`), never stored.
 *  - Only the holder grants: `ACCOUNT_SESSION` (authenticated linked account, verified identity). ADMIN/SYSTEM/MARKETING
 *    cannot grant; a `DOUBLE_OPT_IN` proof is rejected until the confirmation flow exists (D-MKT-23).
 *  - A pending request never enables communications; a grant never lifts a suppression; lifting grants nothing.
 *  - Everything runs in one transaction under the row lock of the contact (deterministic `streamSeq`), tenant-scoped.
 *  - No IP, user agent, token or free text is accepted or stored.
 */
@Injectable()
export class ConsentService {
  constructor(private readonly prisma: PrismaService) {}

  requestConsent(raw: unknown, options?: ConsentCallOptions): Promise<ConsentRecordResult> {
    const input = this.parse(requestConsentInputSchema, raw);
    return this.run('REQUEST', input, [input.textVersionId], async (tx, ctx) => {
      this.assertChannelOperational(input.channel);
      this.assertNotSuppressed(ctx.state);
      await this.assertTextVersion(tx, input, input.textVersionId);
      const events: Planned[] = [];
      if (ctx.state.pendingRequest) {
        // A new request invalidates the previous pending one (never both alive).
        events.push(this.system('REQUEST_INVALIDATED'));
      }
      events.push({ action: 'REQUESTED', actorType: 'SUBJECT', actorUserId: null, userId: null, subjectProof: null, reasonCode: null, textVersionId: input.textVersionId });
      return { events };
    }, false, options);
  }

  grantConsent(raw: unknown, options?: ConsentCallOptions): Promise<ConsentRecordResult> {
    const input = this.parse(grantConsentInputSchema, raw);
    return this.run('GRANT', input, [input.proof, input.actorUserId ?? null, input.textVersionId], async (tx, ctx) => {
      if (input.proof === 'DOUBLE_OPT_IN') {
        throw new ConsentDomainError('PROOF_NOT_SUPPORTED', 'Double opt-in confirmation is not implemented yet');
      }
      this.assertChannelOperational(input.channel);
      if (!input.actorUserId) throw new ConsentDomainError('SUBJECT_PROOF_REQUIRED', 'An authenticated account is required', ['actorUserId']);
      const account = await this.loadUser(tx, input.tenantId, input.actorUserId);
      if (account.status !== 'ACTIVE' || account.deletedAt || CONSENT_EXCLUDED_ROLES.includes(account.role) || (await this.hasStaffAccount(tx, account.id))) {
        throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'The account cannot grant commercial consent');
      }
      // The account must be the holder of THIS contact (the grant is about his own data only).
      if (ctx.contact.linkedUserId !== account.id) {
        throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'The account is not the holder of the contact');
      }
      if (!ctx.identity.verifiedAt) throw new ConsentDomainError('IDENTITY_NOT_VERIFIED', 'The identity is not verified');
      this.assertNotSuppressed(ctx.state);
      await this.assertTextVersion(tx, input, input.textVersionId);
      if (ctx.state.consent === 'GRANTED' && ctx.state.grantEvent?.textVersionId === input.textVersionId) {
        return { noop: 'ALREADY_GRANTED' };
      }
      return {
        events: [{ action: 'GRANTED', actorType: 'SUBJECT', actorUserId: account.id, userId: account.id, subjectProof: input.proof, reasonCode: null, textVersionId: input.textVersionId }],
      };
    }, false, options);
  }

  /**
   * M5.2-S3 (D-MKT-60) — The ONLY path of a `DOUBLE_OPT_IN` grant: the holder confirmed, with his own action, a request that the ledger
   * already holds as pending. There is no `proof` parameter and no actor (SUBJECT without a user): ADMIN, MARKETING and SYSTEM can
   * never reach it, and `grantConsent` keeps rejecting `DOUBLE_OPT_IN`. A suppression blocks it; a revocation after the request
   * (which clears the pending state) blocks it; only the CURRENT text can be accepted.
   */
  confirmDoubleOptIn(raw: unknown, hooks: DoubleOptInHooks): Promise<ConsentRecordResult> {
    const input = this.parse(confirmDoubleOptInInputSchema, raw);
    return this.run('GRANT_DOI', input, [input.textVersionId], async (tx, ctx) => {
      this.assertChannelOperational(input.channel);
      this.assertNotSuppressed(ctx.state);
      if (!ctx.state.pendingRequest) throw new ConsentDomainError('NO_PENDING_REQUEST', 'There is no pending request to confirm');
      await this.assertTextVersion(tx, input, input.textVersionId);
      await hooks.verifyRequest(tx, ctx);
      return {
        events: [{ action: 'GRANTED', actorType: 'SUBJECT', actorUserId: null, userId: null, subjectProof: 'DOUBLE_OPT_IN', reasonCode: null, textVersionId: input.textVersionId }],
      };
    }, false, { afterWrite: hooks.afterWrite });
  }

  revokeConsent(raw: unknown, options?: ConsentCallOptions): Promise<ConsentRecordResult> {
    const input = this.parse(revokeConsentInputSchema, raw);
    return this.run('REVOKE', input, [input.actorType, input.actorUserId ?? null], async (tx, ctx) => {
      let userId: string | null = null;
      if (input.actorType === 'ADMIN') {
        await this.assertAdmin(tx, input.tenantId, input.actorUserId);
      } else if (input.actorUserId) {
        const account = await this.loadUser(tx, input.tenantId, input.actorUserId);
        if (ctx.contact.linkedUserId !== account.id) throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'The account is not the holder of the contact');
        userId = account.id;
      }
      if (ctx.state.consent === 'REVOKED' && !ctx.state.pendingRequest) return { noop: 'ALREADY_REVOKED' };
      if (ctx.state.consent !== 'GRANTED' && !ctx.state.voidedBySuppression && !ctx.state.pendingRequest && ctx.state.consent !== 'REVOKED') {
        if (options?.tolerateNothingToRevoke) return { noop: 'NOTHING_TO_REVOKE' };
        throw new ConsentDomainError('NOTHING_TO_REVOKE', 'There is no consent or pending request to revoke');
      }
      return {
        events: [{ action: 'REVOKED', actorType: input.actorType, actorUserId: input.actorUserId ?? null, userId, subjectProof: null, reasonCode: null, textVersionId: null }],
      };
    }, true, options);
  }

  suppress(raw: unknown, options?: ConsentCallOptions): Promise<ConsentRecordResult> {
    const input = this.parse(suppressConsentInputSchema, raw);
    return this.run('SUPPRESS', input, [input.actorType, input.actorUserId ?? null, input.reasonCode], async (tx, ctx) => {
      let userId: string | null = null;
      if (input.actorType === 'ADMIN') {
        await this.assertAdmin(tx, input.tenantId, input.actorUserId);
      } else if (input.actorType === 'SYSTEM') {
        if (input.actorUserId) throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'A SYSTEM actor carries no user');
      } else {
        // The holder may only ask not to be contacted at all (erasure request) through this path.
        if (input.reasonCode !== 'DATA_ERASURE_REQUEST') throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'A holder may only suppress through an erasure request');
        if (input.actorUserId) {
          const account = await this.loadUser(tx, input.tenantId, input.actorUserId);
          if (ctx.contact.linkedUserId !== account.id) throw new ConsentDomainError('ACTOR_NOT_ALLOWED', 'The account is not the holder of the contact');
          userId = account.id;
        }
      }
      if (ctx.state.suppressed) return { noop: 'ALREADY_SUPPRESSED' };
      return {
        events: [{ action: 'SUPPRESSED', actorType: input.actorType, actorUserId: input.actorUserId ?? null, userId, subjectProof: null, reasonCode: input.reasonCode, textVersionId: null }],
      };
    }, true, options);
  }

  liftSuppression(raw: unknown, options?: ConsentCallOptions): Promise<ConsentRecordResult> {
    const input = this.parse(liftSuppressionInputSchema, raw);
    return this.run('LIFT', input, [input.actorUserId, input.reasonCode], async (tx, ctx) => {
      await this.assertAdmin(tx, input.tenantId, input.actorUserId);
      if (!ctx.state.suppressed) throw new ConsentDomainError('NO_SUPPRESSION_TO_LIFT', 'There is no suppression in force');
      // Lifting grants NOTHING: consent stays as it was (a grant older than the suppression stays void).
      return {
        events: [{ action: 'SUPPRESSION_LIFTED', actorType: 'ADMIN', actorUserId: input.actorUserId, userId: null, subjectProof: null, reasonCode: input.reasonCode, textVersionId: null }],
      };
    }, true, options);
  }

  /**
   * Internal read of the effective consent of an identity (default: the active primary identity of the channel).
   * Tenant-scoped; it does not evaluate age, account or role (that is `CommercialEligibilityService`).
   */
  async getEffectiveState(tenantId: string, contactId: string, channel: ConsentChannel, identityId?: string | null): Promise<EffectiveConsentState & { identityId: string | null }> {
    const type = channel === 'EMAIL' ? 'EMAIL' : 'PHONE';
    let identity: IdentityRow | null = null;
    if (identityId) {
      identity = await this.prisma.contactIdentity.findFirst({ where: { id: identityId, contactId, tenantId, type } });
    } else {
      identity = await this.prisma.contactIdentity.findFirst({ where: { contactId, tenantId, type, isPrimary: true, retiredAt: null } });
    }
    const rows = await this.prisma.commercialConsentEvent.findMany({ where: { tenantId, contactId, channel } });
    const state = deriveEffectiveConsent(rows.map(toFacts), identity?.id ?? null);
    return { ...state, identityId: identity?.id ?? null };
  }

  // -------------------------------------------------------------------------------------------------------------

  private parse<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: Array<string | number> }> } } }, raw: unknown): T {
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? 'input')))];
      throw new ConsentDomainError('INVALID_INPUT', 'Invalid consent input', fields);
    }
    return parsed.data;
  }

  private system(action: ConsentAction): Planned {
    return { action, actorType: 'SYSTEM', actorUserId: null, userId: null, subjectProof: null, reasonCode: null, textVersionId: null };
  }

  private assertChannelOperational(channel: ConsentChannel) {
    // No phone verification and no configured provider: WhatsApp consent cannot be requested or granted (D-MKT-3, D-MKT-23).
    if (channel === 'WHATSAPP') throw new ConsentDomainError('CHANNEL_UNAVAILABLE', 'WhatsApp consent is not available yet');
  }

  private assertNotSuppressed(state: EffectiveConsentState) {
    if (state.suppressed) throw new ConsentDomainError('SUPPRESSED', 'A commercial suppression is in force');
  }

  private async assertTextVersion(tx: Tx, base: Base, textVersionId: string) {
    const version = await tx.consentTextVersion.findFirst({
      where: { id: textVersionId, tenantId: base.tenantId, channel: base.channel, purpose: base.purpose },
      select: { id: true },
    });
    if (!version) throw new ConsentDomainError('TEXT_VERSION_NOT_FOUND', 'The consent text version does not exist for this tenant, channel and purpose');
    // Only the CURRENT wording can be accepted: the holder must have seen the latest text.
    const newer = await tx.consentTextVersion.findMany({ where: { tenantId: base.tenantId, channel: base.channel, purpose: base.purpose }, select: { id: true, version: true } });
    const latest = newer.reduce((max, r) => Math.max(max, r.version), 0);
    if (newer.find((r) => r.id === textVersionId)?.version !== latest) {
      throw new ConsentDomainError('TEXT_VERSION_SUPERSEDED', 'A newer consent text version exists');
    }
  }

  private async loadUser(tx: Tx, tenantId: string, userId: string) {
    const user = await tx.user.findFirst({ where: { id: userId, tenantId }, select: { id: true, role: true, status: true, deletedAt: true } });
    if (!user) throw new ConsentDomainError('ACTOR_TENANT_MISMATCH', 'The actor does not belong to the tenant');
    return user;
  }

  private async hasStaffAccount(tx: Tx, userId: string): Promise<boolean> {
    const [staff, scanner] = await Promise.all([
      tx.marketingStaffAccount.findFirst({ where: { userId }, select: { id: true } }),
      tx.scannerAccount.findFirst({ where: { scannerUserId: userId }, select: { id: true } }),
    ]);
    return Boolean(staff || scanner);
  }

  private assertAdmin(tx: Tx, tenantId: string, actorUserId: string | null | undefined) {
    return assertActiveAdmin(tx, tenantId, actorUserId);
  }

  private async run(
    op: string,
    base: Base,
    hashParts: Array<string | null>,
    plan: (
      tx: Tx,
      ctx: { contact: ContactRow; identity: IdentityRow; state: EffectiveConsentState },
    ) => Promise<{ events: Planned[] } | { noop: 'ALREADY_SUPPRESSED' | 'ALREADY_REVOKED' | 'ALREADY_GRANTED' | 'NOTHING_TO_REVOKE' }>,
    allowRetiredIdentity: boolean,
    options?: ConsentCallOptions,
  ): Promise<ConsentRecordResult> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const outcome = await this.execute(tx, op, base, hashParts, plan, allowRetiredIdentity);
          if (options?.afterWrite) await options.afterWrite(tx, outcome);
          return outcome;
        });
      } catch (error) {
        if (isRetryable(error) && attempt < MAX_ATTEMPTS) continue;
        if (isRetryable(error)) throw new ConsentDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent consent change did not settle');
        throw error;
      }
    }
    throw new ConsentDomainError('CONCURRENCY_EXHAUSTED', 'Concurrent consent change did not settle');
  }

  private async execute(
    tx: Tx,
    op: string,
    base: Base,
    hashParts: Array<string | null>,
    plan: Parameters<ConsentService['run']>[3],
    allowRetiredIdentity: boolean,
  ): Promise<ConsentRecordResult> {
    const { tenantId, contactId, channel } = base;
    const tenant = await tx.tenant.findFirst({ where: { id: tenantId, isActive: true, deletedAt: null }, select: { id: true } });
    if (!tenant) throw new ConsentDomainError('TENANT_NOT_FOUND', 'Tenant not found or inactive');

    // Serialize every writer of this contact: deterministic order and no lost updates.
    await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${contactId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId } });
    if (!contact) throw new ConsentDomainError('CONTACT_NOT_FOUND', 'Contact not found');
    if (contact.deletedAt || contact.anonymizedAt) throw new ConsentDomainError('CONTACT_UNAVAILABLE', 'The contact is deleted or anonymized');

    // Idempotency first: the same requestKey with the same request is a replay (even if the state moved on); another request conflicts.
    const payloadHash = computePayloadHash([op, tenantId, contactId, channel, base.purpose, base.identityId ?? null, base.sourceEntityType ?? null, base.sourceEntityId ?? null, ...hashParts]);
    const prior = await tx.commercialConsentEvent.findFirst({ where: { tenantId, sourceChannel: base.sourceChannel, requestKey: base.requestKey } });
    if (prior) {
      if (prior.payloadHash === payloadHash) {
        return { status: 'OK', eventId: prior.id, action: prior.action as ConsentAction, streamSeq: prior.streamSeq, replayed: true };
      }
      throw new ConsentDomainError('IDEMPOTENCY_CONFLICT', 'The requestKey was already used with a different request');
    }

    const identity = await this.resolveIdentity(tx, base, allowRetiredIdentity);
    const rows = await tx.commercialConsentEvent.findMany({ where: { tenantId, contactId, channel } });
    const state = deriveEffectiveConsent(rows.map(toFacts), identity.id);

    const planned = await plan(tx, { contact, identity, state });
    if ('noop' in planned) return { status: 'NOOP', reason: planned.noop };

    let seq = rows.reduce((max, r) => Math.max(max, r.streamSeq), 0);
    let last: { id: string; action: ConsentAction; streamSeq: number } | null = null;
    const adminAction = op in ADMIN_AUDIT_ACTION ? ADMIN_AUDIT_ACTION[op as keyof typeof ADMIN_AUDIT_ACTION] : null;
    for (const [index, event] of planned.events.entries()) {
      seq += 1;
      const isLast = index === planned.events.length - 1;
      const created = await tx.commercialConsentEvent.create({
        data: {
          tenantId,
          contactId,
          identityId: identity.id,
          identityType: identity.type,
          channel,
          purpose: base.purpose,
          action: event.action,
          actorType: event.actorType,
          actorUserId: event.actorUserId,
          userId: event.userId,
          subjectProof: event.subjectProof,
          reasonCode: event.reasonCode,
          sourceChannel: base.sourceChannel,
          sourceEntityType: base.sourceEntityType ?? null,
          sourceEntityId: base.sourceEntityId ?? null,
          textVersionId: event.textVersionId,
          requestKey: isLast ? base.requestKey : derivedRequestKey('auto', base.requestKey),
          payloadHash: isLast ? payloadHash : computePayloadHash([op, 'auto', payloadHash, event.action]),
          streamSeq: seq,
        },
      });
      last = { id: created.id, action: event.action, streamSeq: seq };
      // M3 (D-MKT-30): administrative actions on consents are audited in the SAME transaction; an audit failure rolls the event back.
      // Only references are stored (ids, channel, purpose, reason code): no personal data, text, token or credential.
      if (adminAction && event.actorType === 'ADMIN' && event.actorUserId) {
        await tx.auditLog.create({
          data: {
            tenantId,
            actorId: event.actorUserId,
            actorRole: 'ADMIN',
            action: adminAction,
            entityType: 'CommercialConsentEvent',
            entityId: created.id,
            metadata: { contactId, channel, purpose: base.purpose, ledgerAction: event.action, streamSeq: seq, reasonCode: event.reasonCode },
          },
        });
      }
    }
    return { status: 'OK', eventId: (last as NonNullable<typeof last>).id, action: (last as NonNullable<typeof last>).action, streamSeq: (last as NonNullable<typeof last>).streamSeq, replayed: false };
  }

  /** Identity of the contact for the channel: explicit (must belong to the contact and tenant) or the active primary one. */
  private async resolveIdentity(tx: Tx, base: Base, allowRetired: boolean): Promise<IdentityRow> {
    const { tenantId, contactId, channel } = base;
    const type = channel === 'EMAIL' ? 'EMAIL' : 'PHONE';
    let identity: IdentityRow | null;
    if (base.identityId) {
      identity = await tx.contactIdentity.findFirst({ where: { id: base.identityId, contactId, tenantId, type } });
    } else {
      identity = await tx.contactIdentity.findFirst({ where: { contactId, tenantId, type, isPrimary: true, retiredAt: null } });
      if (!identity && allowRetired) {
        const all = await tx.contactIdentity.findMany({ where: { contactId, tenantId, type } });
        identity = all.sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())[0] ?? null;
      }
    }
    if (!identity || identity.anonymizedAt || (!allowRetired && identity.retiredAt)) {
      throw new ConsentDomainError('IDENTITY_NOT_FOUND', 'The identity does not belong to the contact or is not active');
    }
    return identity;
  }
}
