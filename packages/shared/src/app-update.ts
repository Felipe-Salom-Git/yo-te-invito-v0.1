import { z } from 'zod';

/**
 * V3.4-E3 — New-version detection shared by web and scanner (framework-free).
 * Detección de nueva versión compartida por web y scanner.
 *
 * Each build gets an id at build time (`APP_BUILD_ID` or git sha + timestamp). The client keeps the id it
 * was built with and asks `GET /api/app-version` (never cached) for the id currently deployed.
 * A different id means a new deploy: the UI offers "Actualizar"; it never reloads by itself.
 */
export const APP_VERSION_PATH = '/api/app-version';
/** Periodic check while the tab is visible. */
export const APP_UPDATE_CHECK_INTERVAL_MS = 10 * 60_000;
/** Minimum gap between two checks (tab focus, reconnect, interval). */
export const APP_UPDATE_MIN_RECHECK_MS = 60_000;
/** First check after load, so it never competes with the page's own requests. */
export const APP_UPDATE_INITIAL_DELAY_MS = 5_000;

export const appVersionResponseSchema = z.object({ buildId: z.string().trim().min(1).max(128) });
export type AppVersionResponse = z.infer<typeof appVersionResponseSchema>;

export function normalizeBuildId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 128 ? trimmed : null;
}

export function isNewBuildAvailable(currentBuildId: string | null | undefined, serverBuildId: string | null | undefined): boolean {
  const current = normalizeBuildId(currentBuildId);
  const server = normalizeBuildId(serverBuildId);
  return current !== null && server !== null && current !== server;
}

/** Cache-busting query on top of `no-store`, for proxies that ignore response headers. */
export function buildAppVersionUrl(nowMs: number): string {
  return `${APP_VERSION_PATH}?t=${Math.max(0, Math.floor(nowMs)).toString(36)}`;
}

export function parseAppVersionResponse(body: unknown): string | null {
  const parsed = appVersionResponseSchema.safeParse(body);
  return parsed.success ? parsed.data.buildId : null;
}

/** Storage keys per app: dismissal shared by tabs (localStorage), reload bookkeeping per tab (sessionStorage). */
export function appUpdateStorageKeys(prefix: string) {
  return {
    dismissed: `${prefix}:update:dismissed`,
    pendingTarget: `${prefix}:update:pending`,
    failed: `${prefix}:update:failed`,
  } as const;
}

export type PendingAppUpdate = { from: string; target: string };

export function serializePendingAppUpdate(pending: PendingAppUpdate): string {
  return JSON.stringify({ from: pending.from, target: pending.target });
}

export function parsePendingAppUpdate(raw: string | null | undefined): PendingAppUpdate | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { from?: unknown; target?: unknown };
    const from = normalizeBuildId(value?.from);
    const target = normalizeBuildId(value?.target);
    return from && target ? { from, target } : null;
  } catch {
    return null;
  }
}

export type AppUpdateReloadOutcome = 'none' | 'applied' | 'failed';

/**
 * After clicking "Actualizar" we store `{ from, target }` and reload. On the next load, still on `from`
 * means the reload did not reach the new build (stale HTML cache): `failed`, show a hint, never reload again.
 * Any other build (target or an even newer deploy) counts as applied.
 */
export function resolveAppUpdateReloadOutcome(
  currentBuildId: string,
  pending: PendingAppUpdate | null,
): AppUpdateReloadOutcome {
  if (!pending) return 'none';
  return normalizeBuildId(currentBuildId) === pending.from ? 'failed' : 'applied';
}

export type AppUpdatePrompt =
  | { kind: 'hidden' }
  | { kind: 'available'; buildId: string }
  | { kind: 'failed'; buildId: string };

export function resolveAppUpdatePrompt(input: {
  currentBuildId: string;
  serverBuildId: string | null | undefined;
  dismissedBuildId?: string | null;
  failedBuildId?: string | null;
}): AppUpdatePrompt {
  const server = normalizeBuildId(input.serverBuildId);
  if (!server || !isNewBuildAvailable(input.currentBuildId, server)) return { kind: 'hidden' };
  if (normalizeBuildId(input.failedBuildId) === server) return { kind: 'failed', buildId: server };
  if (normalizeBuildId(input.dismissedBuildId) === server) return { kind: 'hidden' };
  return { kind: 'available', buildId: server };
}

export type AppUpdateWatcherDeps = {
  currentBuildId: string;
  fetchServerBuildId: () => Promise<string | null>;
  onNewBuild: (serverBuildId: string) => void;
  isVisible: () => boolean;
  isOnline: () => boolean;
  now?: () => number;
  minRecheckMs?: number;
};

/**
 * Rate-limited checker: one request in flight, at most one per `minRecheckMs`, only while visible and online.
 * Errors are swallowed (a failed check just waits for the next trigger).
 */
export function createAppUpdateWatcher(deps: AppUpdateWatcherDeps) {
  const now = deps.now ?? Date.now;
  const minRecheckMs = deps.minRecheckMs ?? APP_UPDATE_MIN_RECHECK_MS;
  let lastCheckAt = Number.NEGATIVE_INFINITY;
  let inFlight = false;
  let stopped = false;

  async function check(): Promise<void> {
    if (stopped || inFlight || !deps.isVisible() || !deps.isOnline()) return;
    const startedAt = now();
    if (startedAt - lastCheckAt < minRecheckMs) return;
    lastCheckAt = startedAt;
    inFlight = true;
    try {
      const serverBuildId = normalizeBuildId(await deps.fetchServerBuildId());
      if (!stopped && serverBuildId && isNewBuildAvailable(deps.currentBuildId, serverBuildId)) {
        deps.onNewBuild(serverBuildId);
      }
    } catch {
      // Next trigger retries.
    } finally {
      inFlight = false;
    }
  }

  return {
    check,
    stop() {
      stopped = true;
    },
  };
}
