import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import {
  GOOGLE_ONBOARDING_TICKET_TTL_MINUTES,
  googleOnboardingCompleteRequestSchema,
  type GoogleOnboardingCompleteResponse,
} from '@yo-te-invito/shared';
import { PrismaService } from '../prisma/prisma.service';
import { LegalSignupService } from '../modules/legal/legal-signup.service';
import { recordRegistrationIntent } from '../modules/consumer-profile/consent-intent.util';
import { AUTH_DEFAULT_TENANT_ID, buildConsumerPreferences, validateNewConsumerProfile } from './auth-consumer-register.util';
import { SlidingWindowRateLimiter } from './auth-verify-email.util';

/**
 * M3-S2 (D-MKT-27) — Onboarding of NEW Google consumers. No `User` and no session exist until the sign-up is completed:
 * `issueTicket` runs after the Google `id_token` was verified; `complete` creates the account and consumes the ticket in one
 * transaction. It issues NO session: the web runs the normal Google sign-in again (single session-issuing path).
 * El ticket es de un solo uso (256 bits, solo hash, 15 min) y está ligado al tenant y al email verificado por Google.
 */
export const ONBOARDING_ERROR_CODES = {
  TICKET_INVALID: 'ONBOARDING_TICKET_INVALID',
  UNAVAILABLE: 'ONBOARDING_UNAVAILABLE',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
} as const;

const TICKET_TTL_MS = GOOGLE_ONBOARDING_TICKET_TTL_MINUTES * 60_000;
const STALE_TICKET_MS = 24 * 60 * 60_000;

export const hashOnboardingTicket = (ticket: string) => crypto.createHash('sha256').update(ticket, 'utf8').digest('hex');
export const ticketActiveKey = (tenantId: string, email: string) => `${tenantId}:${email}`;

@Injectable()
export class GoogleOnboardingService {
  private readonly ipLimiter = new SlidingWindowRateLimiter(20, 15 * 60_000);
  private readonly ticketLimiter = new SlidingWindowRateLimiter(10, 15 * 60_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly legalSignup: LegalSignupService,
  ) {}

  /** Issues a fresh ticket for a verified Google email; any older open ticket of the same identity is invalidated. */
  async issueTicket(tenantId: string, email: string, now: Date = new Date()): Promise<string> {
    const token = crypto.randomBytes(32).toString('hex');
    const normalizedEmail = email.trim().toLowerCase();
    await this.prisma.$transaction(async (tx) => {
      await tx.googleOnboardingTicket.updateMany({
        where: { tenantId, email: normalizedEmail, consumedAt: null },
        data: { consumedAt: now, activeKey: null },
      });
      await tx.googleOnboardingTicket.create({
        data: {
          tenantId,
          email: normalizedEmail,
          tokenHash: hashOnboardingTicket(token),
          activeKey: ticketActiveKey(tenantId, normalizedEmail),
          createdAt: now,
          expiresAt: new Date(now.getTime() + TICKET_TTL_MS),
        },
      });
    });
    // Housekeeping of this transient table (vencidos hace más de 24 h); never touches live tickets.
    await this.prisma.googleOnboardingTicket.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - STALE_TICKET_MS) } } });
    return token;
  }

  async complete(
    rawBody: unknown,
    meta: { ipAddress?: string | null; userAgent?: string | null } = {},
    now: Date = new Date(),
  ): Promise<GoogleOnboardingCompleteResponse> {
    const ipKey = (meta.ipAddress ?? 'unknown').trim() || 'unknown';
    if (!this.ipLimiter.consume(`onb-ip:${ipKey}`).ok) this.tooMany();
    const parsed = googleOnboardingCompleteRequestSchema.safeParse(rawBody);
    if (!parsed.success) throw this.invalidTicket();
    const body = parsed.data;
    const tokenHash = hashOnboardingTicket(body.ticket);
    if (!this.ticketLimiter.consume(`onb-ticket:${tokenHash}`).ok) this.tooMany();

    const tenantId = AUTH_DEFAULT_TENANT_ID;
    const profile = validateNewConsumerProfile(body, undefined);
    const requirements = await this.legalSignup.getSignupRequirements(tenantId, 'USER');
    if (!requirements.canProceed) throw new BadRequestException({ code: 'LEGAL_SIGNUP_CONFIG_UNAVAILABLE', message: 'No se puede completar el alta ahora.' });
    this.legalSignup.assertSignupAcceptanceComplete(requirements, body.signupLegalAcceptance.documentVersionIds);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "GoogleOnboardingTicket" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
        const ticket = await tx.googleOnboardingTicket.findFirst({ where: { tokenHash } });
        // One generic answer for unknown, consumed, expired or foreign-tenant tickets.
        if (!ticket || ticket.consumedAt !== null || ticket.expiresAt.getTime() <= now.getTime() || ticket.tenantId !== tenantId) {
          throw this.invalidTicket();
        }
        const existing = await tx.user.findFirst({ where: { tenantId, email: ticket.email, deletedAt: null } });
        if (existing) throw this.unavailable();
        const created = await tx.user.create({
          data: {
            tenantId,
            email: ticket.email,
            passwordHash: null,
            firstName: profile.firstName as string,
            lastName: profile.lastName as string,
            phone: profile.phone as string,
            role: 'USER',
            status: 'ACTIVE',
            emailVerified: now,
            preferences: buildConsumerPreferences(profile) as Prisma.InputJsonValue,
          },
        });
        await this.legalSignup.persistSignupAcceptances(tx, tenantId, created.id, 'USER', body.signupLegalAcceptance.documentVersionIds, meta);
        if (body.commercialConsent?.email) {
          await recordRegistrationIntent(tx, {
            tenantId,
            userId: created.id,
            textVersionId: body.commercialConsent.email.textVersionId,
            sourceChannel: 'REGISTER_GOOGLE',
            now,
          });
        }
        await tx.googleOnboardingTicket.update({ where: { id: ticket.id }, data: { consumedAt: now, activeKey: null } });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw this.unavailable();
      throw error;
    }
    return { completed: true };
  }

  private invalidTicket() {
    return new BadRequestException({ code: ONBOARDING_ERROR_CODES.TICKET_INVALID, message: 'El enlace de registro venció. Volvé a iniciar sesión con Google.' });
  }

  private unavailable() {
    return new ConflictException({ code: ONBOARDING_ERROR_CODES.UNAVAILABLE, message: 'No pudimos completar el registro. Intentá iniciar sesión con Google.' });
  }

  private tooMany(): never {
    throw new HttpException(
      { code: ONBOARDING_ERROR_CODES.TOO_MANY_REQUESTS, message: 'Demasiados intentos. Intentá de nuevo en unos minutos.' },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
