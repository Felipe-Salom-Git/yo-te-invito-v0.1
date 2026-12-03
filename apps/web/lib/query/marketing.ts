import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AnalyticsCategory, AnalyticsQuery, CreateSegmentBody, UpdateSegmentBody } from '@yo-te-invito/shared';
import { useRepositories } from '@/repositories/context';
import { marketingKeys } from '@/lib/query/keys';

/**
 * Server-verified identity of the Marketing-area account (`GET /marketing/me`, guarded by `MarketingGuard`).
 * This is the authorization authority for the portal UI: no retries (a 401/403 must not be repeated) and a
 * refetch on window focus so a suspension/revocation is noticed when the tab comes back.
 * Identidad verificada por el servidor; sin reintentos y con refetch al volver a la pestaña.
 */
export function useMarketingMe(userId: string | undefined, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.me(userId ?? 'anonymous'),
    queryFn: () => repos.marketing.me(),
    enabled: enabled && Boolean(userId),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

/**
 * M4 — READ-ONLY contacts list. The query key carries the user id so cached personal data is never shown to another account
 * on the same browser. No retries (a 4xx/429 must not be repeated) and no refetch on focus (each read is rate limited).
 * Clave por usuario; sin reintentos ni refetch al enfocar.
 */
export function useMarketingContacts(userId: string, query: Record<string, string | number | boolean | undefined>) {
  const repos = useRepositories();
  const key = JSON.stringify(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)));
  return useQuery({
    queryKey: marketingKeys.contacts(userId, key),
    queryFn: () => repos.marketing.contacts.list(query),
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 15_000,
    refetchOnWindowFocus: false,
  });
}

/** Full record of ONE contact. Every open is audited by the server, so it is never refetched automatically. */
export function useMarketingContact(userId: string, contactId: string) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.contact(userId, contactId),
    queryFn: () => repos.marketing.contacts.detail(contactId),
    retry: false,
    staleTime: 60_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

export function useMarketingContactHistory(userId: string, contactId: string, page: number, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: [...marketingKeys.contact(userId, contactId), history, page] as const,
    queryFn: () => repos.marketing.contacts.history(contactId, { page, limit: 20 }),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

// ───────────────────────────── M4-S4: dashboard, recipients, segments ─────────────────────────────

/** M5.3 captation indicators; keyed by user and period. Not refetched on focus (rate limited endpoint). */
export function useCaptationStats(userId: string, days: number) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.captationStats(userId, days),
    queryFn: () => repos.marketing.contacts.captationStats({ days }),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

/** Real indicators (computed by the server from stored data). Not refetched on focus: the endpoint is rate limited. */
export function useMarketingStats(userId: string) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.stats(userId),
    queryFn: () => repos.marketing.contacts.stats(),
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

/**
 * Eligible recipients: each read is audited and charged to a per-user quota, so it is NEVER refetched automatically, kept only
 * briefly in memory and keyed by user. / Cada lectura se audita y consume cuota: sin refetch automático.
 */
export function useMarketingRecipients(userId: string, query: Record<string, string | number | boolean | undefined>, enabled: boolean) {
  const repos = useRepositories();
  const key = JSON.stringify(Object.entries(query).sort(([a], [b]) => a.localeCompare(b)));
  return useQuery({
    queryKey: marketingKeys.recipients(userId, key),
    queryFn: () => repos.marketing.contacts.recipients(query),
    enabled,
    retry: false,
    staleTime: 5 * 60_000,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  });
}

export function useMarketingSegments(userId: string) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.segments(userId),
    queryFn: () => repos.marketing.segments.list(),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

/** Counts of ONE segment, computed on demand (dynamic: they are never stored). */
export function useSegmentPreview(userId: string, segmentId: string, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.segmentPreview(userId, segmentId),
    queryFn: () => repos.marketing.segments.preview(segmentId),
    enabled,
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
}

export function useSegmentMutations(userId: string) {
  const repos = useRepositories();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: marketingKeys.segments(userId) });
  return {
    create: useMutation({ mutationFn: (body: CreateSegmentBody) => repos.marketing.segments.create(body), onSuccess: refresh }),
    update: useMutation({
      mutationFn: (v: { id: string; body: UpdateSegmentBody }) => repos.marketing.segments.update(v.id, v.body),
      onSuccess: (_d, v) => {
        void qc.invalidateQueries({ queryKey: marketingKeys.segmentPreview(userId, v.id) });
        return refresh();
      },
    }),
    remove: useMutation({ mutationFn: (id: string) => repos.marketing.segments.remove(id), onSuccess: refresh }),
  };
}

/**
 * M7 — Analytics of one category and period (read-only aggregates). Keyed by user, category and period; no retries (the limiter is
 * server side) and no refetch on focus; the previous data is kept while a new period loads so the page does not flash empty.
 */
export function useMarketingAnalytics(userId: string, category: AnalyticsCategory, query: AnalyticsQuery, enabled = true) {
  const repos = useRepositories();
  const queryKey = JSON.stringify(Object.entries(query).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
  return useQuery({
    queryKey: marketingKeys.analytics(userId, category, queryKey),
    queryFn: () => repos.marketing.analytics.read(category, query),
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}
