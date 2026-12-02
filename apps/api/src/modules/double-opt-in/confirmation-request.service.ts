import { createHash, randomBytes } from 'node:crypto';
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  COMMERCIAL_PROMOTIONS_PURPOSE,
  DOI_SOURCE_CHANNELS,
  normalizeEmail,
  type ConfirmationSkipReason,
  type ConfirmationSummaryView,
  type PublicSubscriptionBody,
  type RequestConfirmationsBody,
  type RequestConfirmationsResult,
} from '@yo-te-invito/shared';
import { RATE_RULES, doiBudgetRule, doiIdentityRule } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import type { Reservation } from '../../common/rate-limit/rate-limit.types';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailQueueService } from '../../email/email-queue.service';
import { ConsentDomainError } from '../consent/consent.util';
import { ConsentService } from '../consent/consent.service';
import { ContactsCaptureService } from '../contacts/contacts-capture.service';
import { ContactDomainError } from '../contacts/contacts.util';
import { findCurrentEmailText } from '../consumer-profile/consent-intent.util';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { ExternalContactLookupService } from '../marketing-external-contacts/external-contact-lookup.service';
import { DoubleOptInConfigService } from './double-opt-in.config';
import { DoubleOptInError } from './double-opt-in-errors';
import { buildConfirmationEmail, buildConfirmationLink, newConfirmationToken, requestActiveKey } from './double-opt-in.util';

type Origin = 'PUBLIC_SIGNUP' | 'APPROVED_IMPORT';
const DAY_MS = 24 * 3_600_000;
const hex = (n: number) => randomBytes(n).toString('hex');
/** Hash of an address used ONLY as a Redis key of the limiter (never stored as evidence). */
const identityKey = (tenantId: string, email: string) => createHash('sha256').update(`doi-id:${tenantId}:${email}`).digest('hex').slice(0, 32);

interface IssueArgs {
  tenantId: string;
  contactId: string;
  identityId: string;
  email: string;
  origin: Origin;
  importId: string | null;
  actor: { userId: string; role: string } | null;
}

/**
 * M5.2-S3 (D-MKT-60, D-MKT-61) — Creates confirmation requests (double opt-in) and sends the fixed confirmation e-mail.
 * Two origins only: the holder's voluntary request on the public page, and the contacts of an import whose evidence an ADMIN approved.
 * A request is NOT consent: it writes a `REQUESTED` event (pending, never enabling) and a request row; the grant exists only after the
 * holder's own confirmation. Everything is closed by default (switch off, budget 0) and fails closed without Redis.
 */
@Injectable()
export class ConfirmationRequestService {
  private readonly logger = new Logger(ConfirmationRequestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
    private readonly capture: ContactsCaptureService,
    private readonly lookup: ExternalContactLookupService,
    private readonly limiter: RateLimiterService,
    private readonly mail: EmailQueueService,
    private readonly audit: MarketingAudit,
    private readonly config: DoubleOptInConfigService,
  ) {}

  // ---------------------------------------------------------------------------------------------- public signup
  /**
   * The visitor asks to receive commercial e-mails. The answer is ALWAYS the same (it never says whether the address exists, was
   * suppressed, was already subscribed or was rate limited): the only way to learn anything is the mailbox itself.
   */
  async requestFromPublicSignup(tenantId: string, body: PublicSubscriptionBody, ipKey: string): Promise<void> {
    const cfg = this.config.get();
    if (!this.config.isOpen()) return;
    await this.limiter.enforce(RATE_RULES.DOI_PUBLIC_SIGNUP_IP, { tenantId, subject: ipKey });
    const email = normalizeEmail(body.email);
    if (!email) return;

    const taken: Reservation[] = [];
    let queued = false;
    try {
      const id = await this.limiter.consume(doiIdentityRule(cfg.perIdentityPerDay), { tenantId, subject: identityKey(tenantId, email) });
      if (!id.ok) {
        if (id.reason === 'UNAVAILABLE') throw this.unavailable();
        return;
      }
      taken.push(id.reservation);
      const budget = await this.limiter.consume(doiBudgetRule(cfg.dailyBudget), { tenantId, subject: 'tenant' });
      if (!budget.ok) {
        if (budget.reason === 'UNAVAILABLE') throw this.unavailable();
        return;
      }
      taken.push(budget.reservation);

      const state = (await this.lookup.classifyEmails(tenantId, [email])).get(email);
      if (state && (state.state === 'SUPPRESSED' || state.state === 'UNAVAILABLE' || state.state === 'RESTRICTED')) return;
      const captured = await this.capture
        .capture({
          tenantId,
          kind: 'PUBLIC_SIGNUP_CAPTURE',
          channel: 'PUBLIC_SIGNUP',
          requestKey: `pub-${hex(12)}`,
          defaultPhoneCountry: 'AR',
          person: { email, fullName: body.firstName ?? null },
          provenance: { declaredSource: 'PUBLIC_SIGNUP', captureBasis: 'SUBJECT_REQUEST', evidenceKind: null },
        })
        .catch((error) => {
          if (error instanceof ContactDomainError) return null;
          throw error;
        });
      if (!captured || captured.status !== 'OK' || captured.outcome === 'CONTACT_MATCHED_RESTRICTED') return;
      const identity = await this.prisma.contactIdentity.findFirst({ where: { tenantId, emailUniqueKey: email, retiredAt: null } });
      if (!identity || identity.contactId !== captured.contactId) return;
      const ledger = await this.consent.getEffectiveState(tenantId, captured.contactId, 'EMAIL', identity.id);
      // Already subscribed: nothing to ask. A voluntary revocation does NOT block a new, explicit, double-confirmed request by the holder.
      if (ledger.suppressed || ledger.consent === 'GRANTED') return;
      queued = (await this.issue({ tenantId, contactId: captured.contactId, identityId: identity.id, email, origin: 'PUBLIC_SIGNUP', importId: null, actor: null })) === 'QUEUED';
    } finally {
      // Whatever did not end in an e-mail gives its budget back (the per-identity reservation stays: it protects the address).
      if (!queued) for (const r of taken.slice(1)) await this.limiter.release(r);
    }
  }

  // ---------------------------------------------------------------------------------------------- approved imports
  /**
   * MARKETING asks the confirmation of contacts covered by an import whose evidence an ADMIN approved. Per contact: never suppressed,
   * revoked, already subscribed, registered, unavailable or already pending; at most N per identity per day; the global budget applies.
   */
  async requestFromImport(ctx: MarketingContext, body: RequestConfirmationsBody): Promise<RequestConfirmationsResult> {
    if (ctx.role !== 'MARKETING') throw new DoubleOptInError('FORBIDDEN_ROLE');
    if (!this.config.isOpen()) throw new DoubleOptInError('SENDING_DISABLED');
    const cfg = this.config.get();
    await this.limiter.enforce(RATE_RULES.DOI_MARKETING_BATCH, { tenantId: ctx.tenantId, subject: ctx.userId });
    const imp = await this.prisma.contactImport.findFirst({ where: { id: body.importId, tenantId: ctx.tenantId } });
    if (!imp) throw new DoubleOptInError('IMPORT_NOT_FOUND');
    if (imp.evidenceReviewStatus !== 'APPROVED' || imp.captureBasis !== 'PRIOR_REQUEST_EVIDENCED' || (imp.status !== 'COMPLETED' && imp.status !== 'PARTIAL')) {
      throw new DoubleOptInError('IMPORT_NOT_APPROVED');
    }
    const { candidates, remainingAfter } = await this.candidates(ctx.tenantId, imp.id, body.limit);
    const result: RequestConfirmationsResult = { importId: imp.id, considered: candidates.length, requested: 0, skipped: {}, remaining: remainingAfter };
    const skip = (r: ConfirmationSkipReason) => {
      result.skipped[r] = (result.skipped[r] ?? 0) + 1;
    };
    if (candidates.length === 0) return result;
    await this.limiter.enforce(RATE_RULES.DOI_MARKETING_ROWS, { tenantId: ctx.tenantId, subject: ctx.userId }, candidates.length);

    const emails = candidates.flatMap((c) => (c.email ? [c.email] : []));
    const states = await this.lookup.classifyEmails(ctx.tenantId, emails);
    for (const c of candidates) {
      if (!c.email || !c.identityId) {
        skip('NO_ACTIVE_EMAIL');
        continue;
      }
      const s = states.get(c.email);
      if (!s || s.state === 'NEW' || s.state === 'UNAVAILABLE') {
        skip('UNAVAILABLE');
        continue;
      }
      if (s.state === 'SUPPRESSED') {
        skip('SUPPRESSED');
        continue;
      }
      if (s.state === 'RESTRICTED') {
        skip('RESTRICTED_ACCOUNT');
        continue;
      }
      const ledger = await this.consent.getEffectiveState(ctx.tenantId, c.contactId, 'EMAIL', c.identityId);
      if (ledger.suppressed) skip('SUPPRESSED');
      else if (ledger.consent === 'GRANTED') skip('ALREADY_GRANTED');
      else if (ledger.consent === 'REVOKED') skip('REVOKED'); // Marketing never re-asks someone who opted out
      else if (ledger.pendingRequest && (await this.hasOpenRequest(ctx.tenantId, c.identityId))) skip('PENDING');
      else {
        const outcome = await this.guardedIssue(ctx, { contactId: c.contactId, identityId: c.identityId, email: c.email }, imp.id, cfg);
        if (outcome === 'QUEUED') result.requested += 1;
        else skip(outcome);
      }
    }
    result.remaining = (await this.candidates(ctx.tenantId, imp.id, 1)).remainingAfter;
    await this.audit.record(ctx, {
      action: 'MARKETING_CONFIRMATION_REQUESTED',
      entityType: 'ContactImport',
      entityId: imp.id,
      metadata: { considered: result.considered, requested: result.requested, skipped: result.skipped as never },
    });
    return result;
  }

  /** Counts for the portal (no tokens, no personal data). */
  async summary(ctx: MarketingContext, importId: string): Promise<ConfirmationSummaryView> {
    await this.limiter.enforce(RATE_RULES.DOI_MARKETING_READ, { tenantId: ctx.tenantId, subject: ctx.userId });
    const imp = await this.prisma.contactImport.findFirst({ where: { id: importId, tenantId: ctx.tenantId } });
    if (!imp) throw new DoubleOptInError('IMPORT_NOT_FOUND');
    const covered = await this.coveredContactIds(ctx.tenantId, imp.id);
    const requests = await this.prisma.contactConfirmationRequest.findMany({ where: { tenantId: ctx.tenantId, importId: imp.id }, select: { contactId: true, status: true, expiresAt: true } });
    const now = Date.now();
    const latest = new Map<string, { status: string; expiresAt: Date }>();
    for (const r of requests) latest.set(r.contactId, r.status === 'CONFIRMED' || !latest.has(r.contactId) ? r : (latest.get(r.contactId) as never));
    let pending = 0;
    let confirmed = 0;
    let expired = 0;
    let invalidated = 0;
    for (const r of latest.values()) {
      if (r.status === 'CONFIRMED') confirmed += 1;
      else if (r.status === 'PENDING') (r.expiresAt.getTime() > now ? (pending += 1) : (expired += 1));
      else if (r.status === 'EXPIRED') expired += 1;
      else invalidated += 1;
    }
    return {
      importId: imp.id,
      evidenceReviewStatus: imp.evidenceReviewStatus,
      canRequest: imp.evidenceReviewStatus === 'APPROVED' && (imp.status === 'COMPLETED' || imp.status === 'PARTIAL'),
      sendingAvailable: this.config.isOpen(),
      covered: covered.length,
      pending,
      confirmed,
      expired,
      invalidated,
      notRequested: Math.max(0, covered.length - latest.size),
    };
  }

  // ---------------------------------------------------------------------------------------------- internals
  private unavailable(): HttpException {
    return new HttpException({ code: 'RATE_LIMITER_UNAVAILABLE', message: 'No se puede completar la operación ahora. Reintentá más tarde.' }, HttpStatus.SERVICE_UNAVAILABLE);
  }

  /** Contacts the import's evidence covers: those that import actually created or matched (never the restricted ones). */
  private async coveredContactIds(tenantId: string, importId: string): Promise<string[]> {
    const rows = await this.prisma.contactInteraction.findMany({
      where: { tenantId, sourceEntityType: 'ContactImport', sourceEntityId: importId, outcome: { in: ['CONTACT_CREATED', 'CONTACT_MATCHED'] } },
      select: { contactId: true },
    });
    return [...new Set(rows.map((r) => r.contactId))];
  }

  private async hasOpenRequest(tenantId: string, identityId: string): Promise<boolean> {
    const open = await this.prisma.contactConfirmationRequest.findFirst({ where: { tenantId, identityId, status: 'PENDING', expiresAt: { gt: new Date() } }, select: { id: true } });
    return Boolean(open);
  }

  private async candidates(tenantId: string, importId: string, limit: number) {
    const covered = await this.coveredContactIds(tenantId, importId);
    const asked = await this.prisma.contactConfirmationRequest.findMany({ where: { tenantId, importId }, select: { contactId: true, status: true, expiresAt: true } });
    const now = Date.now();
    const blocked = new Set(asked.filter((r) => r.status === 'CONFIRMED' || (r.status === 'PENDING' && r.expiresAt.getTime() > now)).map((r) => r.contactId));
    const open = covered.filter((id) => !blocked.has(id));
    const take = open.slice(0, limit);
    const identities = take.length
      ? await this.prisma.contactIdentity.findMany({ where: { tenantId, contactId: { in: take }, type: 'EMAIL', retiredAt: null }, select: { id: true, contactId: true, valueNormalized: true, isPrimary: true } })
      : [];
    return {
      candidates: take.map((contactId) => {
        const id = identities.find((i) => i.contactId === contactId && i.isPrimary) ?? identities.find((i) => i.contactId === contactId);
        return { contactId, identityId: id?.id ?? null, email: id?.valueNormalized ?? null };
      }),
      remainingAfter: Math.max(0, open.length - take.length),
    };
  }

  private async guardedIssue(ctx: MarketingContext, c: { contactId: string; identityId: string; email: string }, importId: string, cfg: ReturnType<DoubleOptInConfigService['get']>): Promise<'QUEUED' | ConfirmationSkipReason> {
    const idDecision = await this.limiter.consume(doiIdentityRule(cfg.perIdentityPerDay), { tenantId: ctx.tenantId, subject: identityKey(ctx.tenantId, c.email) });
    if (!idDecision.ok) {
      if (idDecision.reason === 'UNAVAILABLE') throw this.unavailable();
      return 'DAILY_LIMIT';
    }
    const budget = await this.limiter.consume(doiBudgetRule(cfg.dailyBudget), { tenantId: ctx.tenantId, subject: 'tenant' });
    if (!budget.ok) {
      await this.limiter.release(idDecision.reservation);
      if (budget.reason === 'UNAVAILABLE') throw this.unavailable();
      return 'BUDGET';
    }
    try {
      const out = await this.issue({ tenantId: ctx.tenantId, contactId: c.contactId, identityId: c.identityId, email: c.email, origin: 'APPROVED_IMPORT', importId, actor: { userId: ctx.userId, role: ctx.role } });
      if (out !== 'QUEUED') {
        await this.limiter.release(budget.reservation);
        await this.limiter.release(idDecision.reservation);
      }
      return out;
    } catch (error) {
      await this.limiter.release(budget.reservation);
      await this.limiter.release(idDecision.reservation);
      if (error instanceof HttpException) throw error;
      return 'ERROR';
    }
  }

  /**
   * Writes the pending ledger request and the request row in ONE transaction (the e-mail is queued inside it: if the queue refuses, nothing
   * is written). The token only exists in the e-mail and as a hash in the row.
   */
  private async issue(a: IssueArgs): Promise<'QUEUED' | ConfirmationSkipReason> {
    const cfg = this.config.get();
    const text = await findCurrentEmailText(this.prisma, a.tenantId);
    if (!text) return 'ERROR';
    const since = new Date(Date.now() - DAY_MS);
    const today = await this.prisma.contactConfirmationRequest.count({ where: { tenantId: a.tenantId, identityId: a.identityId, createdAt: { gte: since } } });
    if (today >= cfg.perIdentityPerDay) return 'DAILY_LIMIT';

    const { token, tokenHash } = newConfirmationToken();
    const requestId = hex(12);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + cfg.ttlHours * 3_600_000);
    const link = buildConfirmationLink(cfg.webAppUrl as string, token);
    let queued = false;
    try {
      await this.consent.requestConsent(
        {
          tenantId: a.tenantId,
          contactId: a.contactId,
          identityId: a.identityId,
          channel: 'EMAIL',
          sourceChannel: DOI_SOURCE_CHANNELS.REQUEST,
          sourceEntityType: 'ContactConfirmationRequest',
          sourceEntityId: requestId,
          requestKey: `doi-req-${requestId}`,
          textVersionId: text.id,
        },
        {
          afterWrite: async (tx) => {
            // One open request per identity: the previous pending one (and its link) dies with this one.
            await tx.contactConfirmationRequest.updateMany({
              where: { tenantId: a.tenantId, identityId: a.identityId, status: 'PENDING' },
              data: { status: 'INVALIDATED', activeKey: null, resolvedAt: now, resolutionCode: 'SUPERSEDED' },
            });
            if (!queued) {
              await this.mail.enqueue(buildConfirmationEmailOptions(a.email, link, cfg.ttlHours));
              queued = true;
            }
            await tx.contactConfirmationRequest.create({
              data: {
                id: requestId,
                tenantId: a.tenantId,
                contactId: a.contactId,
                identityId: a.identityId,
                purpose: COMMERCIAL_PROMOTIONS_PURPOSE,
                textVersionId: text.id,
                origin: a.origin,
                importId: a.importId,
                requestedByUserId: a.actor?.userId ?? null,
                requestedByRole: a.actor?.role ?? null,
                tokenHash,
                activeKey: requestActiveKey(a.contactId, a.identityId),
                // The SAME instant that the expiry was computed from: the database CHECK caps expiresAt at createdAt + 48 h, so a default
                // createdAt (database clock) could reject a request when the application clock runs a little ahead.
                createdAt: now,
                expiresAt,
                emailQueuedAt: now,
              },
            });
          },
        },
      );
    } catch (error) {
      if (error instanceof ConsentDomainError) {
        if (error.code === 'SUPPRESSED') return 'SUPPRESSED';
        if (error.code === 'CONTACT_UNAVAILABLE') return 'UNAVAILABLE';
        return 'ERROR';
      }
      if (error instanceof HttpException) throw error;
      // The queue or the database refused: nothing was written (one transaction). Generic log: no address, no token.
      this.logger.error('confirmation request not issued');
      return 'ERROR';
    }
    return 'QUEUED';
  }
}

function buildConfirmationEmailOptions(to: string, link: string, ttlHours: number) {
  const m = buildConfirmationEmail({ link, ttlHours });
  return { to, subject: m.subject, html: m.html, text: m.text };
}
