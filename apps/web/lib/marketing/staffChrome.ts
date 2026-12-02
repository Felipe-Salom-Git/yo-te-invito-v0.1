import { Role } from '@yo-te-invito/shared';

/**
 * M1-S4 — Internal staff (MARKETING) never sees consumer chrome (cart, favourites, personal account,
 * public discovery or other portals). Visual protection only: the API already rejects consumer calls (M1-S3).
 * El staff MARKETING nunca ve el chrome de consumidor. Protección visual: el backend ya rechaza (M1-S3).
 */
export function isInternalStaffRole(role: unknown): boolean {
  return role === Role.MARKETING;
}

/** What the global navbar renders for a role. / Qué muestra la navbar global según el rol. */
export function getNavbarChrome(role: unknown): {
  showCart: boolean;
  showPublicLinks: boolean;
  showMobilePublicNav: boolean;
  showConsumerQueries: boolean;
  logoHref: string | null;
} {
  if (isInternalStaffRole(role)) {
    return {
      showCart: false,
      showPublicLinks: false,
      showMobilePublicNav: false,
      showConsumerQueries: false,
      logoHref: '/marketing',
    };
  }
  return {
    showCart: true,
    showPublicLinks: true,
    showMobilePublicNav: true,
    showConsumerQueries: true,
    logoHref: null,
  };
}
