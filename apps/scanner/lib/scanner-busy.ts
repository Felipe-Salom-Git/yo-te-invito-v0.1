'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * V3.4-E3 — "Scanner busy" signal (camera open, validation in flight, result on screen, offline sync).
 * The update banner never reloads while any source reports busy.
 * Señal de scanner ocupado: nunca se actualiza en medio de una validación.
 */
const busySources = new Set<symbol>();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function subscribeScannerBusy(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function isScannerBusy(): boolean {
  return busySources.size > 0;
}

export function useReportScannerBusy(busy: boolean): void {
  useEffect(() => {
    if (!busy) return;
    const token = Symbol('scanner-busy');
    busySources.add(token);
    emit();
    return () => {
      busySources.delete(token);
      emit();
    };
  }, [busy]);
}

export function useScannerBusy(): boolean {
  return useSyncExternalStore(subscribeScannerBusy, isScannerBusy, () => false);
}
