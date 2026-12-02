/**
 * M4-S3 — Pure view logic of the Marketing contacts UI (labels, URL state). No React, no HTTP.
 * Lógica pura de la vista de contactos: etiquetas y estado en la URL.
 *
 * IMPORTANT: this file only TRANSLATES what the backend decided (`eligible`, `reasons`, `consentStatus`). It contains no
 * eligibility, consent or age rule (D-MKT-32): the rules live in `CommercialEligibilityService`/the batch evaluator.
 */
import {
  contactFiltersSchema,
  contactPagingSchema,
  splitContactQuery,
  type ConsentDisplayStatus,
  type ContactAcquisitionSource,
  type ContactConfirmationState,
  type ContactFilters,
  type ContactPaging,
  type ContactPopulation,
  type EligibilityReason,
} from '@yo-te-invito/shared';

export const CONSENT_STATUS_LABELS: Record<ConsentDisplayStatus, string> = {
  GRANTED: 'Consentimiento otorgado',
  PENDING: 'Consentimiento pendiente',
  REVOKED: 'Consentimiento revocado',
  SUPPRESSED: 'Supresión comercial',
  LEGACY_UNVERIFIED: 'Preferencia heredada sin reconfirmar',
  NONE: 'Sin consentimiento',
};

/** Badge tone per status (Tailwind tokens of the project). */
export const CONSENT_STATUS_TONE: Record<ConsentDisplayStatus, string> = {
  GRANTED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  PENDING: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  REVOKED: 'border-red-500/40 bg-red-500/10 text-red-300',
  SUPPRESSED: 'border-red-500/40 bg-red-500/10 text-red-300',
  LEGACY_UNVERIFIED: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  NONE: 'border-border bg-bg-muted/40 text-text-muted',
};

export const ELIGIBILITY_REASON_LABELS: Record<EligibilityReason, string> = {
  CONTACT_NOT_FOUND: 'Contacto no disponible',
  CONTACT_UNAVAILABLE: 'Contacto eliminado o anonimizado',
  CHANNEL_UNAVAILABLE: 'Canal todavía no disponible',
  IDENTITY_MISSING: 'Sin dato de contacto para el canal',
  IDENTITY_NOT_VERIFIED: 'Identidad no verificada',
  SUPPRESSED: 'Supresión comercial vigente',
  CONSENT_VOIDED_BY_SUPPRESSION: 'Consentimiento anulado por una supresión',
  NO_CONSENT: 'Sin consentimiento',
  CONSENT_PENDING: 'Consentimiento pendiente de confirmar',
  CONSENT_REVOKED: 'Consentimiento revocado',
  LEGACY_UNVERIFIED: 'Preferencia heredada sin reconfirmar (no habilita)',
  LEGACY_OPT_OUT_AFTER_GRANT: 'Baja heredada posterior al consentimiento',
  AGE_UNKNOWN: 'Edad desconocida',
  UNDER_MIN_AGE: 'Menor de 18 años',
  ACCOUNT_INACTIVE: 'Cuenta vinculada inactiva',
  ROLE_EXCLUDED: 'Cuenta interna o técnica excluida',
  STAFF_ACCOUNT: 'Cuenta de staff excluida',
};

export const CHANNEL_LABELS = { EMAIL: 'Email', WHATSAPP: 'WhatsApp' } as const;

/** Known capture channels of the contact history (`ContactInteraction.sourceChannel`). Unknown codes are shown prettified. */
export const SOURCE_LABELS: Record<string, string> = {
  ACCOUNT: 'Cuenta de usuario (vinculación)',
  MARKETING_MANUAL: 'Carga manual (Marketing)',
  MARKETING_IMPORT: 'Importación (Marketing)',
  PUBLIC_SIGNUP: 'Suscripción pública',
  DOI_CONFIRM: 'Confirmación de suscripción (titular)',
};

/** `null` = the contact has no recorded interaction: «Sin dato» (a source is never invented). */
export function sourceLabel(source: string | null | undefined): string {
  if (!source) return 'Sin dato';
  return SOURCE_LABELS[source] ?? source.toLowerCase().replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** M5.3 (D-MKT-73): population of a contact. `null` = neither an account nor an external capture. */
export const POPULATION_LABELS: Record<ContactPopulation, string> = {
  REGISTERED: 'Usuario registrado',
  EXTERNAL: 'Contacto externo',
  CONVERTED: 'Contacto externo convertido en usuario',
};
export const POPULATION_FILTER_OPTIONS: { value: ContactPopulation; label: string }[] = [
  { value: 'REGISTERED', label: 'Usuarios registrados' },
  { value: 'EXTERNAL', label: 'Contactos externos (sin cuenta)' },
  { value: 'CONVERTED', label: 'Externos convertidos en usuarios' },
];

/** M5.3 (D-MKT-74): state of the double opt-in request, read from the request (never from the ledger's «pending»). */
export const CONFIRMATION_LABELS: Record<ContactConfirmationState, string> = {
  NOT_REQUESTED: 'Sin solicitud de confirmación',
  PENDING: 'Confirmación pendiente',
  EXPIRED: 'Solicitud vencida',
  CONFIRMED: 'Confirmado por el titular',
};
export const CONFIRMATION_TONE: Record<ContactConfirmationState, string> = {
  NOT_REQUESTED: 'border-border bg-bg-muted/40 text-text-muted',
  PENDING: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  EXPIRED: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
  CONFIRMED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
};

/** Source declared by the person who captured the contact (an employee's declaration, never a proof of consent). */
export const DECLARED_SOURCE_LABELS: Record<ContactAcquisitionSource, string> = {
  WEB_FORM: 'Formulario web',
  EVENT_REGISTRATION: 'Inscripción a un evento',
  IN_PERSON: 'En persona',
  PARTNER_REFERRAL: 'Recomendación de un aliado',
  PREVIOUS_CUSTOMER: 'Cliente anterior',
  SOCIAL_MEDIA: 'Redes sociales',
  PUBLIC_SIGNUP: 'Suscripción pública',
  OTHER: 'Otra',
};

export function accountLabel(hasAccount: boolean): string {
  return hasAccount ? 'Usuario registrado' : 'Contacto sin cuenta';
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short', timeStyle: 'short' });
}

/** `YYYY-MM-DD` shown as `DD/MM/YYYY` without going through `Date` (no timezone shift of a calendar date). */
export function formatCalendarDate(value: string | null | undefined): string {
  const m = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
}

// ───────────────────────── URL state ─────────────────────────

export interface ContactsViewState {
  filters: ContactFilters;
  paging: ContactPaging;
}

/**
 * Reads the filters and paging from the URL. Invalid or unknown keys are DROPPED (never sent to the server): the URL is user
 * input. Each failed parse removes the offending keys and retries.
 */
export function parseContactsSearchParams(params: URLSearchParams): ContactsViewState {
  const raw: Record<string, unknown> = {};
  params.forEach((value, key) => {
    if (!(key in raw)) raw[key] = value;
  });
  const { filters, paging } = splitContactQuery(raw);
  const clean = (schema: { safeParse: (v: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; keys?: string[] }[] } } }, input: Record<string, unknown>) => {
    let current = { ...input };
    for (let i = 0; i < 6; i++) {
      const r = schema.safeParse(current);
      if (r.success) return current;
      const bad = new Set((r.error?.issues ?? []).flatMap((x) => (x.keys ?? [String(x.path[0] ?? '')])));
      const next = Object.fromEntries(Object.entries(current).filter(([k]) => !bad.has(k)));
      if (Object.keys(next).length === Object.keys(current).length) return {};
      current = next;
    }
    return {};
  };
  return {
    filters: contactFiltersSchema.parse(clean(contactFiltersSchema, filters)),
    paging: contactPagingSchema.parse(clean(contactPagingSchema, paging)),
  };
}

/** Query string of a view state: defaults and empty values are omitted so URLs stay short and shareable. */
export function contactsStateToParams(state: { filters: Partial<ContactFilters>; paging?: Partial<ContactPaging> }): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(state.filters)) if (v !== undefined && v !== '') out.set(k, String(v));
  const p = state.paging ?? {};
  if (p.page && p.page > 1) out.set('page', String(p.page));
  if (p.limit && p.limit !== 25) out.set('limit', String(p.limit));
  if (p.sort && p.sort !== 'createdAt') out.set('sort', p.sort);
  if (p.direction && p.direction !== 'desc') out.set('direction', p.direction);
  if (p.segmentId) out.set('segmentId', p.segmentId);
  return out;
}

/** Plain record for the API call (the repository serializes it). */
export function contactsStateToQuery(state: ContactsViewState): Record<string, string | number | boolean> {
  return Object.fromEntries(contactsStateToParams(state).entries());
}

export function hasActiveFilters(filters: ContactFilters): boolean {
  return Object.values(filters).some((v) => v !== undefined);
}
