/**
 * V3.4-E3 / E3.2 — Identity behind the cached queries. Public responses vary by role (coming-soon
 * preview) and portal data is per user + tenant + role, so login/logout/account switch/role change
 * resets stale queries while silent token rotation for the same user+tenant+role keeps cache intact.
 *
 * Identidad detrás de la caché de consultas: cambia ante login/logout/otra cuenta/cambio de rol,
 * pero permanece estable durante renovaciones silenciosas de la misma sesión.
 */
export const ANONYMOUS_QUERY_IDENTITY = 'anonymous';

type SessionLike = {
  user?: {
    userId?: string | null;
    id?: string | null;
    email?: string | null;
    tenantId?: string | null;
    role?: string | null;
  } | null;
} | null;

/** `null` while the session is still loading (unknown identity, never triggers a reset). */
export function resolveQueryIdentity(status: string, session: SessionLike): string | null {
  if (status === 'loading') return null;
  const user = session?.user;
  if (!user) return ANONYMOUS_QUERY_IDENTITY;
  const baseId = user.userId || user.id || user.email || 'authenticated';
  const parts = [baseId, user.tenantId ?? null, user.role ?? null].filter(
    (part): part is string => typeof part === 'string' && part.length > 0,
  );
  return parts.join('|');
}

export function shouldResetQueriesOnIdentityChange(previous: string | null, next: string | null): boolean {
  return previous !== null && next !== null && previous !== next;
}
