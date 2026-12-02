import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { JwtService } from '@nestjs/jwt';
import type { Prisma } from '@prisma/client';
import {
  AUTH_REFRESH_ERROR_CODES,
  AUTH_SESSION_REVOKE_REASONS,
  Role,
  type AuthClientType,
  type AuthLogoutResponse,
  type AuthRefreshResponse,
  type AuthSessionRevokeReason,
  type Role as SharedRole,
} from '@yo-te-invito/shared';
import { PrismaService } from '../prisma/prisma.service';
import type { AccessTokenJwtPayload } from './auth-request-user.util';
import { resolveEffectiveUserRole } from './auth-role-resolution.util';
import {
  createAuthSessionId,
  createBoundOpaqueRefreshSecret,
  verifyBoundRefreshSecretGeneration,
} from './auth-refresh-binding.util';
import { revokeAllUserSessionsInDb } from './auth-session-revoke.util';
import {
  computeSlidingExpiresAt,
  evaluateRefreshRotationState,
  formatOpaqueRefreshToken,
  hashRefreshSecret,
  normalizeStoredHashList,
  parseOpaqueRefreshToken,
  resolveLegacyJwtWithoutSidSunsetMs,
  resolveSessionTtls,
  timingSafeHashListIncludes,
} from './auth-session.util';
import { SlidingWindowRateLimiter } from './auth-verify-email.util';
import { isMarketingStaffAccessDenied } from './auth-staff-access.util';

export type SessionRequestMeta = {
  ipAddress?: string | null;
  userAgent?: string | null;
};

type LockedAuthSessionRow = {
  id: string;
  tenantId: string;
  userId: string;
  clientType: string;
  generation: number;
  tokenHash: string;
  activeGenerationHashes: unknown;
  previousGeneration: number | null;
  previousHashes: unknown;
  consumedHashes: unknown;
  graceUntil: Date | null;
  absoluteExpiresAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
};

const REFRESH_IP_MAX = 60;
const REFRESH_IP_WINDOW_MS = 60_000;
const REFRESH_SID_MAX = 30;
const REFRESH_SID_WINDOW_MS = 60_000;
const LOGOUT_IP_MAX = 60;
const LOGOUT_IP_WINDOW_MS = 60_000;
const PURGE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * V3.4-E3.2 — Server-side session lifecycle, multi-instance safe rotation, and revocation.
 * Gestión de sesiones `AuthSession` con hashes SHA-256, rotación concurrente y revocación inmediata.
 */
@Injectable()
export class AuthSessionService implements OnModuleInit {
  private readonly logger = new Logger(AuthSessionService.name);
  private readonly refreshIpLimiter = new SlidingWindowRateLimiter(
    REFRESH_IP_MAX,
    REFRESH_IP_WINDOW_MS,
  );
  private readonly refreshSidLimiter = new SlidingWindowRateLimiter(
    REFRESH_SID_MAX,
    REFRESH_SID_WINDOW_MS,
  );
  private readonly logoutIpLimiter = new SlidingWindowRateLimiter(
    LOGOUT_IP_MAX,
    LOGOUT_IP_WINDOW_MS,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  onModuleInit(): void {
    const effectiveSunsetMs = resolveLegacyJwtWithoutSidSunsetMs();
    const nowMs = Date.now();
    const explicitEnv = process.env.AUTH_LEGACY_JWT_UNTIL?.trim();
    if (nowMs >= effectiveSunsetMs) {
      this.logger.log(
        `Legacy sid-less JWT transition CLOSED (cutoff=${new Date(effectiveSunsetMs).toISOString()})`,
      );
    } else {
      const msg = `Legacy sid-less JWT transition ACTIVE until ${new Date(effectiveSunsetMs).toISOString()} (${explicitEnv ? 'AUTH_LEGACY_JWT_UNTIL' : 'default + 8d ceiling'})`;
      if (!explicitEnv && process.env.NODE_ENV === 'production') {
        this.logger.warn(`${msg} — set explicit AUTH_LEGACY_JWT_UNTIL in production .env`);
      } else {
        this.logger.log(msg);
      }
    }
  }

  async issueSessionForUser(params: {
    user: {
      id: string;
      tenantId: string;
      role: string;
      sessionsRevokedAt?: Date | null;
    };
    clientType?: AuthClientType;
    meta?: SessionRequestMeta;
  }): Promise<{
    sessionId: string;
    token: string;
    refreshToken: string;
    accessTokenExpiresAt: string;
    sessionExpiresAt: string;
    effectiveRole: string;
  }> {
    const clientType: AuthClientType =
      params.clientType ?? (params.user.role === Role.SCANNER ? 'SCANNER' : 'WEB');
    const ttls = resolveSessionTtls(clientType);
    const effectiveRole = await resolveEffectiveUserRole(
      this.prisma,
      params.user.tenantId,
      params.user.id,
      params.user.role,
    );

    const rawNowMs = Date.now();
    // Anchor hard ceiling strictly to `rawNowMs` so `sessionsRevokedAt` skew can never extend max lifetime.
    const absoluteExpiresAt = new Date(rawNowMs + ttls.absoluteTtlMs);
    const minAfterRevokeMs = params.user.sessionsRevokedAt
      ? params.user.sessionsRevokedAt.getTime() + 1
      : 0;
    const createdAt = new Date(
      Math.min(Math.max(rawNowMs, minAfterRevokeMs), absoluteExpiresAt.getTime() - 1_000),
    );
    const expiresAt = computeSlidingExpiresAt(
      rawNowMs,
      ttls.idleTtlMs,
      absoluteExpiresAt,
    );

    const sessionId = createAuthSessionId();
    const secret = createBoundOpaqueRefreshSecret(sessionId, 1);
    const secretHash = hashRefreshSecret(secret);

    const session = await this.prisma.authSession.create({
      data: {
        id: sessionId,
        tenantId: params.user.tenantId,
        userId: params.user.id,
        clientType,
        generation: 1,
        tokenHash: secretHash,
        activeGenerationHashes: [secretHash],
        previousHashes: [],
        consumedHashes: [],
        absoluteExpiresAt,
        expiresAt,
        lastUsedAt: createdAt,
        createdAt,
        ipAddress: params.meta?.ipAddress?.slice(0, 128) ?? null,
        userAgent: params.meta?.userAgent?.slice(0, 512) ?? null,
      },
      select: { id: true },
    });

    const token = this.jwtService.sign(
      {
        sub: params.user.id,
        tenantId: params.user.tenantId,
        role: effectiveRole,
        sid: session.id,
      },
      { expiresIn: ttls.accessTtlSeconds },
    );

    return {
      sessionId: session.id,
      token,
      refreshToken: formatOpaqueRefreshToken(session.id, secret),
      accessTokenExpiresAt: new Date(rawNowMs + ttls.accessTtlSeconds * 1000).toISOString(),
      sessionExpiresAt: expiresAt.toISOString(),
      effectiveRole,
    };
  }

  async refreshSession(
    rawRefreshToken: string,
    meta: SessionRequestMeta = {},
  ): Promise<AuthRefreshResponse> {
    const ipKey = (meta.ipAddress ?? 'unknown').trim() || 'unknown';
    if (!this.refreshIpLimiter.consume(`ip:${ipKey}`).ok) {
      throw new HttpException(
        {
          code: AUTH_REFRESH_ERROR_CODES.TOO_MANY_REQUESTS,
          message: 'Demasiados intentos de renovación. Intentá de nuevo en unos segundos.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const parsed = parseOpaqueRefreshToken(rawRefreshToken);
    if (!parsed) {
      throw new UnauthorizedException({
        code: AUTH_REFRESH_ERROR_CODES.INVALID_REFRESH_TOKEN,
        message: 'Invalid refresh token',
      });
    }

    if (!this.refreshSidLimiter.consume(`sid:${parsed.sessionId}`).ok) {
      throw new HttpException(
        {
          code: AUTH_REFRESH_ERROR_CODES.TOO_MANY_REQUESTS,
          message: 'Demasiados intentos de renovación para esta sesión.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const authenticatedSecretGeneration = verifyBoundRefreshSecretGeneration(
      parsed.secret,
      parsed.sessionId,
    );

    const outcome = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedAuthSessionRow[]>`
        SELECT
          "id",
          "tenantId",
          "userId",
          "clientType",
          "generation",
          "tokenHash",
          "activeGenerationHashes",
          "previousGeneration",
          "previousHashes",
          "consumedHashes",
          "graceUntil",
          "absoluteExpiresAt",
          "expiresAt",
          "revokedAt",
          "createdAt"
        FROM "AuthSession"
        WHERE "id" = ${parsed.sessionId}
        FOR UPDATE
      `;

      const row = rows[0];
      if (!row) {
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.INVALID_REFRESH_TOKEN,
          message: 'Invalid refresh token',
        };
      }

      const now = new Date();
      const nowMs = now.getTime();
      const clientType: AuthClientType = row.clientType === 'SCANNER' ? 'SCANNER' : 'WEB';
      const ttls = resolveSessionTtls(clientType);

      if (row.revokedAt !== null) {
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.SESSION_REVOKED,
          message: 'Session has been revoked',
        };
      }

      const user = await tx.user.findUnique({
        where: { id: row.userId },
        select: {
          id: true,
          tenantId: true,
          email: true,
          username: true,
          role: true,
          status: true,
          firstName: true,
          lastName: true,
          deletedAt: true,
          sessionsRevokedAt: true,
          tenant: { select: { isActive: true, deletedAt: true } },
          scannerAccountAsScanner: { select: { isActive: true } },
          marketingStaffAccount: { select: { accessRevokedAt: true } },
        },
      });

      const scannerBlocked =
        user?.role === Role.SCANNER &&
        user.scannerAccountAsScanner !== null &&
        !user.scannerAccountAsScanner.isActive;

      if (
        !user ||
        user.deletedAt !== null ||
        user.status !== 'ACTIVE' ||
        !user.tenant.isActive ||
        user.tenant.deletedAt !== null ||
        user.tenantId !== row.tenantId ||
        scannerBlocked ||
        // Staff MARKETING with revoked access or without a staff record cannot renew (M1.1-S4).
        isMarketingStaffAccessDenied(user)
      ) {
        await tx.authSession.update({
          where: { id: row.id },
          data: {
            revokedAt: now,
            revokeReason: scannerBlocked
              ? AUTH_SESSION_REVOKE_REASONS.SCANNER_DEACTIVATED
              : AUTH_SESSION_REVOKE_REASONS.USER_SUSPENDED,
          },
        });
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.USER_INACTIVE,
          message: 'Account is suspended or inactive',
        };
      }

      if (
        user.sessionsRevokedAt !== null &&
        row.createdAt.getTime() < user.sessionsRevokedAt.getTime()
      ) {
        await tx.authSession.update({
          where: { id: row.id },
          data: {
            revokedAt: now,
            revokeReason: AUTH_SESSION_REVOKE_REASONS.PASSWORD_CHANGED,
          },
        });
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.SESSION_REVOKED,
          message: 'Session invalidated by security event',
        };
      }

      if (nowMs >= row.absoluteExpiresAt.getTime()) {
        await tx.authSession.update({
          where: { id: row.id },
          data: {
            revokedAt: now,
            revokeReason: AUTH_SESSION_REVOKE_REASONS.MAX_LIFETIME_EXCEEDED,
          },
        });
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.SESSION_MAX_LIFETIME,
          message: 'Maximum session lifetime reached',
        };
      }

      if (nowMs >= row.expiresAt.getTime()) {
        await tx.authSession.update({
          where: { id: row.id },
          data: {
            revokedAt: now,
            revokeReason: AUTH_SESSION_REVOKE_REASONS.IDLE_EXPIRED,
          },
        });
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.REFRESH_EXPIRED,
          message: 'Refresh token expired',
        };
      }

      const rotateSecret = createBoundOpaqueRefreshSecret(row.id, row.generation + 1);
      const siblingSecret = createBoundOpaqueRefreshSecret(row.id, row.generation);
      const nextSecretHash = hashRefreshSecret(rotateSecret);
      const siblingSecretHash = hashRefreshSecret(siblingSecret);

      const decision = evaluateRefreshRotationState({
        state: {
          generation: row.generation,
          tokenHash: row.tokenHash,
          activeGenerationHashes: normalizeStoredHashList(row.activeGenerationHashes),
          previousGeneration: row.previousGeneration,
          previousHashes: normalizeStoredHashList(row.previousHashes),
          consumedHashes: normalizeStoredHashList(row.consumedHashes),
          graceUntilMs: row.graceUntil ? row.graceUntil.getTime() : null,
        },
        incomingSecretHash: parsed.secretHash,
        nextSecretHash,
        siblingSecretHash,
        authenticatedSecretGeneration,
        nowMs,
        graceWindowMs: ttls.graceWindowMs,
      });

      if (decision.kind === 'reject_invalid_secret') {
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.INVALID_REFRESH_TOKEN,
          message: 'Invalid refresh token',
        };
      }

      if (decision.kind === 'revoke_token_reuse') {
        await tx.authSession.update({
          where: { id: row.id },
          data: {
            revokedAt: now,
            revokeReason: AUTH_SESSION_REVOKE_REASONS.TOKEN_REUSE,
          },
        });
        this.logger.warn(
          `Refresh token reuse detected; revoked sessionId=${row.id} userId=${row.userId}`,
        );
        return {
          ok: false as const,
          code: AUTH_REFRESH_ERROR_CODES.REFRESH_TOKEN_REUSED,
          message: 'Refresh token reuse detected',
        };
      }

      const nextExpiresAt = computeSlidingExpiresAt(nowMs, ttls.idleTtlMs, row.absoluteExpiresAt);
      const { nextState } = decision;
      const issuedSecret =
        decision.kind === 'issue_concurrent_sibling' ? siblingSecret : rotateSecret;

      await tx.authSession.update({
        where: { id: row.id },
        data: {
          generation: nextState.generation,
          tokenHash: nextState.tokenHash,
          activeGenerationHashes: nextState.activeGenerationHashes as Prisma.InputJsonValue,
          previousGeneration: nextState.previousGeneration,
          previousHashes: nextState.previousHashes as Prisma.InputJsonValue,
          consumedHashes: nextState.consumedHashes as Prisma.InputJsonValue,
          graceUntil: nextState.graceUntilMs !== null ? new Date(nextState.graceUntilMs) : null,
          expiresAt: nextExpiresAt,
          rotatedAt: now,
          lastUsedAt: now,
          ...(meta.ipAddress ? { ipAddress: meta.ipAddress.slice(0, 128) } : {}),
          ...(meta.userAgent ? { userAgent: meta.userAgent.slice(0, 512) } : {}),
        },
      });

      const effectiveRole = await resolveEffectiveUserRole(tx, user.tenantId, user.id, user.role);
      const token = this.jwtService.sign(
        {
          sub: user.id,
          tenantId: user.tenantId,
          role: effectiveRole,
          sid: row.id,
        },
        { expiresIn: ttls.accessTtlSeconds },
      );

      return {
        ok: true as const,
        response: {
          token,
          refreshToken: formatOpaqueRefreshToken(row.id, issuedSecret),
          accessTokenExpiresAt: new Date(nowMs + ttls.accessTtlSeconds * 1000).toISOString(),
          sessionExpiresAt: nextExpiresAt.toISOString(),
          user: {
            id: user.id,
            tenantId: user.tenantId,
            email: user.email,
            username: user.username,
            role: effectiveRole as SharedRole,
            status: user.status,
            firstName: user.firstName,
            lastName: user.lastName,
          },
        },
      };
    });

    if (!outcome.ok) {
      throw new UnauthorizedException({
        code: outcome.code,
        message: outcome.message,
      });
    }

    return outcome.response;
  }

  async logout(params: {
    refreshToken?: string;
    bearerToken?: string;
    allSessions?: boolean;
    meta?: SessionRequestMeta;
  }): Promise<AuthLogoutResponse> {
    const ipKey = (params.meta?.ipAddress ?? 'unknown').trim() || 'unknown';
    if (!this.logoutIpLimiter.consume(`logout-ip:${ipKey}`).ok) {
      throw new HttpException(
        {
          code: AUTH_REFRESH_ERROR_CODES.TOO_MANY_REQUESTS,
          message: 'Demasiadas solicitudes. Intentá de nuevo en unos segundos.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    let revoked = false;
    const now = new Date();

    if (params.refreshToken) {
      const parsed = parseOpaqueRefreshToken(params.refreshToken);
      if (parsed) {
        const session = await this.prisma.authSession.findUnique({
          where: { id: parsed.sessionId },
          select: {
            id: true,
            userId: true,
            tokenHash: true,
            activeGenerationHashes: true,
            previousHashes: true,
            consumedHashes: true,
            revokedAt: true,
          },
        });
        if (session) {
          const knownHashes = [
            session.tokenHash,
            ...normalizeStoredHashList(session.activeGenerationHashes),
            ...normalizeStoredHashList(session.previousHashes),
            ...normalizeStoredHashList(session.consumedHashes),
          ];
          const boundGen = verifyBoundRefreshSecretGeneration(parsed.secret, parsed.sessionId);
          if (timingSafeHashListIncludes(knownHashes, parsed.secretHash) || boundGen !== null) {
            if (params.allSessions) {
              await this.revokeAllSessionsForUser(
                session.userId,
                AUTH_SESSION_REVOKE_REASONS.LOGOUT,
              );
            } else if (session.revokedAt === null) {
              await this.prisma.authSession.updateMany({
                where: { id: session.id, revokedAt: null },
                data: {
                  revokedAt: now,
                  revokeReason: AUTH_SESSION_REVOKE_REASONS.LOGOUT,
                },
              });
            }
            revoked = true;
          }
        }
      }
    }

    if (params.bearerToken) {
      try {
        const payload = this.jwtService.verify<AccessTokenJwtPayload>(params.bearerToken);
        if (payload?.sub) {
          if (params.allSessions || !payload.sid) {
            await this.revokeAllSessionsForUser(payload.sub, AUTH_SESSION_REVOKE_REASONS.LOGOUT);
            revoked = true;
          } else if (payload.sid) {
            await this.prisma.authSession.updateMany({
              where: { id: payload.sid, userId: payload.sub, revokedAt: null },
              data: {
                revokedAt: now,
                revokeReason: AUTH_SESSION_REVOKE_REASONS.LOGOUT,
              },
            });
            revoked = true;
          }
        }
      } catch {
        // Expired or invalid Bearer during logout is non-fatal (idempotent sign-out).
      }
    }

    return { revoked };
  }

  async revokeAllSessionsForUser(
    userId: string,
    reason: AuthSessionRevokeReason,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await revokeAllUserSessionsInDb(tx ?? this.prisma, userId, reason);
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async purgeExpiredAndRevokedSessions(): Promise<number> {
    const cutoff = new Date(Date.now() - PURGE_RETENTION_MS);
    const result = await this.prisma.authSession.deleteMany({
      where: {
        OR: [{ absoluteExpiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }],
      },
    });
    if (result.count > 0) {
      this.logger.log(`Purged ${result.count} expired/revoked AuthSession rows older than 30d`);
    }
    return result.count;
  }
}
