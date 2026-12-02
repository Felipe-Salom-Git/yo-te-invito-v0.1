import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  evaluateMarketingRequestIdentity,
  evaluateMarketingUserRow,
  type MarketingAccessDecision,
  type MarketingContext,
  type MarketingRequestIdentity,
} from './marketing-access.util';

export const MARKETING_CONTEXT_REQUEST_KEY = 'marketingContext';

type MarketingRequest = {
  user?: MarketingRequestIdentity;
  [MARKETING_CONTEXT_REQUEST_KEY]?: MarketingContext;
};

function throwDecision(decision: Extract<MarketingAccessDecision, { allowed: false }>): never {
  const body = { code: decision.code, message: decision.reason };
  if (decision.httpStatus === 401) throw new UnauthorizedException(body);
  throw new ForbiddenException(body);
}

/**
 * M1-S2 — Guard for MARKETING-only endpoints. Must run AFTER `JwtOrDevAuthGuard`.
 * Guard de endpoints exclusivos de MARKETING. Debe ejecutarse DESPUÉS de `JwtOrDevAuthGuard`.
 *
 * - Deny by default: no identity, other role, inactive account/tenant or revoked role → rejected.
 * - Re-reads the user from PostgreSQL (role/status/tenant) so revocation applies on the next request.
 * - Does NOT read body, query, params or headers: the tenant comes only from the database row.
 * - Admits MARKETING (internal staff) and ADMIN (full access to Marketing tools inside its own tenant, D-MKT-8).
 *   Every other role is denied. Staff-account management endpoints stay ADMIN-only via `RolesGuard`.
 *   Admite MARKETING y ADMIN (dentro de su tenant); los demás roles quedan excluidos.
 * - It does not replace `RolesGuard`, which stays untouched (D-MKT-6).
 */
@Injectable()
export class MarketingGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<MarketingRequest>();

    const identity = evaluateMarketingRequestIdentity(request.user);
    if (!identity.ok) {
      throwDecision(identity.decision as Extract<MarketingAccessDecision, { allowed: false }>);
    }

    const row = await this.prisma.user.findFirst({
      where: { id: identity.userId, tenantId: identity.tenantId, deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        role: true,
        status: true,
        email: true,
        firstName: true,
        lastName: true,
        tenant: { select: { isActive: true, deletedAt: true } },
        marketingStaffAccount: { select: { accessRevokedAt: true } },
      },
    });

    const decision = evaluateMarketingUserRow(row, {
      userId: identity.userId,
      tenantId: identity.tenantId,
    });
    if (!decision.allowed) {
      throwDecision(decision);
    }

    request[MARKETING_CONTEXT_REQUEST_KEY] = decision.context;
    return true;
  }
}
