import * as crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import {
  deriveMarketingStaffAccessState,
  type MarketingStaffAccessState,
  type MarketingStaffListQuery,
  type MarketingStaffSummary,
} from '@yo-te-invito/shared';

/**
 * Cryptographically secure generated password for staff accounts (24 chars, base64url).
 * Contraseña generada con CSPRNG para cuentas de staff (24 caracteres, base64url).
 */
export function generateStaffPassword(): string {
  return crypto.randomBytes(18).toString('base64url');
}

export type StaffAccountWithUser = {
  id: string;
  userId: string;
  adminEnabledAt: Date;
  accessRevokedAt: Date | null;
  accessRevokedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  user: {
    username: string | null;
    firstName: string;
    lastName: string;
    status: string;
    deletedAt: Date | null;
  };
};

export function staffStateOf(account: StaffAccountWithUser): MarketingStaffAccessState {
  return deriveMarketingStaffAccessState({
    userStatus: account.user.status,
    userDeletedAt: account.user.deletedAt,
    accessRevokedAt: account.accessRevokedAt,
  });
}

/** Never exposes the password hash, email or session data. / Nunca expone hash, email ni sesiones. */
export function toStaffSummary(account: StaffAccountWithUser): MarketingStaffSummary {
  return {
    userId: account.userId,
    accountId: account.id,
    username: account.user.username,
    firstName: account.user.firstName,
    lastName: account.user.lastName,
    state: staffStateOf(account),
    adminEnabledAt: account.adminEnabledAt.toISOString(),
    accessRevokedAt: account.accessRevokedAt?.toISOString() ?? null,
    accessRevokedReason: account.accessRevokedReason,
    createdAt: account.createdAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
  };
}

/** Tenant-scoped list filter. The tenant ALWAYS comes from the authenticated ADMIN. */
export function buildStaffListWhere(
  tenantId: string,
  query: MarketingStaffListQuery,
): Prisma.MarketingStaffAccountWhereInput {
  const user: Prisma.UserWhereInput = { role: 'MARKETING' };
  const where: Prisma.MarketingStaffAccountWhereInput = { tenantId, user };

  switch (query.state) {
    case 'ACTIVE':
      user.status = 'ACTIVE';
      user.deletedAt = null;
      where.accessRevokedAt = null;
      break;
    case 'SUSPENDED':
      user.status = 'SUSPENDED';
      user.deletedAt = null;
      where.accessRevokedAt = null;
      break;
    case 'REVOKED':
      user.deletedAt = null;
      where.accessRevokedAt = { not: null };
      break;
    case 'DELETED':
      user.deletedAt = { not: null };
      break;
    default:
      break;
  }

  const q = query.q?.trim();
  if (q) {
    user.OR = [
      { username: { contains: q, mode: 'insensitive' } },
      { firstName: { contains: q, mode: 'insensitive' } },
      { lastName: { contains: q, mode: 'insensitive' } },
    ];
  }
  return where;
}
