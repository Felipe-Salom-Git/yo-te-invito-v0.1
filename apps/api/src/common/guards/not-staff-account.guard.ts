import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ErrorCode, Role } from '@yo-te-invito/shared';

/**
 * Internal staff roles that must never use consumer-only features (D-MKT-8).
 * Roles de staff interno que nunca deben usar funcionalidades exclusivas de consumidores.
 *
 * Only MARKETING today. SCANNER is intentionally NOT listed: the Scanner app keeps its current behaviour;
 * SCANNER is excluded explicitly from purchase flows in `PublicOrdersService`.
 * Hoy solo MARKETING. SCANNER no se incluye para no alterar la app Scanner.
 */
export const CONSUMER_RESTRICTED_STAFF_ROLES: readonly string[] = [Role.MARKETING];

export function isConsumerRestrictedStaffRole(role: unknown): boolean {
  return typeof role === 'string' && CONSUMER_RESTRICTED_STAFF_ROLES.includes(role);
}

/**
 * Reusable, explicit and restrictive guard for consumer features (carts, favourites, claims, reviews,
 * marketing subscriptions, commercial onboarding, personal account…). Does NOT replace `RolesGuard`.
 * Guard reutilizable, explícito y restrictivo para funcionalidades de consumidor.
 *
 * It must run AFTER `JwtOrDevAuthGuard` (authentication required) or `OptionalJwtOrDevAuthGuard`
 * (anonymous visitors are allowed there by design; only an authenticated staff account is rejected).
 * Debe ir DESPUÉS del guard de autenticación; un visitante anónimo solo pasa si el endpoint es público.
 */
@Injectable()
export class NotStaffAccountGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: { role?: unknown } }>();
    if (isConsumerRestrictedStaffRole(request.user?.role)) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'Internal staff accounts cannot use consumer features',
      });
    }
    return true;
  }
}
