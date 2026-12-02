import { z } from 'zod';
import { contactFiltersSchema } from './contact-filters';

/**
 * M4-S4 (D-MKT-33) — Saved segments: shared inside the tenant and DYNAMIC. Only the filters are stored; counts are computed
 * on demand. The tenant, the owner and the role never come from the body.
 */
export const SEGMENT_FILTERS_VERSION = 1;
export const MARKETING_SEGMENTS_MAX_PER_TENANT = 200;

const segmentName = z.string().trim().min(1).max(120);
const segmentDescription = z.string().trim().max(500);

/** Stored filters are strict and NON-EMPTY: an empty segment would silently mean «everybody». */
export const segmentFiltersSchema = contactFiltersSchema
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'El segmento necesita al menos un filtro')
  // A segment describes a CRITERION, not a person: direct identifiers (email, phone) would become personal data shared with the team.
  .refine((v) => v.email === undefined && v.phone === undefined, 'Un segmento no puede guardar emails ni teléfonos');

export const createSegmentBodySchema = z
  .object({ name: segmentName, description: segmentDescription.optional(), filters: segmentFiltersSchema })
  .strict();
export type CreateSegmentBody = z.infer<typeof createSegmentBodySchema>;

export const updateSegmentBodySchema = z
  .object({ name: segmentName.optional(), description: segmentDescription.nullable().optional(), filters: segmentFiltersSchema.optional() })
  .strict()
  .refine((v) => v.name !== undefined || v.description !== undefined || v.filters !== undefined, 'Nada que actualizar');
export type UpdateSegmentBody = z.infer<typeof updateSegmentBodySchema>;

/** Name key used by the unique index among the active segments of a tenant. */
export function segmentNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Recipients / preview of a segment: either the saved segment or ad-hoc filters (never both ambiguous). */
export const RECIPIENTS_REQUESTS_PER_WINDOW = 30;
export const RECIPIENTS_WINDOW_MS = 10 * 60_000;
/** Cumulative rows of recipient pages a single user can read per hour (anti-extraction, D-MKT-34). */
export const RECIPIENTS_ROWS_PER_HOUR = 1000;
