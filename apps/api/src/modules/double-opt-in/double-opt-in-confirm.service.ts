import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import {
  COMMERCIAL_PROMOTIONS_PURPOSE,
  DOI_SOURCE_CHANNELS,
  MIN_COMMERCIAL_AGE,
  calculateAge,
  calendarDateToDbDate,
  validateBirthDate,
  type ConfirmationConfirmBody,
  type ConfirmationConfirmResponse,
  type ConfirmationPreviewBody,
  type ConfirmationPreviewResponse,
} from '@yo-te-invito/shared';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ConsentDomainError } from '../consent/consent.util';
import { ConsentService } from '../consent/consent.service';
import { findCurrentEmailText } from '../consumer-profile/consent-intent.util';
import { hashConfirmationToken } from './double-opt-in.util';

/** Thrown inside the ledger transaction when the request stops being valid between the checks and the write. */
class RequestNoLongerValid extends Error {}

const NOT_COMPLETED: ConfirmationConfirmResponse = { status: 'NOT_COMPLETED' };

/**
 * M5.2-S3 (D-MKT-60) — The holder's side of the double opt-in: preview of the text and CONFIRMATION. Public (no session). A `GET` never
 * confirms: the page shows the text and only a `POST` with the holder's own acceptance and birth date writes anything.
 * The answers are uniform: an invalid, expired, used, suppressed or under-age case is the same «not completed».
 * `ConsentService.confirmDoubleOptIn` is the only writer of the grant; the request is consumed and the holder's birth date stored in
 * the SAME transaction (`SUBJECT_DECLARED`; never over an account's data; a declaration, not a documentary verification).
 */
@Injectable()
export class DoubleOptInConfirmService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
    private readonly limiter: RateLimiterService,
  ) {}

  async preview(defaultTenantId: string, body: ConfirmationPreviewBody, ipKey: string): Promise<ConfirmationPreviewResponse> {
    await this.limiter.enforce(RATE_RULES.DOI_PUBLIC_PREVIEW_IP, { tenantId: defaultTenantId, subject: ipKey });
    const row = await this.findRequest(body.token);
    if (!row || !this.isOpen(row)) return { valid: false };
    if (!(await this.usable(row))) return { valid: false };
    const text = await findCurrentEmailText(this.prisma, row.tenantId);
    return text ? { valid: true, text: { textVersionId: text.id, version: text.version, text: text.text } } : { valid: false };
  }

  async confirm(defaultTenantId: string, body: ConfirmationConfirmBody, ipKey: string, now: Date = new Date()): Promise<ConfirmationConfirmResponse> {
    await this.limiter.enforce(RATE_RULES.DOI_PUBLIC_CONFIRM_IP, { tenantId: defaultTenantId, subject: ipKey });
    const row = await this.findRequest(body.token);
    if (!row) return NOT_COMPLETED;
    // A second click on an already confirmed link is not an error (the person holds the secret): idempotent.
    if (row.status === 'CONFIRMED') return { status: 'CONFIRMED' };
    // Attempts on this token are limited for its whole life (the birth date must not be guessable).
    const attempt = await this.limiter.consume(RATE_RULES.DOI_TOKEN_ATTEMPTS, { tenantId: row.tenantId, subject: row.id });
    if (!attempt.ok) {
      if (attempt.reason === 'UNAVAILABLE') throw new HttpException({ code: 'RATE_LIMITER_UNAVAILABLE', message: 'No se puede completar la operación ahora. Reintentá más tarde.' }, HttpStatus.SERVICE_UNAVAILABLE);
      return NOT_COMPLETED;
    }
    if (!this.isOpen(row, now)) {
      if (row.status === 'PENDING') await this.expire(row.id, row.tenantId, now);
      return NOT_COMPLETED;
    }
    const birth = validateBirthDate(body.birthDate, now);
    if (!birth.ok) return NOT_COMPLETED;
    const age = calculateAge(birth.value, now);
    if (age === null || age < MIN_COMMERCIAL_AGE) return NOT_COMPLETED;

    const text = await findCurrentEmailText(this.prisma, row.tenantId);
    if (!text) return NOT_COMPLETED;
    if (text.id !== body.textVersionId) return { status: 'TEXT_CHANGED', text: { textVersionId: text.id, version: text.version, text: text.text } };

    try {
      await this.consent.confirmDoubleOptIn(
        {
          tenantId: row.tenantId,
          contactId: row.contactId,
          identityId: row.identityId,
          channel: 'EMAIL',
          purpose: COMMERCIAL_PROMOTIONS_PURPOSE,
          sourceChannel: DOI_SOURCE_CHANNELS.CONFIRM,
          sourceEntityType: 'ContactConfirmationRequest',
          sourceEntityId: row.id,
          requestKey: `doi-confirm-${row.id}`,
          textVersionId: text.id,
        },
        {
          verifyRequest: async (tx, ctx) => {
            const fresh = await tx.contactConfirmationRequest.findFirst({ where: { id: row.id, tenantId: row.tenantId } });
            const ok =
              fresh !== null &&
              fresh.status === 'PENDING' &&
              fresh.expiresAt.getTime() > now.getTime() &&
              fresh.tokenHash === row.tokenHash &&
              fresh.contactId === ctx.contact.id &&
              fresh.identityId === ctx.identity.id &&
              !ctx.identity.retiredAt &&
              // A registered account manages its consent from its own session; the public flow never overwrites an account's data.
              ctx.contact.linkedUserId === null &&
              ctx.contact.birthDateTrust !== 'ACCOUNT';
            if (!ok) throw new RequestNoLongerValid();
          },
          afterWrite: async (tx, outcome) => {
            if (outcome.status !== 'OK') throw new RequestNoLongerValid();
            const consumed = await tx.contactConfirmationRequest.updateMany({
              where: { id: row.id, tenantId: row.tenantId, status: 'PENDING' },
              data: { status: 'CONFIRMED', activeKey: null, resolvedAt: now, resolutionCode: 'CONFIRMED', consentEventId: outcome.eventId },
            });
            if (consumed.count !== 1) {
              if (outcome.replayed) return; // a replay of a transaction that already committed everything below
              throw new RequestNoLongerValid();
            }
            await tx.contact.update({ where: { id: row.contactId }, data: { birthDate: calendarDateToDbDate(birth.value), birthDateTrust: 'SUBJECT_DECLARED' } });
            await tx.contactInteraction.create({
              data: {
                tenantId: row.tenantId,
                contactId: row.contactId,
                kind: 'DOUBLE_OPT_IN_CONFIRMED',
                sourceChannel: 'DOI_CONFIRM',
                sourceEntityType: 'ContactConfirmationRequest',
                sourceEntityId: row.id,
                outcome: 'CONFIRMED',
                appliedFields: ['birthDate'],
                ignoredFields: [],
                requestKey: `doi-confirm-${row.id}`,
                payloadHash: null,
                actorUserId: null,
              },
            });
            await tx.auditLog.create({
              data: {
                tenantId: row.tenantId,
                actorId: 'SYSTEM',
                actorRole: 'SYSTEM',
                action: 'CONSENT_DOUBLE_OPT_IN_CONFIRMED',
                entityType: 'ContactConfirmationRequest',
                entityId: row.id,
                metadata: { origin: row.origin, contactId: row.contactId },
              },
            });
          },
        },
      );
      return { status: 'CONFIRMED' };
    } catch (error) {
      if (error instanceof ConsentDomainError && error.code === 'TEXT_VERSION_SUPERSEDED') {
        const current = await findCurrentEmailText(this.prisma, row.tenantId);
        return current ? { status: 'TEXT_CHANGED', text: { textVersionId: current.id, version: current.version, text: current.text } } : NOT_COMPLETED;
      }
      if (error instanceof ConsentDomainError || error instanceof RequestNoLongerValid) return NOT_COMPLETED;
      throw error;
    }
  }

  private findRequest(token: string) {
    return this.prisma.contactConfirmationRequest.findFirst({ where: { tokenHash: hashConfirmationToken(token) } });
  }

  private isOpen(row: { status: string; expiresAt: Date }, now: Date = new Date()): boolean {
    return row.status === 'PENDING' && row.expiresAt.getTime() > now.getTime();
  }

  /** The address is still the contact's active one, the contact is available and there is no suppression. */
  private async usable(row: { tenantId: string; contactId: string; identityId: string }): Promise<boolean> {
    const [contact, identity] = await Promise.all([
      this.prisma.contact.findFirst({ where: { id: row.contactId, tenantId: row.tenantId }, select: { deletedAt: true, anonymizedAt: true, linkedUserId: true, birthDateTrust: true } }),
      this.prisma.contactIdentity.findFirst({ where: { id: row.identityId, tenantId: row.tenantId, contactId: row.contactId }, select: { retiredAt: true } }),
    ]);
    if (!contact || !identity || contact.deletedAt || contact.anonymizedAt || identity.retiredAt || contact.linkedUserId || contact.birthDateTrust === 'ACCOUNT') return false;
    const state = await this.consent.getEffectiveState(row.tenantId, row.contactId, 'EMAIL', row.identityId);
    return !state.suppressed && state.pendingRequest;
  }

  private async expire(id: string, tenantId: string, now: Date): Promise<void> {
    await this.prisma.contactConfirmationRequest.updateMany({
      where: { id, tenantId, status: 'PENDING', expiresAt: { lte: now } },
      data: { status: 'EXPIRED', activeKey: null, resolvedAt: now, resolutionCode: 'EXPIRED' },
    });
  }
}
