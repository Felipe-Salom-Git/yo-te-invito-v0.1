/**
 * M1-S4 — Navigation of the internal Marketing portal.
 * Navegación del portal interno de Marketing.
 *
 * The dashboard, (M4) the contacts base, segments and recipients lists, (M5.1) the Email campaigns, templates, results and calendar and (M7) the metrics are
 * available. Every other section is «Próximamente»: it has NO `href`, so it can never be navigated to, and no placeholder data or metrics
 * exist for it (WhatsApp: M6).
 * Solo el dashboard está disponible; el resto es «Próximamente», sin `href` ni datos inventados.
 */

export interface MarketingNavItem {
  id: string;
  label: string;
  /** Present only for available sections. / Solo en secciones disponibles. */
  href?: string;
  /** `true` = not implemented yet: rendered disabled with «Próximamente». */
  soon: boolean;
}

export interface MarketingNavGroup {
  id: string;
  label: string;
  items: MarketingNavItem[];
}

export const MARKETING_PORTAL_HOME_HREF = '/marketing';
export const MARKETING_CONTACTS_HREF = '/marketing/contactos';
export const MARKETING_NEW_CONTACT_HREF = '/marketing/nuevo-contacto';
export const MARKETING_IMPORTS_HREF = '/marketing/importaciones';
export const MARKETING_SEGMENTS_HREF = '/marketing/segmentos';
export const MARKETING_RECIPIENTS_HREF = '/marketing/destinatarios';
export const MARKETING_CAMPAIGNS_HREF = '/marketing/campanas';
export const MARKETING_TEMPLATES_HREF = '/marketing/plantillas';
export const MARKETING_RESULTS_HREF = '/marketing/resultados';
export const MARKETING_SENDERS_HREF = '/marketing/remitentes';
export const MARKETING_CALENDAR_HREF = '/marketing/calendario';
export const MARKETING_METRICS_HREF = '/marketing/metricas';
export const MARKETING_LOGIN_HREF = '/marketing/login';
export const MARKETING_LOGOUT_HREF = '/marketing/logout';
export const MARKETING_SOON_LABEL = 'Próximamente';

export const MARKETING_NAV_GROUPS: MarketingNavGroup[] = [
  {
    id: 'general',
    label: 'General',
    items: [{ id: 'dashboard', label: 'Dashboard', href: MARKETING_PORTAL_HOME_HREF, soon: false }],
  },
  {
    id: 'contacts',
    label: 'Contactos',
    items: [
      { id: 'contacts-base', label: 'Base de contactos', href: MARKETING_CONTACTS_HREF, soon: false },
      { id: 'new-contact', label: 'Nuevo contacto', href: MARKETING_NEW_CONTACT_HREF, soon: false },
      { id: 'imports', label: 'Importaciones', href: MARKETING_IMPORTS_HREF, soon: false },
      { id: 'segmentation', label: 'Segmentación', href: MARKETING_SEGMENTS_HREF, soon: false },
      { id: 'lists', label: 'Listados', href: MARKETING_RECIPIENTS_HREF, soon: false },
    ],
  },
  {
    id: 'communication',
    label: 'Comunicación',
    items: [
      { id: 'campaigns-email', label: 'Campañas Email', href: MARKETING_CAMPAIGNS_HREF, soon: false },
      { id: 'templates', label: 'Plantillas', href: MARKETING_TEMPLATES_HREF, soon: false },
      { id: 'results', label: 'Resultados', href: MARKETING_RESULTS_HREF, soon: false },
      { id: 'senders', label: 'Remitentes', href: MARKETING_SENDERS_HREF, soon: false },
      { id: 'campaigns-whatsapp', label: 'Campañas WhatsApp', soon: true },
    ],
  },
  {
    id: 'planning',
    label: 'Planificación',
    items: [{ id: 'calendar', label: 'Calendario de Marketing', href: MARKETING_CALENDAR_HREF, soon: false }],
  },
  {
    id: 'analytics',
    label: 'Análisis',
    items: [
      { id: 'metrics', label: 'Métricas', href: MARKETING_METRICS_HREF, soon: false },
      { id: 'history', label: 'Historial de comunicaciones', soon: true },
    ],
  },
];

export function isMarketingNavItemActive(pathname: string, item: MarketingNavItem): boolean {
  if (!item.href) return false;
  // Detail pages (`/marketing/contactos/:id`) keep their section highlighted; the dashboard only matches exactly.
  if (item.href === MARKETING_PORTAL_HOME_HREF) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
