import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ContactCorrectionBody,
  IdentityChangeBody,
  ImportConfirmOptions,
  ImportReviewBody,
  ImportValidateOptions,
  ManualContactBody,
  RequestConfirmationsBody,
} from '@yo-te-invito/shared';
import { useRepositories } from '@/repositories/context';
import { marketingKeys } from '@/lib/query/keys';

type Query = Record<string, string | number | boolean | undefined>;
const keyOf = (q: Query) => JSON.stringify(Object.entries(q).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
/** No retries (a 4xx/429 must not be repeated: the limiters are server side) and no refetch on focus. */
const READ = { retry: false, refetchOnWindowFocus: false } as const;

/**
 * M5.2-S4 — Hooks of the captation portal. Every key carries the user id (no cross-account cache); mutations never retry (an upload or a
 * request already sent is never replayed automatically).
 */
export function useImportsList(userId: string, query: Query) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.imports(userId, keyOf(query)), queryFn: () => repos.marketing.captation.listImports(query), placeholderData: keepPreviousData, staleTime: 15_000, ...READ });
}

export function useImportDetail(userId: string, id: string) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.importDetail(userId, id), queryFn: () => repos.marketing.captation.getImport(id), staleTime: 10_000, ...READ });
}

export function useConfirmationSummary(userId: string, importId: string, enabled: boolean) {
  const repos = useRepositories();
  return useQuery({ queryKey: marketingKeys.confirmationSummary(userId, importId), queryFn: () => repos.marketing.captation.confirmationSummary(importId), enabled, staleTime: 10_000, ...READ });
}

export function useCaptationMutations(userId: string) {
  const repos = useRepositories();
  const qc = useQueryClient();
  const touchImports = () => qc.invalidateQueries({ queryKey: marketingKeys.importsAll(userId) });
  return {
    createContact: useMutation({
      mutationFn: (body: ManualContactBody) => repos.marketing.captation.createContact(body),
      retry: false,
      onSuccess: () => qc.invalidateQueries({ queryKey: [...marketingKeys.all, 'contacts', userId] }),
    }),
    correctContact: useMutation({
      mutationFn: (v: { contactId: string; body: ContactCorrectionBody }) => repos.marketing.captation.correctContact(v.contactId, v.body),
      retry: false,
      onSuccess: (_r, v) => {
        void qc.invalidateQueries({ queryKey: marketingKeys.contact(userId, v.contactId) });
        void qc.invalidateQueries({ queryKey: [...marketingKeys.all, 'contacts', userId] });
      },
    }),
    changeIdentity: useMutation({
      mutationFn: (v: { contactId: string; body: IdentityChangeBody }) => repos.marketing.captation.changeIdentity(v.contactId, v.body),
      retry: false,
      onSuccess: (_r, v) => {
        void qc.invalidateQueries({ queryKey: marketingKeys.contact(userId, v.contactId) });
        void qc.invalidateQueries({ queryKey: [...marketingKeys.all, 'contacts', userId] });
      },
    }),
    validateImport: useMutation({ mutationFn: (v: { file: File; options: ImportValidateOptions }) => repos.marketing.captation.validateImport(v.file, v.options), retry: false }),
    confirmImport: useMutation({
      mutationFn: (v: { file: File; options: ImportConfirmOptions }) => repos.marketing.captation.confirmImport(v.file, v.options),
      retry: false,
      onSettled: () => {
        void touchImports();
        void qc.invalidateQueries({ queryKey: [...marketingKeys.all, 'contacts', userId] });
      },
    }),
    reviewImport: useMutation({
      mutationFn: (v: { id: string; body: ImportReviewBody }) => repos.marketing.captation.reviewImport(v.id, v.body),
      retry: false,
      onSuccess: () => void touchImports(),
    }),
    requestConfirmations: useMutation({
      mutationFn: (body: RequestConfirmationsBody) => repos.marketing.captation.requestConfirmations(body),
      retry: false,
      onSuccess: () => void touchImports(),
    }),
  };
}
