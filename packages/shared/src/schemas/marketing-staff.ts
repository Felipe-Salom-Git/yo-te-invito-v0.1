import { z } from 'zod';
import { scannerUsernameSchema } from '../scanner/scanner-username.util';

/**
 * M1-S3 — ADMIN contracts for internal MARKETING staff accounts (D-MKT-8).
 * Contratos ADMIN para cuentas internas de staff MARKETING.
 *
 * Staff accounts are independent from personal consumer accounts: own username, no email.
 * Las cuentas de staff son independientes de las personales: username propio, sin email.
 */

/** Minimum length for staff passwords (consumer accounts keep their own policy). / Mínimo para staff. */
export const MARKETING_STAFF_PASSWORD_MIN_LENGTH = 12;
export const MARKETING_STAFF_PASSWORD_MAX_LENGTH = 128;

export const marketingStaffPasswordSchema = z
  .string()
  .min(
    MARKETING_STAFF_PASSWORD_MIN_LENGTH,
    `La contraseña debe tener al menos ${MARKETING_STAFF_PASSWORD_MIN_LENGTH} caracteres`,
  )
  .max(MARKETING_STAFF_PASSWORD_MAX_LENGTH);

export const MARKETING_STAFF_ACCESS_STATES = ['ACTIVE', 'SUSPENDED', 'REVOKED', 'DELETED'] as const;
export const marketingStaffAccessStateSchema = z.enum(MARKETING_STAFF_ACCESS_STATES);
export type MarketingStaffAccessState = z.infer<typeof marketingStaffAccessStateSchema>;

/**
 * Derives the staff access state. DELETED and REVOKED are permanent and take precedence.
 * Deriva el estado de acceso. ELIMINADA y REVOCADA son permanentes y tienen precedencia.
 */
export function deriveMarketingStaffAccessState(input: {
  userStatus: string;
  userDeletedAt: Date | null;
  accessRevokedAt: Date | null;
}): MarketingStaffAccessState {
  if (input.userDeletedAt !== null || input.userStatus === 'DELETED') return 'DELETED';
  if (input.accessRevokedAt !== null) return 'REVOKED';
  if (input.userStatus === 'ACTIVE') return 'ACTIVE';
  return 'SUSPENDED';
}

/** Exactly one credential source: an admin-defined password OR a generated one. / Una sola fuente de clave. */
const passwordSourceFields = {
  password: marketingStaffPasswordSchema.optional(),
  generatePassword: z.boolean().optional(),
};

function hasExactlyOnePasswordSource(data: { password?: string; generatePassword?: boolean }): boolean {
  return Boolean(data.password) !== Boolean(data.generatePassword);
}

const PASSWORD_SOURCE_MESSAGE = 'Indicá una contraseña o solicitá una generada (no ambas)';

export const createMarketingStaffBodySchema = z
  .object({
    username: scannerUsernameSchema,
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().min(1).max(80),
    ...passwordSourceFields,
  })
  .strict()
  .refine(hasExactlyOnePasswordSource, { message: PASSWORD_SOURCE_MESSAGE, path: ['password'] });
export type CreateMarketingStaffBody = z.infer<typeof createMarketingStaffBodySchema>;

export const updateMarketingStaffBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine((d) => d.firstName !== undefined || d.lastName !== undefined, {
    message: 'Indicá al menos un dato a modificar',
  });
export type UpdateMarketingStaffBody = z.infer<typeof updateMarketingStaffBodySchema>;

export const resetMarketingStaffPasswordBodySchema = z
  .object({ ...passwordSourceFields })
  .strict()
  .refine(hasExactlyOnePasswordSource, { message: PASSWORD_SOURCE_MESSAGE, path: ['password'] });
export type ResetMarketingStaffPasswordBody = z.infer<typeof resetMarketingStaffPasswordBodySchema>;

export const revokeMarketingStaffBodySchema = z
  .object({ reason: z.string().trim().min(1).max(300).optional() })
  .strict();
export type RevokeMarketingStaffBody = z.infer<typeof revokeMarketingStaffBodySchema>;

export const marketingStaffListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    q: z.string().trim().max(100).optional(),
    state: marketingStaffAccessStateSchema.optional(),
  })
  .strict();
export type MarketingStaffListQuery = z.infer<typeof marketingStaffListQuerySchema>;

export const marketingStaffUserIdSchema = z.string().trim().min(1).max(64);

export const marketingStaffSummarySchema = z.object({
  userId: z.string(),
  accountId: z.string(),
  username: z.string().nullable(),
  firstName: z.string(),
  lastName: z.string(),
  state: marketingStaffAccessStateSchema,
  adminEnabledAt: z.string().datetime(),
  accessRevokedAt: z.string().datetime().nullable(),
  accessRevokedReason: z.string().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type MarketingStaffSummary = z.infer<typeof marketingStaffSummarySchema>;

export const marketingStaffListResponseSchema = z.object({
  items: z.array(marketingStaffSummarySchema),
  pagination: z.object({
    page: z.number().int(),
    limit: z.number().int(),
    total: z.number().int(),
    totalPages: z.number().int(),
  }),
});
export type MarketingStaffListResponse = z.infer<typeof marketingStaffListResponseSchema>;

/** `generatedPassword` appears ONLY when the server generated it, once, never persisted in clear. */
export const marketingStaffCredentialResponseSchema = marketingStaffSummarySchema.extend({
  generatedPassword: z.string().optional(),
});
export type MarketingStaffCredentialResponse = z.infer<typeof marketingStaffCredentialResponseSchema>;
