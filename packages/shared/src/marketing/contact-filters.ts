import { z } from 'zod';
import { CONSENT_CHANNELS } from '../consent/consent-contract';
import { parseCalendarDate } from '../contacts/calendar-date';
import { CONTACT_ACQUISITION_SOURCES } from '../contacts/external-contacts';

/**
 * M4-S2 (D-MKT-32, D-MKT-36, D-MKT-37) — Contract of the contact filters shared by the list, the recipients view, the saved
 * segments and the statistics. Strict: unknown keys are rejected. The tenant NEVER travels in a filter.
 */

export const MARKETING_CONTACTS_MAX_PAGE_SIZE = 50;
/** Maximum number of candidates evaluated in memory for a complex filter (D-MKT-36). Beyond it the calculation is NOT completed. */
export const MARKETING_CANDIDATE_LIMIT = 5000;
/** `page × limit` can never exceed this: to see more, narrow the filters (anti-extraction). */
export const MARKETING_MAX_RESULT_DEPTH = 5000;

export const CONSENT_DISPLAY_STATUSES = ['GRANTED', 'PENDING', 'REVOKED', 'SUPPRESSED', 'LEGACY_UNVERIFIED', 'NONE'] as const;
export type ConsentDisplayStatus = (typeof CONSENT_DISPLAY_STATUSES)[number];

export const CONTACT_ACCOUNT_FILTERS = ['REGISTERED', 'NO_ACCOUNT'] as const;
/**
 * M5.3 (D-MKT-72/73) — Population of the base: REGISTERED (linked account), EXTERNAL (no account and at least one external capture) and
 * CONVERTED (account created AFTER an external capture). Absent = everybody. It is a segmentation criterion, never a rule of eligibility.
 */
export const CONTACT_POPULATION_FILTERS = ['REGISTERED', 'EXTERNAL', 'CONVERTED'] as const;
export type ContactPopulation = (typeof CONTACT_POPULATION_FILTERS)[number];
/**
 * M5.3 (D-MKT-74) — State of the double opt-in confirmation, read from the REQUEST table (status + expiry), never from the ledger's
 * «pending» (which survives an expired request). PENDING = a live request; EXPIRED = requests that lapsed with no live or confirmed one.
 */
export const CONTACT_CONFIRMATION_FILTERS = ['NOT_REQUESTED', 'PENDING', 'EXPIRED', 'CONFIRMED'] as const;
export type ContactConfirmationState = (typeof CONTACT_CONFIRMATION_FILTERS)[number];
export const CONTACT_VERIFICATION_FILTERS = ['VERIFIED', 'UNVERIFIED'] as const;
export const CONTACT_SORT_FIELDS = ['createdAt', 'fullName', 'birthDate'] as const;
export type ContactSortField = (typeof CONTACT_SORT_FIELDS)[number];

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
const calendarDate = z.string().refine((v) => parseCalendarDate(v) !== null, 'Fecha inválida (AAAA-MM-DD)');
/** Query-string booleans arrive as text. */
const queryBoolean = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean());
const queryInt = (min: number, max: number) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v), z.number().int().min(min).max(max));

/** Search term of an email: at least 3 characters, compared exactly or as a prefix of the normalized stored email. */
export const emailSearchSchema = trimmed(3, 254)
  .transform((v) => v.toLowerCase())
  .refine((v) => !/\s/.test(v), 'Sin espacios');
/** Search term of a phone: digits and a leading `+` only; compared as a prefix of the stored E.164 number. */
export const phoneSearchSchema = trimmed(4, 24)
  .transform((v) => v.replace(/[\s().-]/g, ''))
  .refine((v) => /^\+?\d{4,20}$/.test(v), 'Solo dígitos y +')
  .transform((v) => (v.startsWith('+') ? v : `+${v}`));

export const contactFiltersSchema = z
  .object({
    name: trimmed(2, 80).optional(),
    city: trimmed(2, 80).optional(),
    email: emailSearchSchema.optional(),
    phone: phoneSearchSchema.optional(),
    ageMin: queryInt(0, 120).optional(),
    ageMax: queryInt(0, 120).optional(),
    birthMonth: queryInt(1, 12).optional(),
    upcomingBirthdayDays: queryInt(1, 90).optional(),
    createdFrom: calendarDate.optional(),
    createdTo: calendarDate.optional(),
    lastInteractionFrom: calendarDate.optional(),
    lastInteractionTo: calendarDate.optional(),
    source: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_]{1,64}$/)
      .optional(),
    account: z.enum(CONTACT_ACCOUNT_FILTERS).optional(),
    population: z.enum(CONTACT_POPULATION_FILTERS).optional(),
    declaredSource: z.enum(CONTACT_ACQUISITION_SOURCES).optional(),
    confirmation: z.enum(CONTACT_CONFIRMATION_FILTERS).optional(),
    verification: z.enum(CONTACT_VERIFICATION_FILTERS).optional(),
    consentChannel: z.enum(CONSENT_CHANNELS).optional(),
    consentStatus: z.enum(CONSENT_DISPLAY_STATUSES).optional(),
    eligibleEmail: queryBoolean.optional(),
    eligibleWhatsapp: queryBoolean.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.ageMin !== undefined && v.ageMax !== undefined && v.ageMin > v.ageMax) {
      ctx.addIssue({ code: 'custom', path: ['ageMin'], message: 'ageMin > ageMax' });
    }
    if (v.createdFrom && v.createdTo && v.createdFrom > v.createdTo) {
      ctx.addIssue({ code: 'custom', path: ['createdFrom'], message: 'Rango inválido' });
    }
    if (v.lastInteractionFrom && v.lastInteractionTo && v.lastInteractionFrom > v.lastInteractionTo) {
      ctx.addIssue({ code: 'custom', path: ['lastInteractionFrom'], message: 'Rango inválido' });
    }
    // M5.3: contradictory combinations are rejected instead of silently returning nobody.
    const hasAccount = v.population === 'REGISTERED' || v.population === 'CONVERTED';
    if ((hasAccount && v.account === 'NO_ACCOUNT') || (v.population === 'EXTERNAL' && v.account === 'REGISTERED')) {
      ctx.addIssue({ code: 'custom', path: ['population'], message: 'population contradice account' });
    }
    if (v.consentStatus !== undefined && v.consentChannel === undefined) {
      // The consent status filter always names its channel explicitly (no silent default).
      ctx.addIssue({ code: 'custom', path: ['consentChannel'], message: 'consentChannel requerido con consentStatus' });
    }
  });
export type ContactFilters = z.infer<typeof contactFiltersSchema>;

export const contactPagingSchema = z
  .object({
    page: queryInt(1, 100).default(1),
    limit: queryInt(1, MARKETING_CONTACTS_MAX_PAGE_SIZE).default(25),
    sort: z.enum(CONTACT_SORT_FIELDS).default('createdAt'),
    direction: z.enum(['asc', 'desc']).default('desc'),
    segmentId: z.string().min(1).max(64).optional(),
  })
  .strict()
  .refine((v) => v.page * v.limit <= MARKETING_MAX_RESULT_DEPTH, { path: ["page"], message: "Profundidad máxima superada: acotá con filtros" });
export type ContactPaging = z.infer<typeof contactPagingSchema>;

const PAGING_KEYS = new Set(['page', 'limit', 'sort', 'direction', 'segmentId']);

/** Splits a flat query string into filters and paging; each half is then parsed by its own STRICT schema. */
export function splitContactQuery(raw: Record<string, unknown>): { filters: Record<string, unknown>; paging: Record<string, unknown> } {
  const filters: Record<string, unknown> = {};
  const paging: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) (PAGING_KEYS.has(k) ? paging : filters)[k] = v;
  return { filters, paging };
}

/** Filters that need the per-contact evaluation in memory (candidate path). The others run entirely in SQL. */
export function requiresCandidateEvaluation(f: ContactFilters): boolean {
  return (
    f.birthMonth !== undefined ||
    f.upcomingBirthdayDays !== undefined ||
    f.lastInteractionFrom !== undefined ||
    f.lastInteractionTo !== undefined ||
    f.source !== undefined ||
    f.population === 'CONVERTED' ||
    f.consentStatus !== undefined ||
    f.eligibleEmail !== undefined ||
    f.eligibleWhatsapp !== undefined
  );
}

/** Names (never values) of the active filters: the only filter information that may reach the audit log. */
export function activeFilterKeys(f: ContactFilters): string[] {
  return Object.entries(f)
    .filter(([, v]) => v !== undefined)
    .map(([k]) => k)
    .sort();
}
