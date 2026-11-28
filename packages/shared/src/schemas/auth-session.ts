import { z } from 'zod';
import { AUTH_CLIENT_TYPES } from '../constants/auth-session';
import { authLoginUserSchema } from './user.schema';

/**
 * V3.4-E3.2 — Zod contracts for session refresh and server-side logout revocation.
 * Contratos Zod para renovación de credenciales y revocación en cierre de sesión.
 */

export const authClientTypeSchema = z.enum(AUTH_CLIENT_TYPES);

/** POST /auth/refresh — accepts ONLY an opaque refresh token (<sessionId>.<secret>). */
export const authRefreshRequestSchema = z
  .object({
    refreshToken: z.string().trim().min(20).max(512),
  })
  .strict();
export type AuthRefreshRequest = z.infer<typeof authRefreshRequestSchema>;

export const authRefreshResponseSchema = z.object({
  token: z.string().min(1),
  refreshToken: z.string().min(20),
  accessTokenExpiresAt: z.string().datetime(),
  sessionExpiresAt: z.string().datetime(),
  user: authLoginUserSchema,
});
export type AuthRefreshResponse = z.infer<typeof authRefreshResponseSchema>;

/** POST /auth/logout — revokes the current refresh session (or all sessions of the authenticated user). */
export const authLogoutRequestSchema = z
  .object({
    refreshToken: z.string().trim().min(1).max(512).optional(),
    allSessions: z.boolean().optional(),
  })
  .strict();
export type AuthLogoutRequest = z.infer<typeof authLogoutRequestSchema>;

export const authLogoutResponseSchema = z.object({
  revoked: z.boolean(),
});
export type AuthLogoutResponse = z.infer<typeof authLogoutResponseSchema>;
