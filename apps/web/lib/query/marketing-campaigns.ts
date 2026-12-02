import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AudienceEstimateBody,
  CampaignPreviewBody,
  CancelCampaignBody,
  ConfirmCampaignBody,
  CreateCampaignBody,
  CreateSenderBody,
  CreateTemplateBody,
  MarketingPublicationType,
  ResendBody,
  UpdateCampaignBody,
  UpdateSenderBody,
  UpdateTemplateBody,
} from '@yo-te-invito/shared';
import { useRepositories } from '@/repositories/context';
import { marketingKeys } from '@/lib/query/keys';

/**
 * M5.1 — Hooks of the Marketing campaigns portal (D-MKT-48). Every key carries the user id (no cross-account cache) and none of
 * the reads retries (a 4xx/429 must not be repeated: the limiters are server side). Mutations never retry.
 * Hooks del portal de campañas; claves por usuario; sin reintentos.
 */
type Query = Record<string, string | number | boolean | undefined>;
const keyOf = (q: Query) => JSON.stringify(Object.entries(q).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
const READ = { retry: false, refetchOnWindowFocus: false } as const;

/** Operational state (booleans only): is real sending available by configuration? */
export function useCampaignCapabilities(userId: string) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.capabilities(userId), queryFn: () => repos.marketing.campaigns.capabilities(), staleTime: 60_000, ...READ });
}

export function useCampaignList(userId: string, query: Query) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.campaigns(userId, keyOf(query)),
    queryFn: () => repos.marketing.campaigns.list(query),
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    ...READ,
  });
}

export function useCampaign(userId: string, id: string) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.campaign(userId, id), queryFn: () => repos.marketing.campaigns.get(id), staleTime: 10_000, ...READ });
}

export function useCampaignMetrics(userId: string, id: string, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.campaignMetrics(userId, id), queryFn: () => repos.marketing.campaigns.metrics(id), enabled, staleTime: 10_000, ...READ });
}

export function useCampaignRecipients(userId: string, id: string, query: Query, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.campaignRecipients(userId, id, keyOf(query)),
    queryFn: () => repos.marketing.campaigns.recipients(id, query),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 10_000,
    ...READ,
  });
}

export function useCampaignCalendar(userId: string, range: { from: string; to: string }) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.calendar(userId, `${range.from}|${range.to}`),
    queryFn: () => repos.marketing.campaigns.calendar(range),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    ...READ,
  });
}

/** Counts (matching / eligible / excluded) of an audience, computed on demand by the same services as the confirmation. */
export function useAudienceEstimate() {
  const repos = useRepositories();
  return useMutation({ mutationFn: (body: AudienceEstimateBody) => repos.marketing.campaigns.audienceEstimate(body), retry: false });
}

/** HTML of the e-mail rendered by THE SERVER (single renderer). Nothing is sent or stored. */
export function useCampaignPreview() {
  const repos = useRepositories();
  return useMutation({ mutationFn: (body: CampaignPreviewBody) => repos.marketing.campaigns.preview(body), retry: false });
}

export function useConfirmationPreview(userId: string, id: string, query: { mode: 'NOW' | 'AT'; scheduledAt?: string; timezone?: string }, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: [...marketingKeys.campaign(userId, id), 'confirmation-preview', keyOf(query)],
    queryFn: () => repos.marketing.campaigns.confirmationPreview(id, query),
    enabled,
    staleTime: 0,
    gcTime: 0,
    ...READ,
  });
}

export function useCampaignMutations(userId: string) {
  const repos = useRepositories();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: marketingKeys.campaignsAll(userId) });
  const c = repos.marketing.campaigns;
  return {
    create: useMutation({ mutationFn: (body: CreateCampaignBody) => c.create(body), onSuccess: refresh, retry: false }),
    update: useMutation({ mutationFn: (v: { id: string; body: UpdateCampaignBody }) => c.update(v.id, v.body), onSuccess: refresh, retry: false }),
    duplicate: useMutation({ mutationFn: (id: string) => c.duplicate(id), onSuccess: refresh, retry: false }),
    reopen: useMutation({ mutationFn: (id: string) => c.reopen(id), onSuccess: refresh, retry: false }),
    archive: useMutation({ mutationFn: (id: string) => c.archive(id), onSuccess: refresh, retry: false }),
    confirm: useMutation({ mutationFn: (v: { id: string; body: ConfirmCampaignBody }) => c.confirm(v.id, v.body), onSuccess: refresh, retry: false }),
    cancel: useMutation({ mutationFn: (v: { id: string; body: CancelCampaignBody }) => c.cancel(v.id, v.body), onSuccess: refresh, retry: false }),
    stop: useMutation({ mutationFn: (v: { id: string; body: CancelCampaignBody }) => c.stop(v.id, v.body), onSuccess: refresh, retry: false }),
    resend: useMutation({ mutationFn: (v: { id: string; body: ResendBody }) => c.resend(v.id, v.body), onSuccess: refresh, retry: false }),
  };
}

export function useMarketingTemplates(userId: string) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.templatesAll(userId), queryFn: () => repos.marketing.templates.list(), staleTime: 30_000, ...READ });
}

export function useTemplateVersions(userId: string, id: string, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.templateVersions(userId, id), queryFn: () => repos.marketing.templates.versions(id), enabled, staleTime: 30_000, ...READ });
}

export function useTemplateMutations(userId: string) {
  const repos = useRepositories();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: marketingKeys.templatesAll(userId) });
  const t = repos.marketing.templates;
  return {
    create: useMutation({ mutationFn: (body: CreateTemplateBody) => t.create(body), onSuccess: refresh, retry: false }),
    update: useMutation({ mutationFn: (v: { id: string; body: UpdateTemplateBody }) => t.update(v.id, v.body), onSuccess: refresh, retry: false }),
    archive: useMutation({ mutationFn: (id: string) => t.archive(id), onSuccess: refresh, retry: false }),
  };
}

export function useMarketingSenders(userId: string) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.senders(userId), queryFn: () => repos.marketing.senders.list(), staleTime: 60_000, ...READ });
}

export function usePublicationSearch(userId: string, contentType: MarketingPublicationType, q: string, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({
    queryKey: marketingKeys.publications(userId, contentType, q),
    queryFn: () => repos.marketing.publications.search({ contentType, q: q.trim() || undefined }),
    enabled,
    staleTime: 30_000,
    ...READ,
  });
}

/** Card of ONE public item (what the recipient would see), resolved by the server. A failure means «not available now». */
export function usePublicationSnapshot(userId: string, contentType: MarketingPublicationType, contentId: string) {
  const repos = useRepositories();
  return useQuery({
    queryKey: [...marketingKeys.publications(userId, contentType, `snapshot:${contentId}`)],
    queryFn: () => repos.marketing.publications.snapshot({ contentType, contentId }),
    staleTime: 60_000,
    ...READ,
  });
}

/** Authorised senders (ADMIN manages; the server only accepts addresses of its own list). */
export function useSenderMutations(userId: string) {
  const repos = useRepositories();
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: marketingKeys.senders(userId) });
  const s = repos.marketing.senders;
  return {
    create: useMutation({ mutationFn: (body: CreateSenderBody) => s.create(body), onSuccess: refresh, retry: false }),
    update: useMutation({ mutationFn: (v: { id: string; body: UpdateSenderBody }) => s.update(v.id, v.body), onSuccess: refresh, retry: false }),
  };
}
