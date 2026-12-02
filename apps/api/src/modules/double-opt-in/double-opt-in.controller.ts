import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post, Query, Req, UseGuards } from '@nestjs/common';
import {
  confirmationConfirmBodySchema,
  confirmationPreviewBodySchema,
  confirmationSummaryQuerySchema,
  publicSubscriptionBodySchema,
  requestConfirmationsBodySchema,
  type ConfirmationConfirmBody,
  type ConfirmationPreviewBody,
  type ConfirmationSummaryQuery,
  type PublicSubscriptionBody,
  type PublicSubscriptionResponse,
  type RequestConfirmationsBody,
} from '@yo-te-invito/shared';
import { JwtOrDevAuthGuard } from '../../auth/jwt-or-dev-auth.guard';
import { AUTH_DEFAULT_TENANT_ID } from '../../auth/auth-consumer-register.util';
import { extractTrustedClientIp } from '../../auth/auth-refresh-binding.util';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { hashAbuseKey } from '../../common/rate-limit/rate-limiter.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { CurrentMarketingContext } from '../marketing/marketing-context.decorator';
import { MarketingGuard } from '../marketing/marketing.guard';
import { ConfirmationRequestService } from './confirmation-request.service';
import { DoubleOptInConfirmService } from './double-opt-in-confirm.service';
import { DoubleOptInError, doubleOptInErrorToHttp } from './double-opt-in-errors';

type HttpReq = Parameters<typeof extractTrustedClientIp>[0];

/** The IP is used ONLY as a one-way technical key of the limiter (Redis, with the window TTL); it is never stored as evidence. */
const ipKeyOf = (req: HttpReq): string => hashAbuseKey((extractTrustedClientIp(req) ?? 'unknown').trim() || 'unknown');

const NO_STORE = 'no-store';
const NO_REFERRER = 'no-referrer';

/**
 * M5.2-S3 (D-MKT-60) — PUBLIC double opt-in endpoints (no session). Tenant from the server, never from the client. Every answer is
 * uniform and `no-store` / `no-referrer`; the token is only ever in a request BODY (the e-mail link carries it in the URL fragment,
 * which browsers never send), so it cannot reach an access log.
 */
@Controller('public/subscriptions')
export class PublicSubscriptionsController {
  constructor(
    private readonly requests: ConfirmationRequestService,
    private readonly confirm: DoubleOptInConfirmService,
  ) {}

  /** «I want to receive your e-mails». Same answer whatever happens; nothing is enabled until the holder confirms by e-mail. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  @Header('Referrer-Policy', NO_REFERRER)
  async subscribe(@Req() req: HttpReq, @Body(new ZodValidationPipe(publicSubscriptionBodySchema)) body: PublicSubscriptionBody): Promise<PublicSubscriptionResponse> {
    await this.requests.requestFromPublicSignup(AUTH_DEFAULT_TENANT_ID, body, ipKeyOf(req));
    return { status: 'RECEIVED' };
  }

  @Post('confirmation/preview')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  @Header('Referrer-Policy', NO_REFERRER)
  preview(@Req() req: HttpReq, @Body(new ZodValidationPipe(confirmationPreviewBodySchema)) body: ConfirmationPreviewBody) {
    return this.confirm.preview(AUTH_DEFAULT_TENANT_ID, body, ipKeyOf(req));
  }

  @Post('confirmation/confirm')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', NO_STORE)
  @Header('Referrer-Policy', NO_REFERRER)
  confirmSubscription(@Req() req: HttpReq, @Body(new ZodValidationPipe(confirmationConfirmBodySchema)) body: ConfirmationConfirmBody) {
    return this.confirm.confirm(AUTH_DEFAULT_TENANT_ID, body, ipKeyOf(req));
  }
}

async function run<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    throw doubleOptInErrorToHttp(error);
  }
}

/** Marketing side: ask the confirmation of the contacts of an import whose evidence an ADMIN approved; counts only. */
@Controller('marketing/confirmation-requests')
@UseGuards(JwtOrDevAuthGuard, MarketingGuard)
export class ConfirmationRequestsController {
  constructor(private readonly requests: ConfirmationRequestService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'private, no-store')
  request(@CurrentMarketingContext() ctx: MarketingContext, @Body(new ZodValidationPipe(requestConfirmationsBodySchema)) body: RequestConfirmationsBody) {
    return run(() => this.requests.requestFromImport(ctx, body));
  }

  @Get('summary')
  @Header('Cache-Control', 'private, no-store')
  summary(@CurrentMarketingContext() ctx: MarketingContext, @Query(new ZodValidationPipe(confirmationSummaryQuerySchema)) query: ConfirmationSummaryQuery) {
    return run(() => this.requests.summary(ctx, query.importId));
  }
}

export { DoubleOptInError };
