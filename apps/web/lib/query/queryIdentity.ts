/**
 * V3.4-E3 — Identity behind the cached queries. Public responses vary by role (coming-soon preview)
 * and portal data is per user, so a login/logout/account switch must not reuse the previous cache.
 * Identidad detrás de la caché de consultas: al cambiar de cuenta se resetea la caché (no la sesión).
 */
export const ANONYMOUS_QUERY_IDENTITY = 'anonymous';

type SessionLike = {
  user?: { userId?: string | null; id?: string | null; email?: string | null } | null;
} | null;

/** `null` while the session is still loading (unknown identity, never triggers a reset). */
export function resolveQueryIdentity(status: string, session: SessionLike): string | null {
  if (status === 'loading') return null;
  const user = session?.user;
  if (!user) return ANONYMOUS_QUERY_IDENTITY;
  return user.userId || user.id || user.email || 'authenticated';
}

export function shouldResetQueriesOnIdentityChange(previous: string | null, next: string | null): boolean {
  return previous !== null && next !== null && previous !== next;
}
