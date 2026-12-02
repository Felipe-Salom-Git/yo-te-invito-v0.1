import { Injectable, Logger } from '@nestjs/common';
import type { MarketingCampaign, MarketingCampaignRecipient } from '@prisma/client';
import { classifySendOutcome, decideAfterAttempt, type FrozenContent, type SendFailureKind } from '@yo-te-invito/shared';
import { SEND_BUDGET_WINDOW_MS, sendBudgetRule } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { EmailService } from '../../email/email.service';
import { getDefaultSupportEmail } from '../../email/templates/email-template.util';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsentService } from '../consent/consent.service';
import { verifyFrozenIntegrity } from './campaign-audience.service';
import { CampaignConfigService, sendingBlockers } from './campaign-config';
import { isAllowedSenderAddress } from './campaign-policy';
import { CampaignRecipientGuardService } from './campaign-recipient-guard.service';
import { renderCampaignEmail } from './campaign-renderer';
import { buildOneClickUrl, buildUnsubscribeUrl, deriveUnsubscribeToken, listUnsubscribeHeaders, messageIdFor } from './campaign-token.util';

export type AttemptResult =
  | { kind: 'SENT' }
  | { kind: 'SKIPPED'; reason: string }
  | { kind: 'RETRY'; status: 'PENDING' | 'UNCERTAIN'; nextAttemptAt: Date }
  | { kind: 'FAILED'; failureCode: string }
  | { kind: 'UNCERTAIN_EXHAUSTED' }
  | { kind: 'CANCELLED' }
  | { kind: 'DEFERRED'; reason: 'GATES' | 'BUDGET' | 'LIMITER' | 'SENDER' }
  | { kind: 'NOOP'; reason: 'NOT_FOUND' | 'NOT_DUE' | 'NOT_PENDING' | 'CAMPAIGN_NOT_RUNNING' | 'LOST_CLAIM' };

/** A claimed recipient that is not finished by then is considered interrupted (worker crash) and treated as UNCERTAIN. */
export const CLAIM_LEASE_MS = 5 * 60_000;
const OPEN = ['PENDING', 'UNCERTAIN'] as const;
/** Campaigns that already ran can still process recipients of a MANUAL resend (their status is the outcome of the original run). */
const RESENDABLE_CAMPAIGN = ['COMPLETED', 'PARTIAL', 'FAILED'];

const formatFrom = (name: string, address: string) => `"${name.replace(/["\\\r\n<>]/g, ' ').trim()}" <${address}>`;

/**
 * M5-S5 (D-MKT-42) — THE single place where a Marketing e-mail is handed to the provider (first attempts, retries, recovered jobs and
 * manual resends all come here). Order, each step a guarantee:
 *  1. gates: switch, budget, authorised sender, unsubscribe secret, public API URL — closed ⇒ NOTHING is sent and nothing changes;
 *  2. cancellation, delivery window and integrity of what was confirmed;
 *  3. daily budget (a reservation: given back if the attempt does not reach the provider);
 *  4. SHORT transaction: lock the contact row, re-evaluate eligibility (consent ledger) and CLAIM the recipient (status SENDING + lease);
 *  5. SMTP **outside any database transaction or lock**;
 *  6. record the outcome: ACCEPTED is final and never retried; a confirmed rejection of the recipient is final; temporary errors,
 *     interruptions and uncertain results are retried (bounded, backoff) because there is no evidence of acceptance.
 * Único punto de envío del motor: compuertas, reevaluación, reclamo corto, SMTP fuera de la transacción, resultado explícito.
 */
@Injectable()
export class CampaignDispatcherService {
  private readonly logger = new Logger(CampaignDispatcherService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: CampaignConfigService,
    private readonly limiter: RateLimiterService,
    private readonly guard: CampaignRecipientGuardService,
    private readonly email: EmailService,
    private readonly consent: ConsentService,
  ) {}

  async attempt(recipientId: string, now: Date = new Date()): Promise<AttemptResult> {
    const recipient = await this.prisma.marketingCampaignRecipient.findFirst({ where: { id: recipientId } });
    if (!recipient) return { kind: 'NOOP', reason: 'NOT_FOUND' };
    if (!(OPEN as readonly string[]).includes(recipient.status)) return { kind: 'NOOP', reason: 'NOT_PENDING' };
    // Every piece of pending work carries its due time. An UNCERTAIN recipient WITHOUT one has exhausted its retries: only a manual resend can move it.
    if (!recipient.nextAttemptAt || recipient.nextAttemptAt.getTime() > now.getTime()) return { kind: 'NOOP', reason: 'NOT_DUE' };
    const campaign = await this.prisma.marketingCampaign.findFirst({ where: { id: recipient.campaignId, tenantId: recipient.tenantId } });
    if (!campaign) return { kind: 'NOOP', reason: 'NOT_FOUND' };
    const manualResend = recipient.lastResendRequestKey !== null;

    // 1. Gates: closed ⇒ nothing is sent and the recipient is left exactly as it was.
    const config = this.cfg.get();
    if (sendingBlockers(config).length > 0) return { kind: 'DEFERRED', reason: 'GATES' };
    const sender = campaign.senderSnapshot as { fromName: string; fromAddress: string; replyTo: string | null } | null;
    if (!sender || !isAllowedSenderAddress(sender.fromAddress, config)) return { kind: 'DEFERRED', reason: 'SENDER' };

    // 2. Cancellation, state, window, integrity.
    if (campaign.cancelRequestedAt || campaign.status === 'CANCELLED') return this.cancel(recipient);
    const runnable = campaign.status === 'SENDING' || (manualResend && RESENDABLE_CAMPAIGN.includes(campaign.status));
    if (!runnable) return { kind: 'NOOP', reason: 'CAMPAIGN_NOT_RUNNING' };
    const base = (manualResend ? recipient.lastResendAt : campaign.scheduledAt) ?? campaign.scheduledAt ?? now;
    const deadline = base.getTime() + config.retry.deliveryWindowMs;
    if (now.getTime() > deadline) return this.skip(recipient, 'DELIVERY_WINDOW_EXPIRED');
    if (!verifyFrozenIntegrity(campaign)) return this.skip(recipient, 'INTEGRITY');

    // 3. Daily budget (attempts, retries and resends all consume it). Redis down ⇒ fail closed (deferred, nothing sent).
    const budget = await this.limiter.consume(sendBudgetRule(config.dailyBudget), { tenantId: recipient.tenantId, subject: 'all' }, 1);
    if (!budget.ok) {
      const wait = budget.reason === 'LIMITED' ? budget.retryAfterSeconds : 60;
      await this.prisma.marketingCampaignRecipient.updateMany({ where: { id: recipient.id, status: recipient.status }, data: { nextAttemptAt: new Date(now.getTime() + Math.min(wait, SEND_BUDGET_WINDOW_MS / 1000) * 1000) } });
      return { kind: 'DEFERRED', reason: budget.reason === 'LIMITED' ? 'BUDGET' : 'LIMITER' };
    }

    // 4. Short transaction: lock the contact, re-evaluate, claim. No network call inside.
    let check: Awaited<ReturnType<CampaignRecipientGuardService['check']>> = { ok: false, skipReason: 'NOT_CHECKED' };
    let claimed = false;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Contact" WHERE "id" = ${recipient.contactId} AND "tenantId" = ${recipient.tenantId} FOR UPDATE`;
      check = await this.guard.check(recipient);
      if (!check.ok) {
        await tx.marketingCampaignRecipient.updateMany({
          where: { id: recipient.id, status: recipient.status },
          data: { status: 'SKIPPED', skipReason: check.skipReason, claimedUntil: null, nextAttemptAt: null },
        });
        return;
      }
      const res = await tx.marketingCampaignRecipient.updateMany({
        where: { id: recipient.id, tenantId: recipient.tenantId, status: recipient.status, attempts: recipient.attempts },
        data: { status: 'SENDING', claimedUntil: new Date(now.getTime() + CLAIM_LEASE_MS), attempts: recipient.attempts + 1, lastAttemptAt: now, nextAttemptAt: null },
      });
      claimed = res.count === 1;
    });
    if (!check.ok) {
      await this.limiter.release(budget.reservation);
      return { kind: 'SKIPPED', reason: check.skipReason };
    }
    if (!claimed) {
      await this.limiter.release(budget.reservation);
      return { kind: 'NOOP', reason: 'LOST_CLAIM' };
    }

    // 5. The provider call: no transaction, no row lock.
    const result = await this.send(campaign, recipient, check, sender, config);

    // 6. The outcome.
    const attemptsMade = recipient.attempts + 1;
    const decision = decideAfterAttempt({
      policy: config.retry,
      result: classifySendOutcome(result.ok ? { ok: true } : { ok: false, kind: result.kind }),
      attemptsMade,
      now: now.getTime(),
      deadline,
      failureCode: result.ok ? null : result.code,
    });
    const accepted = decision.status === 'SENT';
    const res = await this.prisma.marketingCampaignRecipient.updateMany({
      // ACCEPTED is final even if the reconciler already turned the claim into UNCERTAIN meanwhile; everything else only updates a live claim.
      where: { id: recipient.id, status: accepted ? { in: ['SENDING', 'UNCERTAIN'] } : 'SENDING' },
      data: {
        status: decision.status,
        lastResult: decision.lastResult,
        failureCode: decision.failureCode,
        nextAttemptAt: decision.nextAttemptAt === null ? null : new Date(decision.nextAttemptAt),
        claimedUntil: null,
        ...(accepted ? { sentAt: new Date(), providerMessageId: result.ok ? result.providerMessageId ?? null : null, skipReason: null } : {}),
      },
    });
    if (res.count !== 1) this.logger.warn('campaign recipient outcome not recorded (claim was lost)');
    if (decision.suppressHardBounce) await this.suppressHardBounce(recipient);
    if (accepted) return { kind: 'SENT' };
    if (decision.status === 'FAILED') return { kind: 'FAILED', failureCode: decision.failureCode ?? 'SEND_FAILED' };
    if (decision.nextAttemptAt === null) return { kind: 'UNCERTAIN_EXHAUSTED' };
    return { kind: 'RETRY', status: decision.status === 'UNCERTAIN' ? 'UNCERTAIN' : 'PENDING', nextAttemptAt: new Date(decision.nextAttemptAt) };
  }

  private async send(
    campaign: MarketingCampaign,
    recipient: MarketingCampaignRecipient,
    check: { ok: true; email: string; firstName: string | null },
    sender: { fromName: string; fromAddress: string; replyTo: string | null },
    config: ReturnType<CampaignConfigService['get']>,
  ): Promise<{ ok: true; providerMessageId?: string } | { ok: false; kind: SendFailureKind; code: string }> {
    // The token is re-derived on every attempt (never stored raw); the Message-ID is the same for every retry of this recipient.
    const token = deriveUnsubscribeToken(config.unsubscribeSecret as string, recipient.id);
    const rendered = renderCampaignEmail({
      content: campaign.frozenContent as unknown as FrozenContent,
      firstName: check.firstName,
      unsubscribeUrl: buildUnsubscribeUrl(config.webBaseUrl, token),
      supportEmail: getDefaultSupportEmail(),
    });
    try {
      const r = await this.email.send({
        to: check.email,
        from: formatFrom(sender.fromName, sender.fromAddress),
        ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
        headers: listUnsubscribeHeaders(buildOneClickUrl(config.apiBaseUrl as string, token)),
        messageId: messageIdFor(recipient.messageKey, sender.fromAddress),
      });
      if (r.ok) return { ok: true, providerMessageId: r.providerMessageId };
      return { ok: false, kind: r.failureKind ?? 'UNKNOWN', code: String(r.errorCode ?? 'SEND_FAILED').slice(0, 60) };
    } catch {
      // An exception after handing the message over is indistinguishable from a failure before: UNCERTAIN.
      return { ok: false, kind: 'UNKNOWN', code: 'SEND_EXCEPTION' };
    }
  }

  private async cancel(recipient: MarketingCampaignRecipient): Promise<AttemptResult> {
    await this.prisma.marketingCampaignRecipient.updateMany({ where: { id: recipient.id, status: { in: ['PENDING', 'UNCERTAIN'] } }, data: { status: 'CANCELLED', nextAttemptAt: null } });
    return { kind: 'CANCELLED' };
  }

  private async skip(recipient: MarketingCampaignRecipient, reason: string): Promise<AttemptResult> {
    await this.prisma.marketingCampaignRecipient.updateMany({ where: { id: recipient.id, status: { in: ['PENDING', 'UNCERTAIN'] } }, data: { status: 'SKIPPED', skipReason: reason, nextAttemptAt: null } });
    return { kind: 'SKIPPED', reason };
  }

  /** Only a CONFIRMED rejection of the recipient (never an authentication, configuration, provider or quota error). Failure here never fails the attempt. */
  private async suppressHardBounce(recipient: MarketingCampaignRecipient): Promise<void> {
    try {
      await this.consent.suppress({
        tenantId: recipient.tenantId,
        contactId: recipient.contactId,
        channel: 'EMAIL',
        sourceChannel: 'CAMPAIGN_ENGINE',
        requestKey: `mkt-hb-${recipient.id}`,
        actorType: 'SYSTEM',
        reasonCode: 'HARD_BOUNCE',
      } as never);
    } catch {
      this.logger.warn('hard bounce suppression could not be recorded');
    }
  }
}
