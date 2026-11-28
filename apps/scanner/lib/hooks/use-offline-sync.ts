'use client';

import { useEffect, useCallback, useState } from 'react';
import { syncOfflineValidations } from '@/lib/api/scanner';
import { ensureFreshScannerToken } from '@/lib/auth/scanner-refresh';
import {
  getPendingQueuedScans,
  getSnapshotMeta,
  updateQueuedScan,
  getConflictQueuedScans,
  type QueuedScan,
} from '@/lib/db/offline-scanner';

export type SyncSummary = {
  synced: number;
  conflicts: number;
  errors: number;
} | null;

function mapSyncCode(code: string): QueuedScan['syncStatus'] {
  if (code === 'synced') return 'synced';
  if (
    code === 'already_used' ||
    code === 'conflict' ||
    code === 'revoked' ||
    code === 'transferred'
  ) {
    return 'conflict';
  }
  return 'error';
}

export function useOfflineSync() {
  const [syncing, setSyncing] = useState(false);
  const [lastSummary, setLastSummary] = useState<SyncSummary>(null);

  const sync = useCallback(async (): Promise<SyncSummary | null> => {
    if (!navigator.onLine || syncing) return null;

    const pending = await getPendingQueuedScans();
    if (pending.length === 0) return null;

    const eventId = pending[0]!.eventId;
    const meta = await getSnapshotMeta(eventId);
    if (!meta) return null;

    setSyncing(true);
    try {
      // V3.4-E3.2 Condition #3: on reconnect, ensure fresh Bearer BEFORE syncing queued scans;
      // if session is unrecoverable, keep `pending` scans safely intact in IndexedDB!
      const tokenState = await ensureFreshScannerToken({ reason: 'reconnect_sync' });
      if (tokenState.status === 'unrecoverable' || !tokenState.token) {
        return null;
      }

      const response = await syncOfflineValidations({
        snapshotVersion: meta.version,
        contentId: eventId,
        contentType: 'EVENT',
        validations: pending.map((p) => ({
          localId: p.localId,
          qrPayload: p.qrPayload,
          scannedAt: new Date(p.scannedAt).toISOString(),
          deviceId: p.deviceId,
        })),
      });

      for (const r of response.results) {
        const item = pending.find((p) => p.localId === r.localId);
        if (!item) continue;
        const status = mapSyncCode(r.code);
        await updateQueuedScan(item.id, {
          syncStatus: status,
          syncCode: r.code,
          syncMessage: r.message,
          ticketId: r.ticketId,
        });
      }

      setLastSummary(response.summary);
      return response.summary;
    } catch {
      return null;
    } finally {
      setSyncing(false);
    }
  }, [syncing]);

  useEffect(() => {
    const onOnline = () => void sync();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [sync]);

  return { sync, syncing, lastSummary, getConflictQueuedScans, getPendingQueuedScans };
}
