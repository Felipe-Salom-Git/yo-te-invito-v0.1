import { z } from 'zod';
import { Role } from '../enums/role';

/**
 * M1-S2 — Contract for `GET /marketing/me` (authenticated MARKETING staff or tenant ADMIN).
 * Contrato de `GET /marketing/me` (identidad autenticada de MARKETING).
 *
 * The tenant is always derived server-side from the loaded user; it is returned for display only.
 * El tenant siempre se deriva en el servidor desde el usuario cargado; se devuelve solo para mostrar.
 */
export const marketingMeResponseSchema = z.object({
  id: z.string().min(1),
  tenantId: z.string().min(1),
  email: z.string().nullable(),
  firstName: z.string(),
  lastName: z.string(),
  role: z.enum([Role.MARKETING, Role.ADMIN]),
});

export type MarketingMeResponse = z.infer<typeof marketingMeResponseSchema>;
