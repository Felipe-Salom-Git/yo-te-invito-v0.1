import { z } from 'zod';
import { MARKETING_CAMPAIGN_OBJECTIVES, type MarketingCampaignObjective } from '../contacts/external-contacts';
import { segmentFiltersSchema } from '../marketing/segment-contract';
import { MARKETING_PUBLICATION_TYPES, campaignDraftBlocksSchema, campaignSendableBlocksSchema, type FrozenContent, type PublicationSnapshot } from './blocks';
import { DEFAULT_CAMPAIGN_TIMEZONE, MARKETING_CAMPAIGN_STATUSES, MARKETING_RECIPIENT_STATUSES, type MarketingCampaignStatus, type MarketingRecipientStatus } from './lifecycle';

/**
 * M5-S3 — HTTP contracts of the Marketing campaigns API (strict bodies: the tenant, the owner, the role, the status and every
 * timestamp of the lifecycle are decided by the SERVER, never by the client). Contratos HTTP estrictos de campañas.
 */
const name = z.string().trim().min(1).max(120);
const subject = z.string().trim().min(1).max(200).refine((v) => !/[\u0000-\u001F\u007F]/.test(v), 'El asunto no admite saltos de línea ni caracteres de control');
const preheader = z.string().trim().max(200).refine((v) => !/[\u0000-\u001F\u007F]/.test(v), 'Sin caracteres de control');
const id = z.string().trim().min(1).max(64);
const emailAddress = z.string().trim().toLowerCase().max(254).email();

const isIanaZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
export const timezoneSchema = z.string().trim().min(3).max(64).refine(isIanaZone, 'Zona horaria IANA inválida');

/** Audience of a campaign: a SAVED segment (used, never modified) or ad-hoc filters. Never both. */
export const campaignAudienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('SEGMENT'), segmentId: id }).strict(),
  z.object({ kind: z.literal('FILTERS'), filters: segmentFiltersSchema }).strict(),
]);
export type CampaignAudience = z.infer<typeof campaignAudienceSchema>;

export const createCampaignBodySchema = z
  .object({
    name,
    subject: subject.optional(),
    preheader: preheader.optional(),
    senderId: id.optional(),
    blocks: campaignDraftBlocksSchema.optional(),
    templateId: id.optional(),
    audience: campaignAudienceSchema.optional(),
    timezone: timezoneSchema.optional(),
    /** M5.2 (D-MKT-63): commercial objective; omitted = unclassified. Does not invalidate a confirmation. */
    objective: z.enum(MARKETING_CAMPAIGN_OBJECTIVES).optional(),
  })
  .strict();
export type CreateCampaignBody = z.infer<typeof createCampaignBodySchema>;

export const updateCampaignBodySchema = z
  .object({
    name: name.optional(),
    subject: subject.optional(),
    preheader: preheader.nullable().optional(),
    senderId: id.nullable().optional(),
    blocks: campaignDraftBlocksSchema.optional(),
    audience: campaignAudienceSchema.nullable().optional(),
    timezone: timezoneSchema.optional(),
    objective: z.enum(MARKETING_CAMPAIGN_OBJECTIVES).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nada que actualizar');
export type UpdateCampaignBody = z.infer<typeof updateCampaignBodySchema>;

/** Used by the server at confirmation: the content must be complete. */
export const confirmableContentSchema = z.object({ subject, preheader: preheader.nullable(), blocks: campaignSendableBlocksSchema });

/**
 * Explicit confirmation of the person who starts or schedules the campaign (D-MKT-40). `expectedUpdatedAt` is the version the
 * person SAW in the summary: if the campaign changed meanwhile the confirmation is rejected (they must review the new summary).
 */
export const confirmCampaignBodySchema = z
  .object({
    mode: z.enum(['NOW', 'AT']),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
    timezone: timezoneSchema.optional(),
    expectedUpdatedAt: z.string().datetime({ offset: true }),
    acknowledge: z.literal(true),
  })
  .strict()
  .refine((v) => (v.mode === 'AT') === (v.scheduledAt !== undefined), 'scheduledAt es obligatorio solo con mode AT');
export type ConfirmCampaignBody = z.infer<typeof confirmCampaignBodySchema>;

export const confirmationPreviewQuerySchema = z
  .object({ mode: z.enum(['NOW', 'AT']).default('NOW'), scheduledAt: z.string().datetime({ offset: true }).optional(), timezone: timezoneSchema.optional() })
  .strict();
export type ConfirmationPreviewQuery = z.infer<typeof confirmationPreviewQuerySchema>;

export const CANCEL_REASONS = ['CHANGED_MIND', 'CONTENT_ERROR', 'AUDIENCE_ERROR', 'OPERATIONAL', 'SECURITY', 'OTHER'] as const;
export const cancelCampaignBodySchema = z.object({ reason: z.enum(CANCEL_REASONS).default('OTHER') }).strict();
export type CancelCampaignBody = z.infer<typeof cancelCampaignBodySchema>;

export const RESEND_MAX_PER_REQUEST = 50;
export const RESEND_MAX_PER_RECIPIENT = 2;
/** Resends of one campaign are limited to this share of its recipients (and at least this many). */
export const RESEND_MAX_CAMPAIGN_SHARE = 0.1;
export const RESEND_MIN_CAMPAIGN_ALLOWANCE = 10;
export const resendBodySchema = z
  .object({
    recipientIds: z.array(id).min(1).max(RESEND_MAX_PER_REQUEST).refine((v) => new Set(v).size === v.length, 'Destinatarios repetidos'),
    requestKey: z.string().trim().regex(/^[A-Za-z0-9_-]{16,64}$/),
    acknowledgeDuplicates: z.literal(true),
  })
  .strict();
export type ResendBody = z.infer<typeof resendBodySchema>;

export const campaignListQuerySchema = z
  .object({
    status: z.enum(MARKETING_CAMPAIGN_STATUSES).optional(),
    /** `NONE` = unclassified campaigns. */
    objective: z.enum([...MARKETING_CAMPAIGN_OBJECTIVES, 'NONE']).optional(),
    /** Name / subject contains (case-insensitive). */
    q: z.string().trim().min(1).max(80).optional(),
    /** `mine` = only the caller's campaigns (default: the whole team, D-MKT-39). */
    owner: z.enum(['mine', 'all']).default('all'),
    scheduledFrom: z.string().datetime({ offset: true }).optional(),
    scheduledTo: z.string().datetime({ offset: true }).optional(),
    createdFrom: z.string().datetime({ offset: true }).optional(),
    createdTo: z.string().datetime({ offset: true }).optional(),
    sort: z.enum(['createdAt', 'updatedAt', 'scheduledAt', 'name']).default('createdAt'),
    direction: z.enum(['asc', 'desc']).default('desc'),
    page: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(200).default(1)),
    limit: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(50).default(20)),
  })
  .strict();
export type CampaignListQuery = z.infer<typeof campaignListQuerySchema>;

export const recipientListQuerySchema = z
  .object({
    status: z.enum(MARKETING_RECIPIENT_STATUSES).optional(),
    page: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(200).default(1)),
    limit: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(50).default(20)),
  })
  .strict();

// --- templates ---
export const createTemplateBodySchema = z.object({ name, defaultSubject: subject, blocks: campaignSendableBlocksSchema }).strict();
export type CreateTemplateBody = z.infer<typeof createTemplateBodySchema>;
export const updateTemplateBodySchema = z
  .object({ name: name.optional(), defaultSubject: subject.optional(), blocks: campaignSendableBlocksSchema.optional() })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nada que actualizar');
export type UpdateTemplateBody = z.infer<typeof updateTemplateBodySchema>;

// --- senders (ADMIN) ---
export const createSenderBodySchema = z.object({ name, fromName: name, fromAddress: emailAddress, replyTo: emailAddress.optional() }).strict();
export type CreateSenderBody = z.infer<typeof createSenderBodySchema>;
export const updateSenderBodySchema = z
  .object({ name: name.optional(), fromName: name.optional(), replyTo: emailAddress.nullable().optional(), status: z.enum(['ACTIVE', 'DISABLED']).optional() })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nada que actualizar');
export type UpdateSenderBody = z.infer<typeof updateSenderBodySchema>;

export const publicationSearchQuerySchema = z
  .object({ contentType: z.enum(MARKETING_PUBLICATION_TYPES), q: z.string().trim().max(80).optional() })
  .strict();

/** Card of ONE public content item of the tenant (the same snapshot that is frozen at confirmation). */
export const publicationSnapshotQuerySchema = z.object({ contentType: z.enum(MARKETING_PUBLICATION_TYPES), contentId: id }).strict();

// --- M5.1 (D-MKT-48): additive reads for the visual portal ---
export const CAMPAIGN_CALENDAR_MAX_DAYS = 62;
export const CAMPAIGN_CALENDAR_MAX_ITEMS = 500;
export const campaignCalendarQuerySchema = z
  .object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }) })
  .strict()
  .refine((v) => new Date(v.to).getTime() > new Date(v.from).getTime(), 'to debe ser posterior a from')
  .refine((v) => new Date(v.to).getTime() - new Date(v.from).getTime() <= CAMPAIGN_CALENDAR_MAX_DAYS * 86_400_000, `Rango máximo de ${CAMPAIGN_CALENDAR_MAX_DAYS} días`);
export type CampaignCalendarQuery = z.infer<typeof campaignCalendarQuerySchema>;

/** Only REAL dates of the lifecycle: a draft has none (it never gets an invented date). */
export interface CampaignCalendarItem {
  id: string;
  name: string;
  status: MarketingCampaignStatus;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  timezone: string;
  mine: boolean;
  createdByName: string | null;
  /** M5.3: commercial objective; `null` = unclassified (never inferred). */
  objective: MarketingCampaignObjective | null;
}
export interface CampaignCalendarResponse {
  items: CampaignCalendarItem[];
  /** true when there were more campaigns than the cap: the view must say the month is incomplete. */
  truncated: boolean;
}

/** Operational state WITHOUT secrets: a boolean and a generic reason; never the budget, the lists or the variables. */
export interface CampaignCapabilities {
  role: 'MARKETING' | 'ADMIN';
  canWrite: boolean;
  sendingAvailable: boolean;
  unavailableReason: 'DISABLED_BY_CONFIGURATION' | null;
  maxRecipients: number;
  defaultTimezone: string;
}

export const audienceEstimateBodySchema = z.object({ audience: campaignAudienceSchema }).strict();
export type AudienceEstimateBody = z.infer<typeof audienceEstimateBodySchema>;
export interface AudienceEstimateResponse {
  matching: number;
  eligible: number;
  excluded: number;
  /** Counts per reason; null when it could not be computed (never a partial table). */
  excludedReasons: Record<string, number> | null;
  limit: number;
}

export const PREVIEW_VIEWPORTS = ['desktop', 'mobile'] as const;
const previewViewport = z.enum(PREVIEW_VIEWPORTS).default('desktop');
export const campaignPreviewBodySchema = z.union([
  z.object({ campaignId: id, viewport: previewViewport }).strict(),
  z.object({ subject: subject.optional(), preheader: preheader.nullable().optional(), blocks: campaignDraftBlocksSchema, viewport: previewViewport }).strict(),
]);
export type CampaignPreviewBody = z.infer<typeof campaignPreviewBodySchema>;
export interface CampaignPreviewResponse {
  subject: string;
  html: string;
  text: string;
  viewport: 'desktop' | 'mobile';
  /** Non-blocking notes (e.g. a publication that is not available now, a link host that is not allowed). */
  warnings: string[];
}

export interface TemplateVersionView {
  version: number;
  defaultSubject: string;
  blockCount: number;
  blocks: unknown[];
  contentHashShort: string;
  createdAt: string;
  current: boolean;
}
export type { PublicationSnapshot };

// --- views (no personal data beyond masked hints) ---
export interface CampaignSummaryView {
  id: string;
  name: string;
  status: MarketingCampaignStatus;
  subject: string;
  senderId: string | null;
  scheduledAt: string | null;
  timezone: string;
  createdByName: string | null;
  /** true when the caller is the owner (can edit/confirm/cancel). */
  mine: boolean;
  confirmedAt: string | null;
  confirmedByName: string | null;
  startedAt: string | null;
  completedAt: string | null;
  archivedAt: string | null;
  blockedReason: string | null;
  objective: MarketingCampaignObjective | null;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignDetailView extends CampaignSummaryView {
  preheader: string | null;
  blocks: unknown[];
  audience: CampaignAudience | null;
  templateId: string | null;
  frozen: { contentHash: string; filtersHash: string; content: FrozenContent; segmentRef: unknown; sender: unknown } | null;
  counts: { matching: number | null; eligible: number | null; excluded: number | null; excludedReasons: Record<string, number> | null };
}

export interface ConfirmationSummary {
  subject: string;
  sender: { name: string; fromName: string; fromAddress: string } | null;
  audience: { kind: 'SEGMENT' | 'FILTERS'; segmentName: string | null; filterKeys: string[] };
  mode: 'NOW' | 'AT';
  scheduledAt: string | null;
  timezone: string;
  estimatedMatching: number | null;
  estimatedEligible: number | null;
  estimatedExcluded: number | null;
  excludedReasons: Record<string, number> | null;
  publications: Array<{ title: string; typeLabel: string; available: boolean }>;
  warnings: string[];
  /** The version the confirmation must quote. */
  expectedUpdatedAt: string;
}

export interface CampaignMetrics {
  expected: number | null;
  eligible: number | null;
  excluded: number | null;
  pending: number;
  processed: number;
  smtpAccepted: number;
  failed: number;
  uncertain: number;
  skipped: number;
  cancelled: number;
  retries: number;
  unsubscribed: number;
  /** SMTP acceptance is NOT inbox delivery: there are no opens, clicks or deliverability metrics (M7). */
  note: 'SMTP_ACCEPTED_IS_NOT_DELIVERY';
}

export const DEFAULT_TIMEZONE = DEFAULT_CAMPAIGN_TIMEZONE;
export type { MarketingRecipientStatus };

// --- response shapes consumed by the portal (mirror the API views; the server stays the authority) ---
export interface CampaignListResponse {
  items: CampaignSummaryView[];
  page: number;
  limit: number;
  total: number;
}
export interface MarketingTemplateView {
  id: string;
  name: string;
  status: 'ACTIVE' | 'ARCHIVED';
  version: number;
  defaultSubject: string;
  blocks: unknown[];
  mine: boolean;
  createdByName: string | null;
  updatedAt: string;
}
export interface MarketingSenderView {
  id: string;
  name: string;
  fromName: string;
  fromAddress: string;
  replyTo: string | null;
  status: 'ACTIVE' | 'DISABLED';
  authorizedByServer: boolean;
}
export interface PublicationPickerItem {
  id: string;
  title: string;
  benefit: string | null;
}
export interface CampaignRecipientRow {
  id: string;
  /** Masked e-mail (never the full address). */
  target: string;
  status: MarketingRecipientStatus;
  skipReason: string | null;
  failureCode: string | null;
  lastResult: string | null;
  attempts: number;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  sentAt: string | null;
  resendCount: number;
  unsubscribed: boolean;
}
export interface CampaignRecipientsResponse {
  items: CampaignRecipientRow[];
  page: number;
  limit: number;
  total: number;
}
export interface CampaignResendResult {
  requested: number;
  queued: number;
  replayed: boolean;
  rejected: Array<{ recipientId: string; reason: string }>;
  warning: 'POSSIBLE_DUPLICATES';
}
