/**
 * M5.2-S2 — Contracts of external contacts: manual capture, controlled correction, imports (CSV/XLSX), provenance and evidence
 * (D-MKT-55…63). Strict bodies: tenant, actor, role and every status are decided by the SERVER. Contratos estrictos de contactos
 * externos; nada de esto concede consentimiento (D-MKT-21, D-MKT-58).
 */
import { z } from 'zod';

// --- provenance (mirrors the Prisma enums) ---
export const CONTACT_ACQUISITION_SOURCES = ['WEB_FORM', 'EVENT_REGISTRATION', 'IN_PERSON', 'PARTNER_REFERRAL', 'PREVIOUS_CUSTOMER', 'SOCIAL_MEDIA', 'PUBLIC_SIGNUP', 'OTHER'] as const;
export type ContactAcquisitionSource = (typeof CONTACT_ACQUISITION_SOURCES)[number];
/** Sources an employee may declare (PUBLIC_SIGNUP is set only by the public page). */
export const STAFF_DECLARABLE_SOURCES = CONTACT_ACQUISITION_SOURCES.filter((s) => s !== 'PUBLIC_SIGNUP') as readonly Exclude<ContactAcquisitionSource, 'PUBLIC_SIGNUP'>[];

export const CONTACT_CAPTURE_BASES = ['SUBJECT_REQUEST', 'PRIOR_REQUEST_EVIDENCED', 'NO_COMMUNICATION_BASIS'] as const;
export type ContactCaptureBasis = (typeof CONTACT_CAPTURE_BASES)[number];
/** An import may only claim these: «the holder asked» (SUBJECT_REQUEST) is set only by the public page (D-MKT-58). */
export const IMPORT_CAPTURE_BASES = ['PRIOR_REQUEST_EVIDENCED', 'NO_COMMUNICATION_BASIS'] as const;

export const CONTACT_EVIDENCE_KINDS = ['SIGNUP_FORM_RECORD', 'EVENT_REGISTRATION_RECORD', 'WRITTEN_REQUEST_RECORD', 'IN_PERSON_REQUEST_RECORD'] as const;
export type ContactEvidenceKind = (typeof CONTACT_EVIDENCE_KINDS)[number];

export const CONTACT_IMPORT_FORMATS = ['CSV', 'XLSX'] as const;
export type ContactImportFormat = (typeof CONTACT_IMPORT_FORMATS)[number];
export const CONTACT_IMPORT_STATUSES = ['PROCESSING', 'COMPLETED', 'PARTIAL', 'FAILED'] as const;
export type ContactImportStatus = (typeof CONTACT_IMPORT_STATUSES)[number];
export const EVIDENCE_REVIEW_STATUSES = ['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED'] as const;
export type EvidenceReviewStatus = (typeof EVIDENCE_REVIEW_STATUSES)[number];

export const MARKETING_CAMPAIGN_OBJECTIVES = ['CAPTACION', 'FIDELIZACION', 'REACTIVACION', 'PROMOCION', 'INSTITUCIONAL', 'PERSONALIZADA'] as const;
export type MarketingCampaignObjective = (typeof MARKETING_CAMPAIGN_OBJECTIVES)[number];

/** Channels / kinds of the capture service added by M5.2 (text in the database; regex-validated, no migration). */
export const EXTERNAL_CAPTURE_CHANNELS = ['MARKETING_MANUAL', 'MARKETING_IMPORT', 'PUBLIC_SIGNUP'] as const;
export const EXTERNAL_CAPTURE_KINDS = ['MARKETING_MANUAL_CAPTURE', 'MARKETING_IMPORT_CAPTURE', 'MARKETING_CORRECTION', 'PUBLIC_SIGNUP_CAPTURE'] as const;

// --- limits (defaults; ONLY the technical operator can change them, never MARKETING; D-MKT-57) ---
export const IMPORT_DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_DEFAULT_MAX_ROWS = 2000;
export const IMPORT_DEFAULT_PER_HOUR_USER = 5;
export const IMPORT_DEFAULT_TENANT_ROWS_PER_DAY = 10_000;
/** Hard ceilings the operator cannot exceed (also enforced by the database CHECK on `totalRows`). */
export const IMPORT_HARD_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_HARD_MAX_ROWS = 10_000;
export const IMPORT_FORMAT_VERSION = 1;
export const IMPORT_MAX_ISSUES = 500;

// --- import columns ---
export const IMPORT_FIELDS = ['email', 'firstName', 'lastName', 'fullName', 'phone', 'city'] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];
export const IMPORT_TEMPLATE_HEADERS = ['email', 'nombre', 'apellido', 'telefono', 'ciudad'] as const;
/** Spanish / English header aliases used to SUGGEST a mapping (the person confirms it). */
export const IMPORT_HEADER_ALIASES: Readonly<Record<ImportField, readonly string[]>> = {
  email: ['email', 'e-mail', 'correo', 'mail', 'correo electronico', 'correo electrónico'],
  firstName: ['nombre', 'nombres', 'first name', 'firstname', 'name'],
  lastName: ['apellido', 'apellidos', 'last name', 'lastname', 'surname'],
  fullName: ['nombre completo', 'full name', 'fullname'],
  phone: ['telefono', 'teléfono', 'celular', 'phone', 'tel', 'movil', 'móvil'],
  city: ['ciudad', 'city', 'localidad'],
};

export type ImportIssueCode =
  | 'EMAIL_REQUIRED'
  | 'EMAIL_INVALID'
  | 'PHONE_INVALID'
  | 'NAME_TOO_LONG'
  | 'CITY_TOO_LONG'
  | 'FORMULA_LIKE'
  | 'DUPLICATE_IN_FILE'
  | 'SUPPRESSED'
  | 'CONTACT_UNAVAILABLE'
  | 'DATA_DIFFERS_FROM_VERIFIED'
  | 'RESTRICTED_CONTACT'
  | 'ROW_ERROR';

export interface ImportIssue {
  /** 1-based row number in the file (the header is row 1). */
  row: number;
  field: ImportField | null;
  code: ImportIssueCode;
}

export const IMPORT_ERROR_CODES = [
  'FORMAT_NOT_ALLOWED',
  'FILE_REQUIRED',
  'FILE_TOO_LARGE',
  'FILE_EMPTY',
  'FILE_MALFORMED',
  'FILE_UNSAFE',
  'ROW_LIMIT_EXCEEDED',
  'NO_ROWS',
  'MAPPING_INVALID',
  'OPTIONS_INVALID',
  'EVIDENCE_REQUIRED',
  'IMPORT_NOT_FOUND',
  'IMPORT_IN_PROGRESS',
  'IMPORT_NOT_REVIEWABLE',
  'IMPORT_ALREADY_REVIEWED',
  'FORBIDDEN_ROLE',
  'CONTACT_NOT_FOUND',
  'CONTACT_NOT_EDITABLE',
  'IDENTITY_NOT_EDITABLE',
  'IDENTITY_IN_USE',
  'IDENTITY_PREVIOUSLY_USED',
  'NOTHING_TO_UPDATE',
  'LIMIT_REACHED',
  'LIMITER_UNAVAILABLE',
  'INVALID_INPUT',
] as const;
export type ExternalContactErrorCode = (typeof IMPORT_ERROR_CODES)[number];

const codeRef = /^[A-Za-z0-9._:-]{1,64}$/;
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD');
const submissionKey = z.string().trim().regex(/^[A-Za-z0-9_-]{16,64}$/, 'Clave de envío inválida');
const text = (max: number) => z.string().trim().max(max);

/** Mapping: field → zero-based column index. `email` is mandatory; names come from `fullName` OR `firstName`/`lastName`. */
export const columnMappingSchema = z
  .object({
    email: z.number().int().min(0).max(200),
    firstName: z.number().int().min(0).max(200).optional(),
    lastName: z.number().int().min(0).max(200).optional(),
    fullName: z.number().int().min(0).max(200).optional(),
    phone: z.number().int().min(0).max(200).optional(),
    city: z.number().int().min(0).max(200).optional(),
  })
  .strict()
  .refine((m) => !(m.fullName !== undefined && (m.firstName !== undefined || m.lastName !== undefined)), 'Usá nombre completo o nombre y apellido, no ambos')
  .refine((m) => {
    const cols = Object.values(m).filter((v): v is number => typeof v === 'number');
    return new Set(cols).size === cols.length;
  }, 'Una columna no puede asignarse a dos campos');
export type ColumnMapping = z.infer<typeof columnMappingSchema>;

/** Declared provenance of an IMPORT. Evidence is a STRUCTURED reference (kind + code + date): no documents, no personal data. */
export const importProvenanceSchema = z
  .object({
    declaredSource: z.enum(STAFF_DECLARABLE_SOURCES as unknown as [string, ...string[]]),
    captureBasis: z.enum(IMPORT_CAPTURE_BASES),
    evidenceKind: z.enum(CONTACT_EVIDENCE_KINDS).optional(),
    evidenceRef: z.string().trim().regex(codeRef, 'Referencia inválida (letras, números . _ : -)').optional(),
    evidenceDate: calendarDate.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const withEvidence = v.captureBasis === 'PRIOR_REQUEST_EVIDENCED';
    const has = v.evidenceKind !== undefined && v.evidenceRef !== undefined && v.evidenceDate !== undefined;
    const none = v.evidenceKind === undefined && v.evidenceRef === undefined && v.evidenceDate === undefined;
    if (withEvidence && !has) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['evidenceKind'], message: 'EVIDENCE_REQUIRED' });
    if (!withEvidence && !none) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['evidenceKind'], message: 'EVIDENCE_NOT_ALLOWED' });
  });
export type ImportProvenance = z.infer<typeof importProvenanceSchema>;

/** Options of `validate`: without a mapping the server answers with the headers and a SUGGESTED mapping. */
export const importValidateOptionsSchema = z
  .object({
    mapping: columnMappingSchema.optional(),
    provenance: importProvenanceSchema.optional(),
  })
  .strict();
export type ImportValidateOptions = z.infer<typeof importValidateOptionsSchema>;

/** Options of `confirm`: the file is sent AGAIN; everything the person saw in the preview is re-sent and re-validated. */
export const importConfirmOptionsSchema = z.object({ mapping: columnMappingSchema, provenance: importProvenanceSchema }).strict();
export type ImportConfirmOptions = z.infer<typeof importConfirmOptionsSchema>;

/** Manual creation. `submissionKey` is generated by the form per submission; the server binds it to the actor. */
export const manualContactBodySchema = z
  .object({
    submissionKey,
    email: text(320).min(3),
    firstName: text(100).optional(),
    lastName: text(100).optional(),
    phone: text(60).optional(),
    city: text(120).optional(),
    declaredSource: z.enum(STAFF_DECLARABLE_SOURCES as unknown as [string, ...string[]]),
    /** Optional structured reference to where the contact came from (a code, never free text or personal data). */
    sourceReference: z.string().trim().regex(codeRef).optional(),
  })
  .strict();
export type ManualContactBody = z.infer<typeof manualContactBodySchema>;

/** Controlled correction: only name and city, and only while those fields are not confirmed by the holder or an account. */
export const contactCorrectionBodySchema = z
  .object({
    submissionKey,
    firstName: text(100).optional(),
    lastName: text(100).optional(),
    fullName: text(200).optional(),
    city: z.union([text(120), z.null()]).optional(),
  })
  .strict()
  .refine((v) => !(v.fullName !== undefined && (v.firstName !== undefined || v.lastName !== undefined)), 'Usá nombre completo o nombre y apellido, no ambos')
  .refine((v) => v.fullName !== undefined || v.firstName !== undefined || v.lastName !== undefined || v.city !== undefined, 'Nada que actualizar');
export type ContactCorrectionBody = z.infer<typeof contactCorrectionBodySchema>;

/** Controlled identity change (email or phone not verified and without consent history). The old identity is RETIRED, never edited. */
export const identityChangeBodySchema = z
  .object({
    submissionKey,
    identityId: z.string().trim().min(1).max(64),
    newValue: text(320).min(3),
  })
  .strict();
export type IdentityChangeBody = z.infer<typeof identityChangeBodySchema>;

export const importReviewBodySchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    reasonCode: z.string().trim().regex(/^[A-Z][A-Z0-9_]{1,39}$/).optional(),
  })
  .strict()
  .refine((v) => v.decision === 'REJECTED' || v.reasonCode === undefined, 'El motivo solo aplica al rechazo');
export type ImportReviewBody = z.infer<typeof importReviewBodySchema>;

export const importListQuerySchema = z
  .object({
    status: z.enum(CONTACT_IMPORT_STATUSES).optional(),
    review: z.enum(EVIDENCE_REVIEW_STATUSES).optional(),
    owner: z.enum(['mine', 'all']).default('all'),
    page: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(200).default(1)),
    limit: z.preprocess((v) => (typeof v === 'string' ? Number(v) : v), z.number().int().min(1).max(50).default(20)),
  })
  .strict();
export type ImportListQuery = z.infer<typeof importListQuerySchema>;

// --- views ---
export interface ImportCounts {
  totalRows: number;
  created: number;
  matched: number;
  duplicateInFile: number;
  invalid: number;
  conflict: number;
  suppressed: number;
  skipped: number;
}

export interface ImportPreviewView {
  /** `NEEDS_MAPPING` when the file was read but no mapping was given yet (headers + suggestion only). */
  stage: 'NEEDS_MAPPING' | 'PREVIEW';
  format: ContactImportFormat;
  totalRows: number;
  /** Column labels (sanitized); a label that looks like data is replaced by `Columna N`. */
  headers: string[];
  suggestedMapping: Partial<ColumnMapping>;
  counts: ImportCounts | null;
  issues: ImportIssue[];
  issuesTruncated: boolean;
  /** `true` only when the preview has no invalid, conflicting, suppressed or unavailable rows. */
  clean: boolean;
}

export interface ImportSummaryView {
  id: string;
  status: ContactImportStatus;
  format: ContactImportFormat;
  declaredSource: ContactAcquisitionSource;
  captureBasis: ContactCaptureBasis;
  evidenceKind: ContactEvidenceKind | null;
  evidenceReviewStatus: EvidenceReviewStatus;
  counts: ImportCounts;
  processedRows: number;
  createdByName: string | null;
  mine: boolean;
  startedAt: string;
  finishedAt: string | null;
  /** A PARTIAL import is never presented as fully successful. */
  complete: boolean;
}

export interface ImportDetailView extends ImportSummaryView {
  /** Only the owner and ADMIN see row-level codes; never values. */
  issues: ImportIssue[] | null;
  evidenceRef: string | null;
  evidenceDate: string | null;
  reviewedAt: string | null;
}

export interface ExternalContactResult {
  contactId: string | null;
  outcome: 'CREATED' | 'MATCHED' | 'MATCHED_RESTRICTED' | 'SKIPPED_SUPPRESSED' | 'SKIPPED_UNAVAILABLE';
  replayed: boolean;
  appliedFields: string[];
  ignoredFields: string[];
}
