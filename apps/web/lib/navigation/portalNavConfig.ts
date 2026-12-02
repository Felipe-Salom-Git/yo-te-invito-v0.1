/**
 * Portal sidebar / mobile nav — single source per portal (Slice 7).
 * Routes match existing portal layout.tsx files under app/(portal).
 */

export type PortalNavKey = 'me' | 'producer' | 'admin' | 'gastro' | 'hotel' | 'referrer';

export interface PortalNavItem {
  href: string;
  label: string;
}

export interface PortalNavDefinition {
  title: string;
  items: PortalNavItem[];
}

export const PORTAL_NAV_BY_KEY: Record<PortalNavKey, PortalNavDefinition> = {
  me: {
    title: 'Mi espacio',
    items: [
      { href: '/me', label: 'Inicio' },
      { href: '/me/tickets', label: 'Mis tickets' },
      { href: '/me/descuentos', label: 'Mis descuentos' },
      { href: '/me/cart', label: 'Mi Carro' },
      { href: '/me/preferences', label: 'Preferencias' },
      { href: '/me/activity', label: 'Actividad' },
      { href: '/me/notifications', label: 'Notificaciones' },
      { href: '/me/account', label: 'Mi cuenta' },
    ],
  },
  producer: {
    title: 'Productora',
    items: [
      { href: '/producer', label: 'Dashboard' },
      { href: '/producer/profile', label: 'Perfil' },
      { href: '/producer/events', label: 'Eventos' },
      { href: '/producer/comments', label: 'Comentarios' },
      { href: '/producer/referrals', label: 'Referidos' },
      { href: '/producer/scanners', label: 'Scanners' },
      { href: '/producer/payouts', label: 'Payouts' },
    ],
  },
  admin: {
    title: 'Administración',
    items: [
      { href: '/admin', label: 'Dashboard' },
      { href: '/admin/campanas', label: 'Historial de campañas' },
      { href: '/admin/liquidaciones', label: 'Liquidaciones' },
      { href: '/admin/eventos', label: 'Eventos' },
      { href: '/admin/auditoria', label: 'Auditoría' },
      { href: '/admin/pagos', label: 'Pagos' },
      { href: '/admin/legales', label: 'Legales' },
      { href: '/admin/reviews', label: 'Reputación' },
      { href: '/admin/review-disputes', label: 'Reseñas (disputas)' },
      { href: '/admin/productoras', label: 'Productoras' },
      { href: '/admin/publicaciones-generales', label: 'Publicaciones Generales' },
      { href: '/admin/gastronomicos', label: 'Locales gastronómicos' },
      { href: '/admin/hoteles', label: 'Hoteles' },
      { href: '/admin/excursiones', label: 'Excursiones' },
      { href: '/admin/rentals', label: 'Rentals' },
      { href: '/admin/payouts', label: 'Payouts' },
      { href: '/admin/usuarios', label: 'Usuarios' },
      { href: '/admin/marketing-staff', label: 'Staff Marketing' },
      { href: '/marketing', label: 'Portal Marketing' },
      { href: '/admin/tickets', label: 'Tickets' },
      { href: '/admin/contactos', label: 'Contactos' },
      { href: '/admin/categorias', label: 'Subcategorías' },
      { href: '/admin/etiquetas', label: 'Etiquetas' },
    ],
  },
  gastro: {
    title: 'Gastronómico',
    items: [
      { href: '/gastro', label: 'Dashboard' },
      { href: '/gastro/local', label: 'Mis locales' },
      { href: '/gastro/contenido', label: 'Contenido' },
      { href: '/gastro/descuentos', label: 'Descuentos' },
      { href: '/gastro/descuentos?tipo=cortesias', label: 'Cortesías' },
      { href: '/gastro/validaciones', label: 'Resumen descuentos' },
      { href: '/gastro/scanners', label: 'Scanners' },
      { href: '/gastro/valoraciones', label: 'Valoraciones' },
    ],
  },
  hotel: {
    title: 'Hotel',
    items: [
      { href: '/hotel', label: 'Mi establecimiento' },
      { href: '/hotel/editar', label: 'Editar ficha' },
      { href: '/hotel/valoraciones', label: 'Valoraciones' },
    ],
  },
  referrer: {
    title: 'Referido',
    items: [
      { href: '/referrer', label: 'Dashboard' },
      { href: '/referrer/eventos', label: 'Eventos' },
      { href: '/referrer/configuracion', label: 'Configuración' },
    ],
  },
};

const PORTAL_PATH_PREFIXES: { prefix: string; key: PortalNavKey }[] = [
  { prefix: '/me', key: 'me' },
  { prefix: '/producer', key: 'producer' },
  { prefix: '/admin', key: 'admin' },
  { prefix: '/gastro', key: 'gastro' },
  { prefix: '/hotel', key: 'hotel' },
  { prefix: '/referrer', key: 'referrer' },
];

/** Dashboard routes — active only on exact match, not child paths. */
export const PORTAL_INDEX_HREFS = new Set([
  '/me',
  '/admin',
  '/producer',
  '/gastro',
  '/hotel',
  '/referrer',
]);

export function getPortalNavDefinition(key: PortalNavKey): PortalNavDefinition {
  return PORTAL_NAV_BY_KEY[key];
}

export function resolvePortalNavKeyFromPathname(pathname: string): PortalNavKey | null {
  for (const { prefix, key } of PORTAL_PATH_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return key;
    }
  }
  return null;
}

export function isPortalNavItemActive(pathname: string, href: string, search = ''): boolean {
  const qIndex = href.indexOf('?');
  const path = qIndex === -1 ? href : href.slice(0, qIndex);
  const hrefParams = new URLSearchParams(qIndex === -1 ? '' : href.slice(qIndex + 1));
  const current = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (PORTAL_INDEX_HREFS.has(path)) return pathname === path;

  const pathMatches = pathname === path || pathname.startsWith(`${path}/`);
  if (!pathMatches) return false;

  if (hrefParams.get('tipo') === 'cortesias') {
    return pathname === path && current.get('tipo') === 'cortesias';
  }
  if (path === '/gastro/descuentos' && current.get('tipo') === 'cortesias' && pathname === path) {
    return false;
  }
  return true;
}
