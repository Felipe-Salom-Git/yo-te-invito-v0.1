import { UnauthorizedException } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import { ErrorCode, Role } from '@yo-te-invito/shared';
import type { PrismaService } from '../prisma/prisma.service';
import { resolveEffectiveUserRole } from './auth-role-resolution.util';
import { isMarketingStaffAccessDenied } from './auth-staff-access.util';
import { isLegacyJwtWithoutSidAllowed } from './auth-session.util';

/**
 * V3.4-E3.2 — Shared Bearer & dev-header authenticator for mandatory and optional guards.
 * Valida firma JWT, sesión `sid` (o ventana legacy acotada), estado activo de cuenta/tenant/scanner
 * y permisos/rol actuales en PostgreSQL sin confiar en claims obsoletos del JWT.
 */

export type AccessTokenJwtPayload = {
  sub: string;
  tenantId: string;
  role: string;
  sid?: string;
  iat?: number;
  exp?: number;
};

export type AuthenticatedRequestUser = {
  id: string;
  tenantId: string;
  role: string;
  sessionId?: string;
};

function throwInvalidToken(message = 'Invalid or expired token'): never {
  throw new UnauthorizedException({
    code: ErrorCode.UNAUTHORIZED,
    message,
  });
}

export async function verifyBearerAndLoadActiveUser(
  jwtService: JwtService,
  prisma: PrismaService,
  bearerToken: string,
): Promise<AuthenticatedRequestUser> {
  let payload: AccessTokenJwtPayload;
  try {
    payload = jwtService.verify<AccessTokenJwtPayload>(bearerToken);
  } catch {
    throwInvalidToken('Invalid or expired token');
  }

  if (!payload?.sub || !payload?.tenantId) {
    throwInvalidToken('Invalid token claims');
  }

  const now = new Date();
  const nowMs = now.getTime();
  const sessionId = typeof payload.sid === 'string' && payload.sid.trim() ? payload.sid.trim() : null;

  const user = await prisma.user.findFirst({
    where: { id: payload.sub, deletedAt: null },
    select: {
      id: true,
      tenantId: true,
      role: true,
      status: true,
      sessionsRevokedAt: true,
      tenant: {
        select: { isActive: true, deletedAt: true },
      },
      scannerAccountAsScanner: {
        select: { isActive: true },
      },
      marketingStaffAccount: {
        select: { accessRevokedAt: true },
      },
      authSessions: sessionId
        ? {
            where: { id: sessionId },
            take: 1,
            select: {
              id: true,
              tenantId: true,
              revokedAt: true,
              expiresAt: true,
              absoluteExpiresAt: true,
              createdAt: true,
            },
          }
        : false,
    },
  });

  if (!user) {
    throwInvalidToken('Session invalid — user no longer exists. Sign in again.');
  }

  if (user.status !== 'ACTIVE') {
    throwInvalidToken('Account is suspended or inactive');
  }

  if (!user.tenant.isActive || user.tenant.deletedAt !== null) {
    throwInvalidToken('Tenant is inactive');
  }

  if (payload.tenantId !== user.tenantId) {
    throwInvalidToken('Cross-tenant token mismatch');
  }

  if (
    user.role === Role.SCANNER &&
    user.scannerAccountAsScanner !== null &&
    !user.scannerAccountAsScanner.isActive
  ) {
    throwInvalidToken('Scanner account is deactivated');
  }

  // Staff MARKETING with revoked access or without a staff record: token rejected (M1.1-S4).
  if (isMarketingStaffAccessDenied(user)) {
    throwInvalidToken('Account is suspended or inactive');
  }

  if (sessionId) {
    const session = user.authSessions?.[0];
    if (!session || session.tenantId !== user.tenantId) {
      throwInvalidToken('Session not found');
    }
    if (session.revokedAt !== null) {
      throwInvalidToken('Session has been revoked');
    }
    if (nowMs >= session.expiresAt.getTime() || nowMs >= session.absoluteExpiresAt.getTime()) {
      throwInvalidToken('Session has expired');
    }
    if (
      user.sessionsRevokedAt !== null &&
      session.createdAt.getTime() < user.sessionsRevokedAt.getTime()
    ) {
      throwInvalidToken('Session invalidated by security event');
    }
  } else {
    const legacyAllowed = isLegacyJwtWithoutSidAllowed({
      iat: payload.iat,
      exp: payload.exp,
      userSessionsRevokedAt: user.sessionsRevokedAt,
      nowMs,
    });
    if (!legacyAllowed) {
      throwInvalidToken('Legacy session expired or revoked');
    }
  }

  const effectiveRole = await resolveEffectiveUserRole(
    prisma,
    user.tenantId,
    user.id,
    user.role,
  );

  return {
    id: user.id,
    tenantId: user.tenantId,
    role: effectiveRole,
    ...(sessionId ? { sessionId } : {}),
  };
}

/**
 * Fail-closed check for `X-Dev-User-Id` header support:
 * - Unconditionally disabled in `NODE_ENV=production` (even if `DEV_AUTH_ENABLED=true` is set by mistake).
 * - Outside production, enabled ONLY when `NODE_ENV=development` or `DEV_AUTH_ENABLED=true`
 *   (never fails open when `NODE_ENV` is unset or `staging`).
 */
export function isDevAuthHeaderAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NODE_ENV === 'production') {
    return false;
  }
  return env.NODE_ENV === 'development' || env.DEV_AUTH_ENABLED === 'true';
}

export async function loadActiveDevHeaderUser(
  prisma: PrismaService,
  rawUserId: string,
): Promise<AuthenticatedRequestUser | null> {
  const userId = rawUserId.trim();
  if (!userId) return null;

  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: {
      id: true,
      tenantId: true,
      role: true,
      status: true,
      tenant: { select: { isActive: true, deletedAt: true } },
      scannerAccountAsScanner: { select: { isActive: true } },
      marketingStaffAccount: { select: { accessRevokedAt: true } },
    },
  });

  if (!user || user.status !== 'ACTIVE' || !user.tenant.isActive || user.tenant.deletedAt !== null) {
    return null;
  }

  if (
    user.role === Role.SCANNER &&
    user.scannerAccountAsScanner !== null &&
    !user.scannerAccountAsScanner.isActive
  ) {
    return null;
  }

  // Staff MARKETING with revoked access or without a staff record: dev header refused (M1.1-S4).
  if (isMarketingStaffAccessDenied(user)) {
    return null;
  }

  const effectiveRole = await resolveEffectiveUserRole(prisma, user.tenantId, user.id, user.role);
  return {
    id: user.id,
    tenantId: user.tenantId,
    role: effectiveRole,
  };
}
