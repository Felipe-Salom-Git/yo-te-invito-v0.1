import {
  IMPORT_HARD_MAX_BYTES,
  STAFF_DECLARABLE_SOURCES,
  columnMappingSchema,
  type ColumnMapping,
  type ConfirmationSkipReason,
  type ContactAcquisitionSource,
  type ContactCaptureBasis,
  type ContactDetail,
  type ContactEvidenceKind,
  type ContactImportStatus,
  type EvidenceReviewStatus,
  type ImportCounts,
  type ImportField,
  type ImportIssueCode,
  type ImportPreviewView,
  type ImportSummaryView,
} from '@yo-te-invito/shared';

/**
 * M5.2-S4 — Pure logic of the captation portal (manual capture, imports, evidence, confirmation requests). It only prepares inputs and
 * TRANSLATES what the server decided: it holds no consent, eligibility, deduplication or permission rule (the server authorizes again).
 * Lógica pura del portal de captación; el servidor decide todo.
 */

export const SOURCE_LABELS: Record<ContactAcquisitionSource, string> = {
  WEB_FORM: 'Formulario web',
  EVENT_REGISTRATION: 'Inscripción a un evento',
  IN_PERSON: 'En persona',
  PARTNER_REFERRAL: 'Recomendación de un aliado',
  PREVIOUS_CUSTOMER: 'Cliente anterior',
  SOCIAL_MEDIA: 'Redes sociales',
  PUBLIC_SIGNUP: 'Suscripción pública',
  OTHER: 'Otra fuente',
};
export const DECLARABLE_SOURCE_OPTIONS = STAFF_DECLARABLE_SOURCES.map((value) => ({ value, label: SOURCE_LABELS[value] }));

export const BASIS_LABELS: Record<ContactCaptureBasis, string> = {
  SUBJECT_REQUEST: 'El titular lo solicitó (suscripción pública)',
  PRIOR_REQUEST_EVIDENCED: 'Solicitud previa con evidencia',
  NO_COMMUNICATION_BASIS: 'Sin base para comunicarnos',
};
/** What an employee may declare for an import: «the holder asked» is never offered. */
export const IMPORT_BASIS_OPTIONS = [
  { value: 'NO_COMMUNICATION_BASIS' as const, label: 'Sin base para comunicarnos (solo guardar el contacto)' },
  { value: 'PRIOR_REQUEST_EVIDENCED' as const, label: 'Estas personas pidieron antes recibir comunicaciones y tengo la evidencia' },
];

export const EVIDENCE_KIND_LABELS: Record<ContactEvidenceKind, string> = {
  SIGNUP_FORM_RECORD: 'Registro de un formulario de suscripción',
  EVENT_REGISTRATION_RECORD: 'Registro de inscripción a un evento',
  WRITTEN_REQUEST_RECORD: 'Solicitud escrita del titular',
  IN_PERSON_REQUEST_RECORD: 'Solicitud presencial registrada',
};
export const EVIDENCE_KIND_OPTIONS = (Object.keys(EVIDENCE_KIND_LABELS) as ContactEvidenceKind[]).map((value) => ({ value, label: EVIDENCE_KIND_LABELS[value] }));

export const IMPORT_STATUS_LABELS: Record<ContactImportStatus, string> = {
  PROCESSING: 'En proceso',
  COMPLETED: 'Completa',
  PARTIAL: 'Parcial (con filas sin incorporar)',
  FAILED: 'Interrumpida',
};
export const REVIEW_LABELS: Record<EvidenceReviewStatus, string> = {
  NOT_REQUIRED: 'No requiere evidencia',
  PENDING: 'Evidencia pendiente de revisión',
  APPROVED: 'Evidencia aprobada',
  REJECTED: 'Evidencia rechazada',
};
export const REVIEW_REASON_OPTIONS = [
  { value: 'NOT_VERIFIABLE', label: 'No se puede verificar' },
  { value: 'SCOPE_MISMATCH', label: 'No cubre a estas personas' },
  { value: 'OTHER', label: 'Otro motivo' },
];

export const FIELD_LABELS: Record<ImportField, string> = {
  email: 'Email',
  firstName: 'Nombre',
  lastName: 'Apellido',
  fullName: 'Nombre completo',
  phone: 'Teléfono',
  city: 'Ciudad',
};
export const ISSUE_LABELS: Record<ImportIssueCode, string> = {
  EMAIL_REQUIRED: 'Falta el email',
  EMAIL_INVALID: 'Email no válido',
  PHONE_INVALID: 'Teléfono no válido',
  NAME_TOO_LONG: 'Nombre demasiado largo',
  CITY_TOO_LONG: 'Ciudad demasiado larga',
  FORMULA_LIKE: 'Contenido que parece una fórmula (se rechaza)',
  DUPLICATE_IN_FILE: 'Repetido dentro del archivo',
  SUPPRESSED: 'Contacto con supresión comercial (no se toca)',
  CONTACT_UNAVAILABLE: 'Contacto no disponible (no se reutiliza)',
  DATA_DIFFERS_FROM_VERIFIED: 'Datos distintos de los de una cuenta o identidad verificada (no se modifican)',
  RESTRICTED_CONTACT: 'Contacto de un usuario registrado',
  ROW_ERROR: 'No se pudo procesar la fila',
};
export const SKIP_LABELS: Record<ConfirmationSkipReason, string> = {
  NOT_COVERED: 'No cubierto por la evidencia',
  NO_ACTIVE_EMAIL: 'Sin email activo',
  ALREADY_GRANTED: 'Ya suscripto',
  REVOKED: 'Se dio de baja antes (no se vuelve a pedir)',
  SUPPRESSED: 'Supresión comercial',
  RESTRICTED_ACCOUNT: 'Tiene cuenta (gestiona su consentimiento desde su sesión)',
  UNAVAILABLE: 'No disponible',
  PENDING: 'Ya tiene una solicitud abierta',
  DAILY_LIMIT: 'Límite diario por dirección',
  BUDGET: 'Presupuesto diario agotado',
  ERROR: 'No se pudo enviar',
};

export const COUNT_ROWS: Array<{ key: keyof Omit<ImportCounts, 'totalRows'>; label: string; problem: boolean }> = [
  { key: 'created', label: 'Contactos nuevos', problem: false },
  { key: 'matched', label: 'Contactos existentes', problem: false },
  { key: 'duplicateInFile', label: 'Duplicados dentro del archivo', problem: true },
  { key: 'invalid', label: 'Filas inválidas', problem: true },
  { key: 'conflict', label: 'Conflictos de identidad', problem: true },
  { key: 'suppressed', label: 'Contactos suprimidos', problem: true },
  { key: 'skipped', label: 'Filas omitidas', problem: true },
];

export const importProblemCount = (c: ImportCounts): number => c.duplicateInFile + c.invalid + c.conflict + c.suppressed + c.skipped;

// ---------------------------------------------------------------------------------------------- file and wizard
export type FileProblem = 'NO_FILE' | 'FORMAT' | 'SIZE' | 'EMPTY';

/** Early feedback only (the server decides with the real content and the operator's limits). */
export function precheckFile(file: { name: string; size: number } | null): FileProblem | null {
  if (!file) return 'NO_FILE';
  if (file.size === 0) return 'EMPTY';
  if (!/\.(csv|xlsx)$/i.test(file.name)) return 'FORMAT';
  if (file.size > IMPORT_HARD_MAX_BYTES) return 'SIZE';
  return null;
}
export const FILE_PROBLEM_MESSAGES: Record<FileProblem, string> = {
  NO_FILE: 'Elegí un archivo .csv o .xlsx.',
  FORMAT: 'Solo se aceptan archivos .csv y .xlsx (sin macros).',
  SIZE: 'El archivo es demasiado grande.',
  EMPTY: 'El archivo está vacío.',
};

/** `selection[field]` is a column index as text, or '' for «no usar». Returns the strict mapping or the first problem. */
export function selectionToMapping(selection: Partial<Record<ImportField, string>>): { ok: true; mapping: ColumnMapping } | { ok: false; message: string } {
  const raw: Record<string, number> = {};
  for (const [field, value] of Object.entries(selection)) {
    if (value === undefined || value === '') continue;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0) return { ok: false, message: 'Una columna elegida no es válida.' };
    raw[field] = n;
  }
  if (raw.email === undefined) return { ok: false, message: 'Elegí la columna del email: es obligatoria.' };
  const parsed = columnMappingSchema.safeParse(raw);
  return parsed.success ? { ok: true, mapping: parsed.data } : { ok: false, message: parsed.error.issues[0]?.message ?? 'La asignación de columnas no es válida.' };
}
export const mappingToSelection = (m: Partial<ColumnMapping>): Partial<Record<ImportField, string>> =>
  Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, String(v)]));

export interface EvidenceDraft {
  basis: 'NO_COMMUNICATION_BASIS' | 'PRIOR_REQUEST_EVIDENCED';
  kind: string;
  reference: string;
  date: string;
}
/** Evidence is a STRUCTURED reference (kind, code, date): no free text, no documents, no personal data. */
export function provenanceFromDraft(source: string, e: EvidenceDraft): { ok: true; provenance: Record<string, string> } | { ok: false; message: string } {
  if (!source) return { ok: false, message: 'Elegí la fuente de los contactos.' };
  if (e.basis === 'NO_COMMUNICATION_BASIS') return { ok: true, provenance: { declaredSource: source, captureBasis: e.basis } };
  if (!e.kind) return { ok: false, message: 'Elegí el tipo de evidencia.' };
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(e.reference.trim())) return { ok: false, message: 'La referencia es un código (letras, números . _ : -), sin espacios ni datos personales.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return { ok: false, message: 'Indicá la fecha de la evidencia.' };
  return { ok: true, provenance: { declaredSource: source, captureBasis: e.basis, evidenceKind: e.kind, evidenceRef: e.reference.trim(), evidenceDate: e.date } };
}

/** A preview with problems can still be confirmed, but only after an explicit acknowledgement: it will be PARTIAL. */
export function confirmGate(preview: ImportPreviewView | null): { canConfirm: boolean; needsAcknowledgement: boolean; reason: string | null } {
  if (!preview || preview.stage !== 'PREVIEW' || !preview.counts) return { canConfirm: false, needsAcknowledgement: false, reason: 'Primero revisá la vista previa.' };
  if (preview.counts.created + preview.counts.matched === 0) return { canConfirm: false, needsAcknowledgement: false, reason: 'No hay filas para incorporar.' };
  return { canConfirm: true, needsAcknowledgement: !preview.clean, reason: null };
}

export function importHeadline(s: Pick<ImportSummaryView, 'status' | 'counts' | 'complete'>): string {
  if (s.status === 'PROCESSING') return 'La importación está en proceso.';
  if (s.status === 'FAILED') return 'La importación se interrumpió. Podés reanudarla volviendo a confirmar el mismo archivo con las mismas opciones.';
  if (s.complete) return 'Importación completa: todas las filas se incorporaron o ya existían.';
  return `Importación parcial: ${importProblemCount(s.counts)} fila(s) no se incorporaron. No es una importación completa.`;
}

// ---------------------------------------------------------------------------------------------- contacts
/** UI hint only: the server refuses the correction of a contact of a registered user or with a verified identity. */
export function canOfferCorrection(detail: Pick<ContactDetail, 'hasAccount' | 'identities'>): boolean {
  return !detail.hasAccount && detail.identities.every((i) => !i.verified);
}

/** A key per SUBMISSION (not per click): a double click or a retry is the same operation for the server. */
export function newSubmissionKey(random: () => string = () => globalThis.crypto.randomUUID()): string {
  return random().replace(/[^A-Za-z0-9]/g, '').padEnd(16, '0').slice(0, 48);
}

export function captationErrorMessage(err: unknown, fallback = 'No se pudo completar la operación.'): string {
  const body = (err as { body?: unknown } | null)?.body;
  const message = body && typeof body === 'object' ? (body as Record<string, unknown>).message : null;
  return typeof message === 'string' && message.length > 0 && message.length < 240 ? message : fallback;
}

export const MANUAL_OUTCOME_MESSAGES: Record<string, string> = {
  CREATED: 'Contacto creado. Todavía no puede recibir comunicaciones: necesita que su titular confirme su suscripción.',
  MATCHED: 'Ese email ya existía: no se duplicó. Solo se completaron los datos que faltaban.',
  MATCHED_RESTRICTED: 'Ese email pertenece a un usuario registrado o verificado: sus datos no se modifican.',
  SKIPPED_SUPPRESSED: 'Ese contacto tiene una supresión comercial. No se modificó.',
  SKIPPED_UNAVAILABLE: 'Ese contacto no está disponible y no se reutiliza.',
};
