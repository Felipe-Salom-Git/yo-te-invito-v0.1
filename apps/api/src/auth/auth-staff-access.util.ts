import { Role } from '@yo-te-invito/shared';

/**
 * M1.1-S4 — Defence in depth: internal MARKETING staff whose access is revoked, or whose staff record is missing,
 * can neither obtain nor renew a session, independently of `MarketingGuard`.
 * Defensa en profundidad: el staff MARKETING revocado o sin registro de staff no obtiene ni renueva sesiones,
 * con independencia de `MarketingGuard`.
 *
 * Pure function used by login, refresh, Bearer validation and the dev-header authenticator (same pattern as the
 * Scanner `scannerBlocked` check). It only looks at role MARKETING; every other role always returns `false`, so
 * ADMIN, USER, SCANNER and commercial roles are unaffected.
 * DENY BY DEFAULT: a missing staff record, or a record without a readable `accessRevokedAt`, counts as denied.
 * Suspended / deleted / inconsistent accounts are additionally denied by the existing `status` / `deletedAt` checks.
 */
export function isMarketingStaffAccessDenied(user: {
  role: string;
  marketingStaffAccount?: { accessRevokedAt?: Date | null } | null;
}): boolean {
  if (user.role !== Role.MARKETING) return false;
  const staff = user.marketingStaffAccount;
  if (!staff) return true;
  // Only an explicit `null` means "not revoked". `undefined` (field not loaded) or a date → denied.
  return staff.accessRevokedAt !== null;
}
