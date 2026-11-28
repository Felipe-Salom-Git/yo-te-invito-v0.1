import type {
  OfflineSnapshotResponse,
  OfflineValidationSyncResponse,
  ScanResponse,
  ScannerAccountSelfResponse,
  ScannerScanTargetsResponse,
  ScannerEventOccurrencesResponse,
  ScannerEventTicketsResponse,
  ValidateGastroDiscountResponse,
  ValidateActivityCouponResponse,
} from '@yo-te-invito/shared';
import { getScannerSession } from '@/lib/auth/session';
import { ensureFreshScannerToken } from '@/lib/auth/scanner-refresh';

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ??
  process.env.NEXT_PUBLIC_API_BASE_URL ??
  'http://localhost:3001'
).replace(/\/$/, '');

export class ScannerApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = 'ScannerApiError';
  }
}

/**
 * V3.4-E3.2 — Executes scanner API calls with pre-flight token renewal.
 * Read-only `GET`s allow at most 1 reactive 401 retry; `POST` validations/syncs NEVER replay.
 */
async function scannerRequest(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: unknown;
    isRetry?: boolean;
  } = {},
): Promise<Response> {
  const method = options.method ?? 'GET';
  const preflight = await ensureFreshScannerToken({ reason: 'preflight' });
  const activeToken = preflight.token ?? getScannerSession()?.token ?? null;

  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (activeToken) {
    headers.Authorization = `Bearer ${activeToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  if (res.status === 401 && activeToken) {
    if (method === 'GET' && !options.isRetry) {
      const refreshed = await ensureFreshScannerToken({
        reason: 'reactive_401',
        force: true,
      });
      if (refreshed.status === 'refreshed' && refreshed.token && refreshed.token !== activeToken) {
        return scannerRequest(path, { ...options, isRetry: true });
      }
    } else if (method !== 'GET') {
      // Never replay an already-sent validation POST; refresh in background for subsequent scans.
      void ensureFreshScannerToken({ reason: 'reactive_401', force: true });
    }
  }

  return res;
}

export interface OfflineTicket {
  ticketId: string;
  qrPayload: string;
  status: string;
}

export async function fetchScannerAccount(): Promise<ScannerAccountSelfResponse | null> {
  const res = await scannerRequest('/scanner/account');
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) throw new ScannerApiError('Failed to fetch scanner account', res.status);
  return res.json();
}

export async function fetchScanTargets(): Promise<ScannerScanTargetsResponse> {
  const res = await scannerRequest('/scanner/scan-targets');
  if (!res.ok) throw new ScannerApiError('Failed to fetch scan targets', res.status);
  return res.json();
}

export async function fetchEventTicketsOperational(
  eventId: string,
  query?: {
    occurrenceId?: string;
    q?: string;
    status?: string;
    scanned?: 'true' | 'false';
  },
): Promise<ScannerEventTicketsResponse> {
  const params = new URLSearchParams();
  if (query?.occurrenceId) params.set('occurrenceId', query.occurrenceId);
  if (query?.q) params.set('q', query.q);
  if (query?.status) params.set('status', query.status);
  if (query?.scanned) params.set('scanned', query.scanned);
  const qs = params.toString();
  const res = await scannerRequest(
    `/scanner/events/${encodeURIComponent(eventId)}/tickets${qs ? `?${qs}` : ''}`,
  );
  if (!res.ok) throw new ScannerApiError('Failed to fetch event tickets', res.status);
  return res.json();
}

/** @deprecated Use fetchEventSnapshot for offline preload. */
export async function fetchEventTickets(eventId: string): Promise<OfflineTicket[]> {
  const res = await scannerRequest(`/scanner/events/${encodeURIComponent(eventId)}/tickets`);
  if (!res.ok) throw new ScannerApiError('Failed to fetch event tickets', res.status);
  const data = (await res.json()) as { tickets: OfflineTicket[] };
  return data.tickets ?? [];
}

export async function fetchEventSnapshot(eventId: string): Promise<OfflineSnapshotResponse> {
  const res = await scannerRequest(`/scanner/events/${encodeURIComponent(eventId)}/snapshot`);
  if (!res.ok) throw new ScannerApiError('Failed to fetch event snapshot', res.status);
  return res.json();
}

export async function downloadEventTicketsPdf(
  eventId: string,
): Promise<{ blob: Blob; filename: string }> {
  const res = await scannerRequest(
    `/scanner/events/${encodeURIComponent(eventId)}/tickets/export.pdf`,
  );
  if (!res.ok) {
    let message = 'Error al descargar PDF';
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {
      /* ignore */
    }
    throw new ScannerApiError(message, res.status);
  }
  const disposition = res.headers.get('content-disposition') ?? '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? `entradas-${eventId}.pdf`;
  return { blob: await res.blob(), filename };
}

export interface ScanParams {
  eventId: string;
  qrPayload: string;
  deviceId?: string;
  occurrenceId?: string;
}

export type { ScannerEventOccurrence } from '@yo-te-invito/shared';

export async function fetchEventOccurrences(
  eventId: string,
): Promise<ScannerEventOccurrencesResponse> {
  const res = await scannerRequest(`/scanner/events/${encodeURIComponent(eventId)}/occurrences`);
  if (res.status === 403 || res.status === 404) {
    throw new ScannerApiError('Este evento ya no está disponible para escanear.', res.status);
  }
  if (!res.ok) throw new ScannerApiError('No se pudo cargar las fechas del evento', res.status);
  return res.json();
}

export async function scanTicket(params: ScanParams): Promise<ScanResponse> {
  const res = await scannerRequest('/scanner/scan', {
    method: 'POST',
    body: {
      eventId: params.eventId,
      qrPayload: params.qrPayload,
      deviceId: params.deviceId,
      ...(params.occurrenceId ? { occurrenceId: params.occurrenceId } : {}),
    },
  });
  if (!res.ok) throw new ScannerApiError('Scan request failed', res.status);
  return res.json();
}

export async function syncOfflineValidations(body: {
  snapshotVersion: string;
  contentId: string;
  contentType: 'EVENT';
  validations: Array<{
    localId: string;
    qrPayload: string;
    scannedAt: string;
    deviceId?: string;
  }>;
}): Promise<OfflineValidationSyncResponse> {
  const res = await scannerRequest('/scanner/offline-validations/sync', {
    method: 'POST',
    body,
  });
  if (!res.ok) throw new ScannerApiError('Sync request failed', res.status);
  return res.json();
}

export async function validateGastroDiscount(params: {
  qrPayload: string;
  deviceId?: string;
}): Promise<ValidateGastroDiscountResponse> {
  const res = await scannerRequest('/scanner/gastro-discounts/validate', {
    method: 'POST',
    body: {
      qrPayload: params.qrPayload,
      deviceId: params.deviceId,
    },
  });
  if (!res.ok) throw new ScannerApiError('Gastro discount validate request failed', res.status);
  return res.json();
}

export async function validateActivityCoupon(params: {
  qrPayload: string;
  deviceId?: string;
}): Promise<ValidateActivityCouponResponse> {
  const res = await scannerRequest('/scanner/activity-coupons/validate', {
    method: 'POST',
    body: {
      qrPayload: params.qrPayload,
      deviceId: params.deviceId,
    },
  });
  if (!res.ok) throw new ScannerApiError('Activity coupon validate request failed', res.status);
  return res.json();
}
