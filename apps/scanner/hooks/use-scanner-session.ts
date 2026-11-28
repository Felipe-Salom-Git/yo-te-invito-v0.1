'use client';

import { useCallback, useEffect, useState } from 'react';
import { logoutScannerServer } from '@/lib/api/auth';
import {
  clearScannerSession,
  getScannerSession,
  setScannerSession,
  subscribeScannerSession,
  type ScannerSession,
} from '@/lib/auth/session';

export function useScannerSession() {
  const [session, setSessionState] = useState<ScannerSession | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setSessionState(getScannerSession());
    setHydrated(true);
    return subscribeScannerSession(() => {
      setSessionState(getScannerSession());
    });
  }, []);

  const saveSession = useCallback((next: ScannerSession) => {
    setScannerSession(next);
    setSessionState(next);
  }, []);

  const logout = useCallback(() => {
    void logoutScannerServer().finally(() => {
      clearScannerSession();
      setSessionState(null);
    });
  }, []);

  return { session, hydrated, saveSession, logout };
}
