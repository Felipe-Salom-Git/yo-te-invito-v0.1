import { ErrorCode, Role } from '@yo-te-invito/shared';

/**
 * M1-S2 — Pure access evaluation for MARKETING-only endpoints (deny by default).
 * Evaluación pura de acceso para endpoints exclusivos de MARKETING (denegación por defecto).
 *
 * Inputs are the identity set by `JwtOrDevAuthGuard` (already verified against PostgreSQL) and a fresh
 * database row. The tenant ALWAYS comes from the database row; never from body/query/headers/params.
 * Las entradas son la identidad del `JwtOrDevAuthGuard` y una fila fresca de DB. El tenant SIEMPRE sale de la DB.
 */

export type MarketingRequestIdentity = {
  id?: unknown;
  tenantId?: unknown;
  role?: unknown;
};

export type MarketingUserRow = {
  id: string;
  tenantId: string;
  role: string;
  status: string;
  email: string | null;
  firstName: string;
  lastName: string;
  tenant: { isActive: boolean; deletedAt: Date | null };
  /** Staff account (MARKETING only). ADMIN rows do not need one. / Cuenta de staff (solo MARKETING). */
  marketingStaffAccount?: { accessRevokedAt: Date | null } | null;
};

/** Roles allowed in the Marketing area: staff MARKETING and tenant ADMIN (D-MKT-8). / Roles admitidos en Marketing. */
export const MARKETING_AREA_ROLES = [Role.MARKETING, Role.ADMIN] as const;
export type MarketingAreaRole = (typeof MARKETING_AREA_ROLES)[number];

function isMarketingAreaRole(value: unknown): value is MarketingAreaRole {
  return value === Role.MARKETING || value === Role.ADMIN;
}

export type MarketingContext = Readonly<{
  userId: string;
  tenantId: string;
  role: MarketingAreaRole;
  email: string | null;
  firstName: string;
  lastName: string;
}>;

export type MarketingAccessDecision =
  | { allowed: true; context: MarketingContext }
  | { allowed: false; httpStatus: 401 | 403; code: ErrorCode; reason: string };

function deny(httpStatus: 401 | 403, reason: string): MarketingAccessDecision {
  return {
    allowed: false,
    httpStatus,
    code: httpStatus === 401 ? ErrorCode.UNAUTHORIZED : ErrorCode.FORBIDDEN,
    reason,
  };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Step 1: validate the request identity before touching the database. / Paso 1: identidad previa a la DB. */
export function evaluateMarketingRequestIdentity(
  identity: MarketingRequestIdentity | null | undefined,
): { ok: true; userId: string; tenantId: string } | { ok: false; decision: MarketingAccessDecision } {
  if (!identity || !isNonEmptyString(identity.id) || !isNonEmptyString(identity.tenantId)) {
    return { ok: false, decision: deny(401, 'Authentication required') };
  }
  if (!isMarketingAreaRole(identity.role)) {
    return { ok: false, decision: deny(403, 'Marketing access required') };
  }
  return { ok: true, userId: identity.id, tenantId: identity.tenantId };
}

/** Step 2: validate the fresh DB row (role, status, tenant). / Paso 2: fila fresca de DB. */
export function evaluateMarketingUserRow(
  row: MarketingUserRow | null | undefined,
  expected: { userId: string; tenantId: string },
): MarketingAccessDecision {
  if (!row || row.id !== expected.userId || row.tenantId !== expected.tenantId) {
    return deny(401, 'Session invalid');
  }
  if (!isMarketingAreaRole(row.role)) {
    // Role revoked or changed after the token was issued / Rol revocado o cambiado tras emitir el token.
    return deny(403, 'Marketing access required');
  }
  if (row.status !== 'ACTIVE') {
    return deny(403, 'Account is not active');
  }
  if (row.role === Role.MARKETING) {
    // Deny by default: staff must have an enabled, non-revoked staff account (D-MKT-8).
    // Denegación por defecto: el staff necesita cuenta de staff habilitada y no revocada.
    if (!row.marketingStaffAccount) return deny(403, 'Marketing staff account required');
    if (row.marketingStaffAccount.accessRevokedAt !== null) return deny(403, 'Marketing access revoked');
  }
  if (!row.tenant.isActive || row.tenant.deletedAt !== null) {
    return deny(403, 'Tenant is not active');
  }
  return {
    allowed: true,
    context: Object.freeze({
      userId: row.id,
      tenantId: row.tenantId,
      role: row.role,
      email: row.email,
      firstName: row.firstName,
      lastName: row.lastName,
    }),
  };
}
