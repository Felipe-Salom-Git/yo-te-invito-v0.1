import { Body, Controller, Get, HttpCode, HttpStatus, Post, Put, UseGuards } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { meConsentEmailBodySchema, type MeConsentEmailBody } from '@yo-te-invito/shared';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { SlidingWindowRateLimiter } from '../../auth/auth-verify-email.util';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { NotStaffAccountGuard } from '../../common/guards/not-staff-account.guard';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { consentErrorToHttp } from '../consent/consent-http.util';
import { ConsumerConsentService } from './consumer-consent.service';
import { ConsumerContactSyncService } from './consumer-contact-sync.service';
import { ConsumerContextService } from './consumer-context.service';
import { ProfileCompletionService } from './profile-completion.service';

type Authn = { id: string; tenantId: string };

/**
 * M3-S4 — "Completá tu perfil" and the holder's own commercial consent. Authenticated consumers only: the guard stack rejects
 * MARKETING and `ConsumerContextService` reloads the account from the database (tenant, status, role; SCANNER and technical
 * accounts excluded). Every operation acts ONLY on the caller's own data: there is no id in any route or body and no endpoint
 * reads contacts, other people's state or the ledger. Rate limited per user.
 */
@Controller('me')
@UseGuards(JwtOrDevAuthGuard, NotStaffAccountGuard)
export class MeConsumerProfileController {
  private readonly limiter = new SlidingWindowRateLimiter(60, 60_000);

  constructor(
    private readonly context: ConsumerContextService,
    private readonly completion: ProfileCompletionService,
    private readonly contactSync: ConsumerContactSyncService,
    private readonly consent: ConsumerConsentService,
  ) {}

  private throttle(user: Authn) {
    if (!this.limiter.consume(`me-profile:${user.id}`).ok) {
      throw new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Demasiadas solicitudes. Intentá de nuevo en un minuto.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  @Get('profile-completion')
  async profileCompletion(@CurrentUser() user: Authn) {
    this.throttle(user);
    const account = await this.context.resolve(user);
    // First authenticated request of a verified account: lazy, user-driven link (never a backfill).
    await this.contactSync.ensureLinked(account);
    return this.completion.getStatus(account);
  }

  @Post('profile-completion/snooze')
  @HttpCode(HttpStatus.OK)
  async snooze(@CurrentUser() user: Authn) {
    this.throttle(user);
    return this.completion.snooze(await this.context.resolve(user));
  }

  @Get('consent')
  async consentState(@CurrentUser() user: Authn) {
    this.throttle(user);
    try {
      return await this.consent.getState(await this.context.resolve(user));
    } catch (error) {
      throw consentErrorToHttp(error);
    }
  }

  @Post('consent/email/confirm-intent')
  @HttpCode(HttpStatus.OK)
  async confirmIntent(@CurrentUser() user: Authn) {
    this.throttle(user);
    try {
      return await this.consent.confirmIntent(await this.context.resolve(user));
    } catch (error) {
      throw consentErrorToHttp(error);
    }
  }

  @Put('consent/email')
  async setEmailConsent(@CurrentUser() user: Authn, @Body(new ZodValidationPipe(meConsentEmailBodySchema)) body: MeConsentEmailBody) {
    this.throttle(user);
    try {
      const account = await this.context.resolve(user);
      return body.action === 'GRANT' ? await this.consent.grant(account, body.textVersionId) : await this.consent.revoke(account);
    } catch (error) {
      throw consentErrorToHttp(error);
    }
  }
}
