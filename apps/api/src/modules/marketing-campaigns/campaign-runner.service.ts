import { Injectable, Logger } from '@nestjs/common';
import type { MarketingCampaign, Prisma } from '@prisma/client';
import { decideAfterAttempt, decideScheduleStart, finalizeCampaignOutcome, type FrozenContent, type MarketingCampaignStatus } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import { CampaignAudienceService, verifyFrozenIntegrity } from './campaign-audience.service';
import { CampaignConfigService, sendingBlockers } from './campaign-config';
import { MarketingSendersService } from './marketing-senders.service';
import { PublicationResolverService } from './publication-resolver.service';

/** Where recipients are handed to the worker. BullMQ in production; a fake in the tests. No queue ⇒ nothing is dispatched. */
export interface CampaignJobQueue {
  /** `attempt` identifies the work slot: same slot ⇒ same job id (duplicates ignored); a retry, deferral or resend is a NEW slot (M8, H-35). */
  enqueueRecipient(recipientId: string, attempt: number | string): Promise<void>;
}

export interface TickSummary {
  started: number;
  missed: number;
  recovered: number;
  dispatched: number;
  finalized: number;
}

const START_BATCH = 20;
const RECOVER_BATCH = 200;
const DISPATCH_BATCH = 500;
const FINALIZE_BATCH = 50;
/** A campaign that stays PREPARING longer than this (a crashed instance) is resumed by the reconciler. */
export const PREPARE_LEASE_MS = 10 * 60_000;

/**
 * M5-S5 (D-MKT-47) — Reconciler of the campaign engine. The DATABASE is the source of truth and every transition is a CONDITIONAL
 * update (the previous status is part of the WHERE), so any number of instances can run it concurrently: exactly one wins each
 * step. Nothing depends on in-memory timers: a restart, a flushed Redis or a lost job is repaired by the next tick.
 * Steps: start the due campaigns (or mark them SCHEDULE_MISSED after the 30-minute grace window or when something changed),
 * turn expired claims into UNCERTAIN (worker crash), hand due recipients to the queue, and close the finished campaigns.
 * Reconciliador: la base de datos manda, toda transición es condicional, sin temporizadores en memoria.
 */
@Injectable()
export class CampaignRunnerService {
  private readonly logger = new Logger(CampaignRunnerService.name);
  private queue: CampaignJobQueue | null = null;
  private readonly owner = `inst-${Math.random().toString(36).slice(2, 10)}`;

  constructor(
    private readonly prisma: PrismaService,
    private readonly cfg: CampaignConfigService,
    private readonly senders: MarketingSendersService,
    private readonly publications: PublicationResolverService,
    private readonly audience: CampaignAudienceService,
    private readonly audit: MarketingAudit,
  ) {}

  attachQueue(queue: CampaignJobQueue | null): void {
    this.queue = queue;
  }

  async tick(now: Date = new Date()): Promise<TickSummary> {
    const s: TickSummary = { started: 0, missed: 0, recovered: 0, dispatched: 0, finalized: 0 };
    const r = await this.reconcileScheduled(now);
    s.started = r.started;
    s.missed = r.missed;
    s.recovered = (await this.recoverStaleClaims(now)) + (await this.resumeStalePreparation(now));
    s.dispatched = await this.dispatchDue(now);
    s.finalized = await this.finalizeRunning(now);
    return s;
  }

  /** SCHEDULED campaigns that are due: start, wait (a gate is closed) or mark SCHEDULE_MISSED. */
  async reconcileScheduled(now: Date): Promise<{ started: number; missed: number }> {
    const out = { started: 0, missed: 0 };
    const due = await this.prisma.marketingCampaign.findMany({ where: { status: 'SCHEDULED', scheduledAt: { lte: now } }, orderBy: { scheduledAt: 'asc' }, take: START_BATCH });
    for (const c of due) {
      const blockers = sendingBlockers(this.cfg.get());
      const decision = decideScheduleStart({ now: now.getTime(), scheduledAt: (c.scheduledAt as Date).getTime(), gatesOpen: blockers.length === 0 });
      if (decision.action === 'WAIT') {
        if (blockers.length > 0 && c.blockedReason !== blockers[0]) await this.prisma.marketingCampaign.updateMany({ where: { id: c.id, status: 'SCHEDULED' }, data: { blockedReason: blockers[0] } });
        continue;
      }
      if (decision.action === 'MISSED') {
        if (await this.markMissed(c, blockers[0] ?? 'GRACE_EXPIRED')) out.missed += 1;
        continue;
      }
      const result = await this.start(c, now);
      if (result === 'STARTED') out.started += 1;
      if (result === 'MISSED') out.missed += 1;
    }
    return out;
  }

  private async markMissed(c: MarketingCampaign, reason: string): Promise<boolean> {
    const res = await this.prisma.marketingCampaign.updateMany({ where: { id: c.id, tenantId: c.tenantId, status: 'SCHEDULED' }, data: { status: 'SCHEDULE_MISSED', blockedReason: reason.slice(0, 60) } });
    return res.count === 1;
  }

  private async start(c: MarketingCampaign, now: Date): Promise<'STARTED' | 'MISSED' | 'LOST'> {
    // Pre-flight while it is still SCHEDULED: what was confirmed must still hold. Otherwise it is NOT sent: review and reschedule.
    if (!verifyFrozenIntegrity(c)) return (await this.markMissed(c, 'INTEGRITY')) ? 'MISSED' : 'LOST';
    const snap = c.senderSnapshot as { id: string } | null;
    try {
      await this.senders.requireUsable(c.tenantId, snap?.id ?? '');
    } catch {
      return (await this.markMissed(c, 'SENDER_UNAVAILABLE')) ? 'MISSED' : 'LOST';
    }
    const unavailable = await this.publications.unavailableAfterFreeze(c.tenantId, (c.frozenContent as unknown as FrozenContent).blocks);
    if (unavailable.length > 0) return (await this.markMissed(c, 'PUBLICATION_UNAVAILABLE')) ? 'MISSED' : 'LOST';

    const claim = await this.prisma.marketingCampaign.updateMany({
      where: { id: c.id, tenantId: c.tenantId, status: 'SCHEDULED' },
      data: { status: 'PREPARING', startedAt: now, leaseOwner: this.owner, leaseUntil: new Date(now.getTime() + PREPARE_LEASE_MS), blockedReason: null },
    });
    if (claim.count !== 1) return 'LOST';
    await this.audit.recordSystem(c.tenantId, { action: 'MARKETING_CAMPAIGN_STARTED', entityType: 'MarketingCampaign', entityId: c.id, metadata: { scheduledAt: (c.scheduledAt as Date).toISOString() } });
    await this.finishPreparation({ ...c, status: 'PREPARING' } as MarketingCampaign, now);
    return 'STARTED';
  }

  /** Materialises the recipients (idempotent) and opens the sending. Also used to RESUME a preparation interrupted by a crash. */
  private async finishPreparation(c: MarketingCampaign, now: Date): Promise<void> {
    try {
      const r = await this.audience.materialize(c, now);
      const data: Prisma.MarketingCampaignUncheckedUpdateManyInput =
        r.recipients === 0
          ? { status: 'FAILED', completedAt: now, blockedReason: 'AUDIENCE_EMPTY', leaseUntil: null, leaseOwner: null }
          : { status: 'SENDING', preparedAt: now, leaseUntil: null, leaseOwner: null };
      await this.prisma.marketingCampaign.updateMany({
        where: { id: c.id, tenantId: c.tenantId, status: 'PREPARING' },
        data: { ...data, matchingCount: r.matching, eligibleCount: r.recipients, excludedCount: r.excluded, ...(r.excludedReasons ? { excludedReasons: r.excludedReasons } : {}) },
      });
    } catch (error) {
      this.logger.error(`campaign preparation failed (${c.id})`);
      await this.prisma.marketingCampaign.updateMany({
        where: { id: c.id, tenantId: c.tenantId, status: 'PREPARING' },
        data: { status: 'FAILED', completedAt: now, blockedReason: (error as { code?: string })?.code?.slice(0, 60) ?? 'PREPARATION_FAILED', leaseUntil: null, leaseOwner: null },
      });
    }
  }

  /** PREPARING campaigns whose lease expired (the instance died): resume. */
  async resumeStalePreparation(now: Date): Promise<number> {
    const stale = await this.prisma.marketingCampaign.findMany({ where: { status: 'PREPARING', leaseUntil: { lt: now } }, take: START_BATCH });
    let n = 0;
    for (const c of stale) {
      const claim = await this.prisma.marketingCampaign.updateMany({
        where: { id: c.id, status: 'PREPARING', leaseUntil: c.leaseUntil },
        data: { leaseOwner: this.owner, leaseUntil: new Date(now.getTime() + PREPARE_LEASE_MS) },
      });
      if (claim.count !== 1) continue;
      await this.finishPreparation(c, now);
      n += 1;
    }
    return n;
  }

  /** A claim (status SENDING) that expired means the worker died after claiming: the outcome is UNCERTAIN (no evidence of acceptance). */
  async recoverStaleClaims(now: Date): Promise<number> {
    const stale = await this.prisma.marketingCampaignRecipient.findMany({ where: { status: 'SENDING', claimedUntil: { lt: now } }, take: RECOVER_BATCH });
    const policy = this.cfg.get().retry;
    const campaigns = new Map<string, MarketingCampaign | null>();
    let n = 0;
    for (const r of stale) {
      if (!campaigns.has(r.campaignId)) campaigns.set(r.campaignId, await this.prisma.marketingCampaign.findFirst({ where: { id: r.campaignId, tenantId: r.tenantId } }));
      const c = campaigns.get(r.campaignId);
      const base = (r.lastResendAt ?? c?.scheduledAt ?? now).getTime();
      const d = decideAfterAttempt({ policy, result: 'INTERRUPTED', attemptsMade: Math.max(1, r.attempts), now: now.getTime(), deadline: base + policy.deliveryWindowMs, failureCode: 'WORKER_INTERRUPTED' });
      const res = await this.prisma.marketingCampaignRecipient.updateMany({
        where: { id: r.id, status: 'SENDING', claimedUntil: r.claimedUntil },
        data: { status: d.status, lastResult: d.lastResult, failureCode: d.failureCode, nextAttemptAt: d.nextAttemptAt === null ? null : new Date(d.nextAttemptAt), claimedUntil: null },
      });
      n += res.count;
    }
    return n;
  }

  /** Due recipients (new, retries, resends) go to the queue with a deterministic id per attempt. Gates closed ⇒ nothing is queued. */
  async dispatchDue(now: Date): Promise<number> {
    if (!this.queue || sendingBlockers(this.cfg.get()).length > 0) return 0;
    const due = await this.prisma.marketingCampaignRecipient.findMany({ where: { status: { in: ['PENDING', 'UNCERTAIN'] }, nextAttemptAt: { lte: now } }, orderBy: { nextAttemptAt: 'asc' }, take: DISPATCH_BATCH });
    // M8 (H-35): the slot also carries resendCount and nextAttemptAt. With `attempts` alone a resend (attempts reset to 0) or a recipient deferred by the daily
    // budget (attempts unchanged) reused a job id BullMQ still retained as completed, so the new job was silently ignored and the recipient stalled.
    for (const r of due) await this.queue.enqueueRecipient(r.id, `${r.attempts}-${r.resendCount}-${r.nextAttemptAt ? r.nextAttemptAt.getTime() : 0}`);
    return due.length;
  }

  /** Closes campaigns with nothing left to do (and applies a requested cancellation to the work that has not started). */
  async finalizeRunning(now: Date): Promise<number> {
    const running = await this.prisma.marketingCampaign.findMany({ where: { status: 'SENDING' }, take: FINALIZE_BATCH });
    let n = 0;
    for (const c of running) {
      const where = { tenantId: c.tenantId, campaignId: c.id };
      if (c.cancelRequestedAt) {
        await this.prisma.marketingCampaignRecipient.updateMany({ where: { ...where, status: 'PENDING' }, data: { status: 'CANCELLED', nextAttemptAt: null } });
        await this.prisma.marketingCampaignRecipient.updateMany({ where: { ...where, status: 'UNCERTAIN', nextAttemptAt: { not: null } }, data: { status: 'CANCELLED', nextAttemptAt: null } });
      }
      const count = (status: string, extra: Record<string, unknown> = {}) => this.prisma.marketingCampaignRecipient.count({ where: { ...where, status: status as never, ...extra } });
      const [total, pending, sending, sent, skipped, failed, uncertain, cancelled] = await Promise.all([
        this.prisma.marketingCampaignRecipient.count({ where }),
        count('PENDING'),
        count('SENDING'),
        count('SENT'),
        count('SKIPPED'),
        count('FAILED'),
        count('UNCERTAIN'),
        count('CANCELLED'),
      ]);
      const uncertainScheduled = await count('UNCERTAIN', { nextAttemptAt: { not: null } });
      const outcome = finalizeCampaignOutcome(
        { total, pending: pending + uncertainScheduled, sending, sent, skipped, failed, uncertain: uncertain - uncertainScheduled, cancelled },
        Boolean(c.cancelRequestedAt),
      );
      if (!outcome) continue;
      const res = await this.prisma.marketingCampaign.updateMany({ where: { id: c.id, tenantId: c.tenantId, status: 'SENDING' }, data: { status: outcome as MarketingCampaignStatus, completedAt: now } });
      if (res.count !== 1) continue;
      await this.audit.recordSystem(c.tenantId, { action: 'MARKETING_CAMPAIGN_COMPLETED', entityType: 'MarketingCampaign', entityId: c.id, metadata: { outcome, total, sent, skipped, failed, uncertain: uncertain - uncertainScheduled, cancelled } });
      n += 1;
    }
    return n;
  }
}
