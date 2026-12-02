import { Injectable, UnauthorizedException, ConflictException, BadRequestException, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { EmailQueueService } from '../email/email-queue.service';
import {
  buildWelcomeTemplateVariables,
  welcomeTemplateIdForProfile,
} from './auth-register-email.util';
import * as crypto from 'crypto';
import type {
  AuthLoginRequest,
  AuthLoginResponse,
  AuthRegisterRequest,
  AuthRegisterResponse,
  AuthApplyRoleRequest,
  AuthGoogleRequest,
  RegistrationProfileType,
  Role as SharedRole,
  AuthResendVerificationEmailRequest,
  AuthResendVerificationEmailResponse,
} from '@yo-te-invito/shared';
import {
  AUTH_REGISTER_ERROR_CODES,
  AUTH_LOGIN_ERROR_CODES,
  AUTH_LOGIN_USER_MESSAGES,
  AUTH_VERIFY_EMAIL_ERROR_CODES,
  AUTH_VERIFY_EMAIL_USER_MESSAGES,
  AUTH_RESEND_VERIFICATION_USER_MESSAGES,
  LEGAL_SIGNUP_ERROR_CODES,
  LEGAL_SIGNUP_USER_MESSAGES,
  MASTER_USER_EMAIL,
  Role,
  normalizeScannerUsername,
  mapSignupProfileTypeToRole,
  resolveSignupProfileType,
} from '@yo-te-invito/shared';
import { LegalSignupService } from '../modules/legal/legal-signup.service';
import { ProfileRegistrationService } from './profile-registration.service';
import { verifyGoogleOAuthIdToken } from './auth-google-id-token.util';
import { AuthSessionService, type SessionRequestMeta } from './auth-session.service';
import { isMarketingStaffAccessDenied } from './auth-staff-access.util';
import { getAppUrl } from '../email/templates/email-template.util';
import {
  EMAIL_VERIFICATION_TTL_LABEL,
  RESEND_EMAIL_MAX,
  RESEND_EMAIL_WINDOW_MS,
  RESEND_IP_MAX,
  RESEND_IP_WINDOW_MS,
  SlidingWindowRateLimiter,
  createEmailVerificationToken,
  emailVerificationExpiresAt,
  genericResendAcceptedMessage,
  shouldIssueVerificationEmail,
} from './auth-verify-email.util';

export type RegisterRequestMeta = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

const DEFAULT_TENANT_ID = 'tenant-demo';
const LOGIN_IP_MAX = 60;
const LOGIN_IP_WINDOW_MS = 60_000;
const LOGIN_IDENTIFIER_MAX = 15;
const LOGIN_IDENTIFIER_WINDOW_MS = 60_000;

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt.toString('hex')}:${hash}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [saltHex, hashHex] = storedHash.split(':');
  if (!saltHex || !hashHex) return false;
  const salt = Buffer.from(saltHex, 'hex');
  const hash = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly resendEmailLimiter = new SlidingWindowRateLimiter(
    RESEND_EMAIL_MAX,
    RESEND_EMAIL_WINDOW_MS,
  );
  private readonly resendIpLimiter = new SlidingWindowRateLimiter(
    RESEND_IP_MAX,
    RESEND_IP_WINDOW_MS,
  );
  private readonly loginIpLimiter = new SlidingWindowRateLimiter(
    LOGIN_IP_MAX,
    LOGIN_IP_WINDOW_MS,
  );
  private readonly loginIdentifierLimiter = new SlidingWindowRateLimiter(
    LOGIN_IDENTIFIER_MAX,
    LOGIN_IDENTIFIER_WINDOW_MS,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly emailQueue: EmailQueueService,
    private readonly profileRegistration: ProfileRegistrationService,
    private readonly legalSignup: LegalSignupService,
    private readonly authSessions: AuthSessionService,
  ) {}

  async login(
    body: AuthLoginRequest,
    meta: SessionRequestMeta = {},
  ): Promise<AuthLoginResponse> {
    const rawIdentifier = (body.identifier ?? body.email ?? '').trim();
    const isEmailLogin = rawIdentifier.includes('@');
    const normalizedEmail = isEmailLogin ? rawIdentifier.toLowerCase() : null;
    const normalizedUsername = isEmailLogin ? null : normalizeScannerUsername(rawIdentifier);

    const ipKey = (meta.ipAddress ?? 'unknown').trim() || 'unknown';
    const idKey = (normalizedEmail ?? normalizedUsername ?? 'empty').slice(0, 160);
    if (
      !this.loginIpLimiter.consume(`login-ip:${ipKey}`).ok ||
      !this.loginIdentifierLimiter.consume(`login-id:${idKey}`).ok
    ) {
      throw new HttpException(
        {
          code: 'TOO_MANY_REQUESTS',
          message: 'Demasiados intentos de inicio de sesión. Intentá de nuevo en un minuto.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const where = isEmailLogin
      ? body.tenantId
        ? { tenantId: body.tenantId, email: normalizedEmail!, deletedAt: null }
        : { email: normalizedEmail!, deletedAt: null }
      : { username: normalizedUsername!, deletedAt: null };

    const user = await this.prisma.user.findFirst({
      where,
      select: {
        id: true,
        tenantId: true,
        email: true,
        username: true,
        role: true,
        status: true,
        firstName: true,
        lastName: true,
        passwordHash: true,
        emailVerified: true,
        sessionsRevokedAt: true,
        tenant: { select: { isActive: true, deletedAt: true } },
        scannerAccountAsScanner: { select: { isActive: true } },
        marketingStaffAccount: { select: { accessRevokedAt: true } },
      },
    });

    if (!user?.passwordHash) {
      throw new UnauthorizedException({
        code: AUTH_LOGIN_ERROR_CODES.UNAUTHORIZED,
        message: AUTH_LOGIN_USER_MESSAGES.invalidCredentials,
      });
    }

    if (!verifyPassword(body.password, user.passwordHash)) {
      throw new UnauthorizedException({
        code: AUTH_LOGIN_ERROR_CODES.UNAUTHORIZED,
        message: AUTH_LOGIN_USER_MESSAGES.invalidCredentials,
      });
    }

    const scannerBlocked =
      user.role === Role.SCANNER &&
      user.scannerAccountAsScanner !== null &&
      !user.scannerAccountAsScanner.isActive;
    if (
      user.status !== 'ACTIVE' ||
      !user.tenant.isActive ||
      user.tenant.deletedAt !== null ||
      scannerBlocked ||
      // Staff MARKETING with revoked access or without a staff record never obtains a session (M1.1-S4).
      isMarketingStaffAccessDenied(user)
    ) {
      throw new UnauthorizedException({
        code: AUTH_LOGIN_ERROR_CODES.UNAUTHORIZED,
        message: 'Tu cuenta se encuentra suspendida o inactiva.',
      });
    }

    const isMasterUser =
      normalizedEmail != null && normalizedEmail === MASTER_USER_EMAIL.trim().toLowerCase();
    const skipEmailVerification = user.role === Role.SCANNER || isMasterUser;
    if (!user.emailVerified && !skipEmailVerification) {
      throw new UnauthorizedException({
        code: AUTH_LOGIN_ERROR_CODES.EMAIL_NOT_VERIFIED,
        message: AUTH_LOGIN_USER_MESSAGES.emailNotVerified,
      });
    }

    const issued = await this.authSessions.issueSessionForUser({
      user: {
        id: user.id,
        tenantId: user.tenantId,
        role: user.role,
        sessionsRevokedAt: user.sessionsRevokedAt,
      },
      clientType: body.clientType,
      meta,
    });

    return {
      token: issued.token,
      refreshToken: issued.refreshToken,
      accessTokenExpiresAt: issued.accessTokenExpiresAt,
      sessionExpiresAt: issued.sessionExpiresAt,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        username: user.username,
        role: issued.effectiveRole as SharedRole,
        status: user.status,
        firstName: user.firstName,
        lastName: user.lastName,
      },
    };
  }

  async register(
    body: AuthRegisterRequest,
    meta: RegisterRequestMeta = {},
  ): Promise<AuthRegisterResponse> {
    const tenantId = body.tenantId ?? DEFAULT_TENANT_ID;
    const email = body.email.trim().toLowerCase();
    const existing = await this.prisma.user.findFirst({
      where: { tenantId, email, deletedAt: null },
    });
    if (existing) {
      throw new ConflictException({
        code: AUTH_REGISTER_ERROR_CODES.EMAIL_ALREADY_EXISTS,
        message: 'Ya existe una cuenta con este email.',
      });
    }
    const passwordHash = hashPassword(body.password);
    let profileType: RegistrationProfileType;
    try {
      profileType = resolveSignupProfileType({
        profileType: body.profileType,
        profileData: body.profileData,
      });
    } catch {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'profileType es requerido cuando se envía profileData',
      });
    }
    // GASTRO signup is account-only (G7.10.8); other commercial types still require profileData.
    if (profileType !== 'USER' && profileType !== 'GASTRO' && body.profileData == null) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'profileData es requerido para el tipo de perfil seleccionado',
      });
    }

    const signupRequirements = await this.legalSignup.getSignupRequirements(
      tenantId,
      profileType,
    );
    if (!signupRequirements.canProceed) {
      throw new BadRequestException({
        code: LEGAL_SIGNUP_ERROR_CODES.CONFIG_UNAVAILABLE,
        message: LEGAL_SIGNUP_USER_MESSAGES.configUnavailable,
        details: {
          missingRequiredDocuments: signupRequirements.missingRequiredDocuments,
        },
      });
    }

    const versionIds = body.signupLegalAcceptance?.documentVersionIds ?? [];
    this.legalSignup.assertSignupAcceptanceComplete(signupRequirements, versionIds);

    const cityTrimmed = body.city?.trim() || null;
    const signupRole = mapSignupProfileTypeToRole(profileType);
    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          tenantId,
          email,
          passwordHash,
          firstName: body.firstName.trim(),
          lastName: body.lastName.trim(),
          role: signupRole,
          status: 'ACTIVE',
          ...(cityTrimmed
            ? {
                preferences: {
                  city: cityTrimmed,
                  preferredCity: cityTrimmed,
                  preferredCities: [cityTrimmed],
                },
              }
            : {}),
        },
      });

      if (profileType !== 'USER') {
        await this.profileRegistration.createProfileForRegistration(
          tenantId,
          created.id,
          profileType,
          body.profileData,
          tx,
        );
      }

      if (signupRequirements.required.length > 0) {
        await this.legalSignup.persistSignupAcceptances(
          tx,
          tenantId,
          created.id,
          profileType,
          versionIds,
          meta,
        );
      }

      return created;
    });

    if (shouldIssueVerificationEmail(user)) {
      await this.issueAndSendVerificationEmail({
        id: user.id,
        email: user.email!.trim(),
        firstName: user.firstName,
      });
    }

    const welcomeEmail = user.email?.trim();
    if (welcomeEmail) {
      const appUrl = getAppUrl();
      await this.emailQueue.enqueueTemplate({
        templateId: welcomeTemplateIdForProfile(profileType),
        to: welcomeEmail,
        variables: buildWelcomeTemplateVariables(
          profileType,
          user.firstName,
          body.profileData,
          appUrl,
        ),
      });
    }

    return {
      emailVerificationRequired: true as const,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        role: user.role,
        status: user.status,
        firstName: user.firstName,
        lastName: user.lastName,
      },
    };
  }

  /**
   * Public resend: always the same message. Issues AUTH_VERIFY_EMAIL only if
   * the account exists and emailVerified is still null.
   */
  async resendVerificationEmail(
    body: AuthResendVerificationEmailRequest,
    meta: RegisterRequestMeta = {},
  ): Promise<AuthResendVerificationEmailResponse> {
    const email = body.email.trim().toLowerCase();
    const ipKey = (meta.ipAddress ?? 'unknown').trim() || 'unknown';

    const ipLimit = this.resendIpLimiter.consume(`ip:${ipKey}`);
    const emailLimit = this.resendEmailLimiter.consume(`email:${email}`);
    if (!ipLimit.ok || !emailLimit.ok) {
      throw new HttpException(
        {
          code: AUTH_VERIFY_EMAIL_ERROR_CODES.TOO_MANY_REQUESTS,
          message: AUTH_RESEND_VERIFICATION_USER_MESSAGES.tooManyRequests,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const where = body.tenantId
      ? { tenantId: body.tenantId, email, deletedAt: null }
      : { email, deletedAt: null };

    const user = await this.prisma.user.findFirst({
      where,
      select: {
        id: true,
        email: true,
        firstName: true,
        emailVerified: true,
      },
    });

    if (shouldIssueVerificationEmail(user)) {
      await this.issueAndSendVerificationEmail({
        id: user!.id,
        email: user!.email!.trim(),
        firstName: user!.firstName,
      });
      this.logger.log(`Verification email queued for unverified user ${user!.id}`);
    }

    return { message: genericResendAcceptedMessage() };
  }

  /** Replaces any prior token, then enqueues AUTH_VERIFY_EMAIL. Token is not logged. */
  private async issueAndSendVerificationEmail(user: {
    id: string;
    email: string;
    firstName: string | null;
  }): Promise<void> {
    const token = createEmailVerificationToken();
    await this.prisma.emailVerificationToken.deleteMany({ where: { userId: user.id } });
    await this.prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        token,
        expiresAt: emailVerificationExpiresAt(),
      },
    });

    const appUrl = getAppUrl();
    const verifyUrl = `${appUrl}/verify-email?token=${token}`;
    await this.emailQueue.enqueueTemplate({
      templateId: 'AUTH_VERIFY_EMAIL',
      to: user.email,
      variables: {
        userName: user.firstName?.trim() || user.email.split('@')[0] || 'ahí',
        verifyUrl,
        expiresIn: EMAIL_VERIFICATION_TTL_LABEL,
        supportEmail:
          process.env.MAIL_REPLY_TO?.trim() || 'soporte@yoteinvito.club',
      },
    });
  }

  async verifyEmail(token: string): Promise<{ verified: boolean; message: string }> {
    const record = await this.prisma.emailVerificationToken.findUnique({
      where: { token },
    });
    if (!record) {
      throw new BadRequestException({
        code: AUTH_VERIFY_EMAIL_ERROR_CODES.INVALID_TOKEN,
        message: AUTH_VERIFY_EMAIL_USER_MESSAGES.invalidOrExpired,
      });
    }
    if (record.expiresAt < new Date()) {
      await this.prisma.emailVerificationToken.delete({ where: { token } });
      throw new BadRequestException({
        code: AUTH_VERIFY_EMAIL_ERROR_CODES.EXPIRED_TOKEN,
        message: AUTH_VERIFY_EMAIL_USER_MESSAGES.invalidOrExpired,
      });
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: record.userId },
        data: { emailVerified: new Date() },
      }),
      this.prisma.emailVerificationToken.delete({ where: { token } }),
    ]);
    return { verified: true, message: 'Email verificado correctamente' };
  }

  async applyRole(body: AuthApplyRoleRequest): Promise<{ id: string; message: string }> {
    const tenantId = body.tenantId ?? DEFAULT_TENANT_ID;
    const email = body.email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findFirst({
      where: { tenantId, email, deletedAt: null },
    });
    if (existingUser) {
      // Internal staff accounts never receive commercial roles (D-MKT-8).
      // Las cuentas de staff interno nunca reciben roles comerciales.
      if (existingUser.role === Role.MARKETING) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Internal accounts cannot apply for commercial roles',
        });
      }
      const hasRole =
        existingUser.role === 'PRODUCER_OWNER' ||
        existingUser.role === 'GASTRO_OWNER' ||
        existingUser.role === 'HOTEL_OWNER';
      if (hasRole) {
        throw new ConflictException({
          code: 'CONFLICT',
          message: 'Email already has producer, gastro or hotel role',
        });
      }
    }

    const pendingApp = await this.prisma.roleApplication.findFirst({
      where: { tenantId, email, status: 'PENDING' },
    });
    if (pendingApp) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'Application already pending for this email',
      });
    }

    const passwordHash = hashPassword(body.password);
    const app = await this.prisma.roleApplication.create({
      data: {
        tenantId,
        email,
        passwordHash,
        firstName: body.firstName.trim(),
        lastName: body.lastName.trim(),
        phone: body.phone?.trim() || null,
        businessName: body.businessName?.trim() || null,
        role: body.role,
      },
    });
    return {
      id: app.id,
      message: 'Application submitted. You will be notified when approved.',
    };
  }

  async findOrCreateFromGoogle(
    body: AuthGoogleRequest,
    meta: SessionRequestMeta = {},
  ) {
    const tenantId = DEFAULT_TENANT_ID;
    const email = body.email.trim().toLowerCase();
    const ipKey = (meta.ipAddress ?? 'unknown').trim() || 'unknown';
    if (
      !this.loginIpLimiter.consume(`login-ip:${ipKey}`).ok ||
      !this.loginIdentifierLimiter.consume(`login-id:${email.slice(0, 160)}`).ok
    ) {
      throw new HttpException(
        {
          code: 'TOO_MANY_REQUESTS',
          message: 'Demasiados intentos de inicio de sesión. Intentá de nuevo en un minuto.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await verifyGoogleOAuthIdToken({
      idToken: body.idToken,
      expectedEmail: email,
    });

    const parts = (body.name ?? '').trim().split(/\s+/);
    const firstName = parts[0] ?? email.split('@')[0];
    const lastName = parts.slice(1).join(' ') || firstName;

    let user = await this.prisma.user.findFirst({
      where: { tenantId, email, deletedAt: null },
      include: {
        tenant: { select: { isActive: true, deletedAt: true } },
      },
    });
    if (!user) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { isActive: true, deletedAt: true },
      });
      if (!tenant || !tenant.isActive || tenant.deletedAt !== null) {
        throw new UnauthorizedException({
          code: AUTH_LOGIN_ERROR_CODES.UNAUTHORIZED,
          message: 'Tu cuenta se encuentra suspendida o inactiva.',
        });
      }
      const created = await this.prisma.user.create({
        data: {
          tenantId,
          email,
          passwordHash: null,
          firstName,
          lastName,
          role: 'USER',
          status: 'ACTIVE',
          emailVerified: new Date(),
        },
        include: {
          tenant: { select: { isActive: true, deletedAt: true } },
        },
      });
      user = created;
    }

    if (
      user.status !== 'ACTIVE' ||
      !user.tenant.isActive ||
      user.tenant.deletedAt !== null ||
      user.role === Role.SCANNER ||
      // Defence in depth: staff MARKETING accounts never authenticate through Google (D-MKT-8).
      user.role === Role.MARKETING
    ) {
      throw new UnauthorizedException({
        code: AUTH_LOGIN_ERROR_CODES.UNAUTHORIZED,
        message: 'Tu cuenta se encuentra suspendida o inactiva.',
      });
    }

    const issued = await this.authSessions.issueSessionForUser({
      user: {
        id: user.id,
        tenantId: user.tenantId,
        role: user.role,
        sessionsRevokedAt: user.sessionsRevokedAt,
      },
      clientType: body.clientType ?? 'WEB',
      meta,
    });
    return {
      token: issued.token,
      refreshToken: issued.refreshToken,
      accessTokenExpiresAt: issued.accessTokenExpiresAt,
      sessionExpiresAt: issued.sessionExpiresAt,
      user: {
        id: user.id,
        tenantId: user.tenantId,
        email: user.email,
        role: issued.effectiveRole as SharedRole,
        status: user.status,
        firstName: user.firstName,
        lastName: user.lastName,
      },
    };
  }
}
