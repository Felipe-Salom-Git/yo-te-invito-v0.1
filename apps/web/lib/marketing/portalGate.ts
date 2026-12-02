import { Role } from '@yo-te-invito/shared';

/**
 * M1-S4 — Pure decision logic of the `/marketing` portal gate (testable, no React).
 * Lógica pura de decisión del acceso a `/marketing`.
 *
 * Authorization is NOT decided here: the server (`GET /marketing/me` → `MarketingGuard`) is the authority.
 * This only maps (session state, role, server answer) to what the UI may show, and guarantees that no
 * combination can produce a redirect loop. La autorización la decide el servidor.
 */

export type MarketingSessionStatus = 'loading' | 'authenticated' | 'unauthenticated';

/** Server answer of `GET /marketing/me`. */
export type MarketingMeState = 'idle' | 'loading' | 'success' | 'forbidden' | 'unauthorized' | 'error';

export type MarketingGateDecision =
  /** Nothing about the account is rendered while this is the decision. / No se muestra nada de la cuenta. */
  | { kind: 'loading' }
  | { kind: 'redirect-login' }
  /** The role is not allowed in Marketing: send the user to its own portal (never back to `/marketing`). */
  | { kind: 'redirect-home' }
  /** The server denied access (suspended, revoked, deleted, role removed, other tenant). Terminal, no redirect. */
  | { kind: 'forbidden' }
  /** The API rejected the session. The session watcher ends it; terminal screen, no redirect. */
  | { kind: 'session-invalid' }
  | { kind: 'error' }
  | { kind: 'ready' };

/** Roles that may ENTER the portal UI; the server still verifies every one. / Roles que pueden entrar. */
export function isMarketingPortalRole(role: unknown): boolean {
  return role === Role.MARKETING || role === Role.ADMIN;
}

/**
 * Server-answer state from the `/marketing/me` query. A transient failure (network/5xx) on a background
 * refetch keeps an already verified portal; only 401/403 withdraw access (M1 audit M2).
 * Un fallo transitorio en un refetch no desmonta el portal ya verificado; solo 401/403 retiran el acceso.
 */
export function marketingMeStateFromQuery(q: {
  enabled: boolean;
  isError: boolean;
  isSuccess: boolean;
  hasData: boolean;
  errorStatus?: number;
}): MarketingMeState {
  if (!q.enabled) return 'idle';
  if (q.isError) {
    const state = marketingMeStateFromError(q.errorStatus);
    return state === 'error' && q.hasData ? 'success' : state;
  }
  return q.isSuccess ? 'success' : 'loading';
}

export function decideMarketingGate(input: {
  sessionStatus: MarketingSessionStatus;
  role: unknown;
  me: MarketingMeState;
}): MarketingGateDecision {
  if (input.sessionStatus === 'loading') return { kind: 'loading' };
  if (input.sessionStatus === 'unauthenticated') return { kind: 'redirect-login' };

  if (!isMarketingPortalRole(input.role)) return { kind: 'redirect-home' };

  switch (input.me) {
    case 'success':
      return { kind: 'ready' };
    case 'forbidden':
      return { kind: 'forbidden' };
    case 'unauthorized':
      return { kind: 'session-invalid' };
    case 'error':
      return { kind: 'error' };
    default:
      return { kind: 'loading' };
  }
}

/** Maps an API failure status to the gate's server-answer state. / Mapea el error de la API. */
export function marketingMeStateFromError(status: number | undefined): MarketingMeState {
  if (status === 403) return 'forbidden';
  if (status === 401) return 'unauthorized';
  return 'error';
}
