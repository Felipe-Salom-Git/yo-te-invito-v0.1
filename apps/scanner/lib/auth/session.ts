import type { AuthLoginResponse } from '@yo-te-invito/shared';

const LS_TOKEN = 'scanner:token';
const LS_USER = 'scanner:user';
const SS_AUTH_NOTICE = 'scanner:auth_notice';

export type ScannerSessionUser = AuthLoginResponse['user'];

export type ScannerSession = {
  token: string;
  user: ScannerSessionUser;
};

const sessionListeners = new Set<() => void>();

function notifySessionListeners(): void {
  for (const listener of sessionListeners) {
    listener();
  }
}

export function subscribeScannerSession(listener: () => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

/**
 * Reads `{ token, user }` from localStorage.
 * SECURITY INVARIANT: `refreshToken` is NEVER stored here (kept in HttpOnly `yti_scanner_rt`).
 */
export function getScannerSession(): ScannerSession | null {
  if (typeof window === 'undefined') return null;
  const token = localStorage.getItem(LS_TOKEN);
  const raw = localStorage.getItem(LS_USER);
  if (!token || !raw) return null;
  try {
    const user = JSON.parse(raw) as ScannerSessionUser;
    return { token, user };
  } catch {
    return null;
  }
}

export function setScannerSession(session: ScannerSession): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(LS_TOKEN, session.token);
  localStorage.setItem(LS_USER, JSON.stringify(session.user));
  sessionStorage.removeItem(SS_AUTH_NOTICE);
  notifySessionListeners();
}

/** Clears ONLY auth credentials — NEVER touches IndexedDB `ScannerOfflineDB` (`queued_scans`). */
export function clearScannerSession(notice?: string): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(LS_TOKEN);
  localStorage.removeItem(LS_USER);
  if (notice) {
    sessionStorage.setItem(SS_AUTH_NOTICE, notice);
  }
  notifySessionListeners();
}

export function consumeScannerAuthNotice(): string | null {
  if (typeof window === 'undefined') return null;
  const msg = sessionStorage.getItem(SS_AUTH_NOTICE);
  if (msg) {
    sessionStorage.removeItem(SS_AUTH_NOTICE);
  }
  return msg;
}

export function getAuthHeaders(): HeadersInit {
  const session = getScannerSession();
  if (session?.token) {
    return { Authorization: `Bearer ${session.token}` };
  }
  return {};
}
