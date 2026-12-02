import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, Req } from '@nestjs/common';
import {
  authLoginRequestSchema,
  authRegisterRequestSchema,
  authApplyRoleRequestSchema,
  authGoogleRequestSchema,
  authResendVerificationEmailRequestSchema,
  authRefreshRequestSchema,
  authLogoutRequestSchema,
  type AuthLoginRequest,
  type AuthRegisterRequest,
  type AuthApplyRoleRequest,
  type AuthGoogleRequest,
  type AuthResendVerificationEmailRequest,
  type AuthRefreshRequest,
  type AuthLogoutRequest,
} from '@yo-te-invito/shared';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AuthService } from './auth.service';
import { GoogleOnboardingService } from './auth-google-onboarding.service';
import { extractTrustedClientIp } from './auth-refresh-binding.util';
import { AuthSessionService } from './auth-session.service';

type AuthHttpRequest = {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
};

function extractRequestMeta(req: AuthHttpRequest) {
  const uaHeader = req.headers['user-agent'];
  return {
    ipAddress: extractTrustedClientIp(req),
    userAgent: typeof uaHeader === 'string' ? uaHeader : null,
  };
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly authSessionService: AuthSessionService,
    private readonly googleOnboarding: GoogleOnboardingService,
  ) {}

  @Post('login')
  async login(
    @Body(new ZodValidationPipe(authLoginRequestSchema)) body: AuthLoginRequest,
    @Req() req: AuthHttpRequest,
  ) {
    return this.authService.login(body, extractRequestMeta(req));
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body(new ZodValidationPipe(authRefreshRequestSchema)) body: AuthRefreshRequest,
    @Req() req: AuthHttpRequest,
  ) {
    return this.authSessionService.refreshSession(body.refreshToken, extractRequestMeta(req));
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body(new ZodValidationPipe(authLogoutRequestSchema.default({}))) body: AuthLogoutRequest,
    @Req() req: AuthHttpRequest,
  ) {
    const authHeader = req.headers['authorization'];
    const bearerToken =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : undefined;
    return this.authSessionService.logout({
      refreshToken: body?.refreshToken,
      bearerToken,
      allSessions: body?.allSessions,
      meta: extractRequestMeta(req),
    });
  }

  @Post('register')
  async register(
    @Body(new ZodValidationPipe(authRegisterRequestSchema)) body: AuthRegisterRequest,
    @Req() req: AuthHttpRequest,
  ) {
    return this.authService.register(body, extractRequestMeta(req));
  }

  @Post('resend-verification-email')
  async resendVerificationEmail(
    @Body(new ZodValidationPipe(authResendVerificationEmailRequestSchema))
    body: AuthResendVerificationEmailRequest,
    @Req() req: AuthHttpRequest,
  ) {
    return this.authService.resendVerificationEmail(body, extractRequestMeta(req));
  }

  @Post('apply-role')
  async applyRole(
    @Body(new ZodValidationPipe(authApplyRoleRequestSchema)) body: AuthApplyRoleRequest,
  ) {
    return this.authService.applyRole(body);
  }

  @Get('verify-email')
  async verifyEmail(@Query('token') token: string) {
    return this.authService.verifyEmail(token ?? '');
  }

  @Post('google')
  async google(
    @Body(new ZodValidationPipe(authGoogleRequestSchema)) body: AuthGoogleRequest,
    @Req() req: AuthHttpRequest,
  ) {
    return this.authService.findOrCreateFromGoogle(body, extractRequestMeta(req));
  }

  /** D-MKT-27: completes the sign-up of a NEW Google consumer; it issues no session (the web signs in again). */
  @Post('google/onboarding/complete')
  @HttpCode(HttpStatus.OK)
  async completeGoogleOnboarding(@Body() body: unknown, @Req() req: AuthHttpRequest) {
    return this.googleOnboarding.complete(body, extractRequestMeta(req));
  }
}
