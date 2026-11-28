# API Session Expiry Watcher & Silent Refresh Coordinator

## Purpose

Maintains seamless web session continuity while the user's server-side `AuthSession` is valid (V3.4-E3.2) and ends the web (NextAuth) session cleanly once — without redirect or form loss — when renewal is definitively unrecoverable or rejected (preserving V3.4 Hotfix E3.1).

## Files

| File | Role |
|------|------|
| `components/auth/ApiSessionExpiryWatcher.tsx` | Client component mounted once in `app/providers.tsx` (inside `ToastProvider`); schedules one proactive timer before `exp`, syncs across tabs, and ends unrecoverable sessions once |
| `lib/auth/serverRefresh.ts` | Server-only single-flight bridge between NextAuth's encrypted `HttpOnly` JWE cookie and `POST /auth/refresh` / `POST /auth/logout` |
| `lib/auth/clientRefreshCoordinator.ts` | Client single-flight coordinator + `BroadcastChannel` / `localStorage` cross-tab sync + loop-breaker (never holds or exposes `refreshToken`) |
| `lib/auth/apiSessionExpiry.ts` | Token `exp` helpers, proactive margin helper (`2m`), guard rejection matcher, event name, toast copy |
| `lib/api/client.ts` | Pre-flight refresh before requests + max 1 reactive `401` retry strictly on `GET`/`HEAD` (never replays `POST`/`PUT`/`PATCH`/`DELETE` mutations) |
| `repositories/context.tsx` | Keeps `ApiClient` & `ApiRepository` stable across silent rotations so forms/drafts never reset |
| `lib/query/queryIdentity.ts` | Includes `userId + tenantId + role` so role changes reset stale cached queries while same-role silent refreshes preserve cache |

## Inputs

- `session.user.accessToken` and `session.error` from `useSession()` (`refreshToken` is never exposed to client JS).
- `yti:api-session-rejected` window event when a Bearer is rejected and cannot be renewed.
- `visibilitychange` and cross-tab `yti:web-auth-sync` broadcasts.

## Outputs

- Silent CSRF-protected `POST /api/auth/session` (`update({ forceRefresh: true })`) before `accessToken` expiration.
- When unrecoverable: `signOut({ redirect: false })` once + toast «Tu sesión venció. Iniciá sesión de nuevo para continuar.» (info, 6 s).

## Rules

- Single `setTimeout` (never `setInterval` / polling).
- Never expose `refreshToken` in `session.user`, logs, `localStorage`, `sessionStorage`, or `IndexedDB`.
- Never automatically replay mutations (`POST`/`PUT`/`PATCH`/`DELETE`) already sent over the network.
- `OptionalJwtOrDevAuthGuard` continues rejecting invalid/expired Bearers with `401` rather than silently downgrading invalid Bearers on the server; client falls back to guest on `/public/...` `GET`s only after terminal unrecoverable refresh.

## Tests

- `pnpm --filter api run test:web-e31-gastro-public-rails`
- `pnpm --filter api run test:web-e32-auth-refresh`
- `pnpm --filter api run test:v34-e32-auth-http`
