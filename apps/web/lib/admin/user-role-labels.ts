import { Role } from '@yo-te-invito/shared';

/** Spanish labels for user roles (admin UI). */
export const USER_ROLE_LABELS: Record<string, string> = {
  [Role.ADMIN]: 'Administrador',
  [Role.PRODUCER_OWNER]: 'Dueño de productora',
  [Role.PRODUCER_STAFF]: 'Staff de productora',
  [Role.GASTRO_OWNER]: 'Dueño gastronómico',
  [Role.HOTEL_OWNER]: 'Dueño de hotel',
  [Role.REFERRER]: 'Referidor',
  [Role.USER]: 'Usuario',
  [Role.SCANNER]: 'Scanner',
  [Role.MARKETING]: 'Marketing (interno)',
};

export const USER_ROLE_OPTIONS = (Object.values(Role) as string[]).map((value) => ({
  value,
  label: USER_ROLE_LABELS[value] ?? value,
}));

/**
 * Roles assignable from the generic role selector. MARKETING is excluded on purpose: it is provisioned
 * only through dedicated admin endpoints so commercial roles/memberships are never replaced silently.
 * Roles asignables desde el selector genérico. MARKETING se excluye: se gestiona solo por endpoints dedicados.
 */
export const ASSIGNABLE_USER_ROLE_OPTIONS = USER_ROLE_OPTIONS.filter(
  (opt) => opt.value !== Role.MARKETING,
);

export function getUserRoleLabel(role: string): string {
  return USER_ROLE_LABELS[role] ?? role;
}
