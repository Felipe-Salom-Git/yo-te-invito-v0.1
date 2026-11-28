# API Session Expiry Watcher

## Purpose

Ends the web (NextAuth) session when the API access token it carries is expired or rejected. The NextAuth session lives up to 30 days (rolling); the API token lives 7 days. Without this, the web kept the role but every authenticated request got 401 (V3.4 Hotfix E3.1).

## Files

| File | Role |
|------|------|
| `components/auth/ApiSessionExpiryWatcher.tsx` | Client component mounted once in `app/providers.tsx` (inside `ToastProvider`) |
| `lib/auth/apiSessionExpiry.ts` | Token `exp` helpers, rejection matcher, event name, toast copy |
| `lib/api/client.ts` | `onBearerRejected` option, called on a matching 401 before throwing |
| `repositories/context.tsx` | Wires `onBearerRejected` to the `yti:api-session-rejected` window event |
| `lib/query/queryRetry.ts` | `shouldRetryQuery`: never retries a 401, otherwise up to 3 |

## Inputs

- `session.user.accessToken` from `useSession()`.
- `yti:api-session-rejected` window event (401 + `Invalid or expired token` + a Bearer was sent).
- `visibilitychange` (re-check when the tab is visible again; background timers are throttled).

## Outputs

- `signOut({ redirect: false })`, once per token.
- Toast: «Tu sesión venció. Iniciá sesión de nuevo para continuar.» (info, 6 s).
- Renders nothing.

## Rules

- One `setTimeout` to the token `exp` (capped at the max timer delay); no `setInterval`, no polling.
- Does not touch the API guards: `OptionalJwtOrDevAuthGuard` keeps rejecting an invalid Bearer instead of downgrading to guest.
- After sign-out, `QueryIdentityReset` (E3) resets identity-scoped queries; no global cache invalidation here.

## Tests

`pnpm --filter api run test:web-e31-gastro-public-rails` (helpers, rejection matrix, retry policy, static guards).
