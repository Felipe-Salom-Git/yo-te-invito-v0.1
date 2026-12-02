/**
 * M5.1 — Pure view logic of the Marketing campaigns screens (no React, no HTTP).
 * Lógica pura de las pantallas de campañas: etiquetas de estado, permisos de la interfaz y estado de la URL del listado.
 *
 * The statuses are EXACTLY those of the backend lifecycle (`MARKETING_CAMPAIGN_STATUSES`): the UI never invents one.
 * Permissions here only decide which buttons to OFFER; the server authorizes every action again (A5).
 */
import {
  MARKETING_CAMPAIGN_OBJECTIVES,
  MARKETING_CAMPAIGN_STATUSES,
  isCancellableCampaignStatus,
  isEditableCampaignStatus,
  isRunningCampaignStatus,
  isTerminalCampaignStatus,
  type CampaignSummaryView,
  type MarketingCampaignObjective,
  type MarketingCampaignStatus,
} from '@yo-te-invito/shared';

export const CAMPAIGN_STATUS_LABELS: Record<MarketingCampaignStatus, string> = {
  DRAFT: 'Borrador',
  SCHEDULED: 'Programada',
  PREPARING: 'En preparación',
  SENDING: 'En ejecución',
  COMPLETED: 'Finalizada',
  PARTIAL: 'Parcial',
  FAILED: 'Fallida',
  CANCELLED: 'Cancelada',
  SCHEDULE_MISSED: 'Programación vencida',
};

export const CAMPAIGN_STATUS_HELP: Record<MarketingCampaignStatus, string> = {
  DRAFT: 'Se puede editar. Todavía no se envió nada.',
  SCHEDULED: 'Confirmada y con fecha. Editarla invalida la confirmación.',
  PREPARING: 'Se está preparando la audiencia para el envío.',
  SENDING: 'El envío está en curso.',
  COMPLETED: 'Todos los destinatarios fueron aceptados por el servidor de correo.',
  PARTIAL: 'Una parte fue aceptada por el servidor de correo y otra falló o quedó incierta.',
  FAILED: 'Ningún destinatario fue aceptado por el servidor de correo.',
  CANCELLED: 'Se canceló antes de terminar.',
  SCHEDULE_MISSED: 'No se inició a tiempo. Revisala y reprogramala.',
};

/** Tailwind classes of the status badge (tokens of the portal; dark theme). */
export const CAMPAIGN_STATUS_TONE: Record<MarketingCampaignStatus, string> = {
  DRAFT: 'border-border text-text-muted',
  SCHEDULED: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  PREPARING: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-300',
  SENDING: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  COMPLETED: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  PARTIAL: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  FAILED: 'border-red-500/40 bg-red-500/10 text-red-300',
  CANCELLED: 'border-zinc-500/40 bg-zinc-500/10 text-zinc-300',
  SCHEDULE_MISSED: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
};

/**
 * M5.3 (D-MKT-71) — Commercial objective: a CLASSIFICATION to organize campaigns. It never changes eligibility and never preselects an
 * audience. `null` = unclassified (campaigns created before M5.2 stay that way; nothing is inferred).
 */
export const OBJECTIVE_LABELS: Record<MarketingCampaignObjective, string> = {
  CAPTACION: 'Captación',
  FIDELIZACION: 'Fidelización',
  REACTIVACION: 'Reactivación',
  PROMOCION: 'Promoción',
  INSTITUCIONAL: 'Institucional',
  PERSONALIZADA: 'Personalizada',
};
export const OBJECTIVE_HELP: Record<MarketingCampaignObjective, string> = {
  CAPTACION: 'Captar nuevos usuarios.',
  FIDELIZACION: 'Mantener usuarios activos.',
  REACTIVACION: 'Recuperar usuarios inactivos.',
  PROMOCION: 'Publicitar eventos, comercios y beneficios.',
  INSTITUCIONAL: 'Comunicar novedades de Yo Te Invito.',
  PERSONALIZADA: 'Otros objetivos comerciales.',
};
export const UNCLASSIFIED_LABEL = 'Sin clasificar';
export const objectiveLabel = (o: MarketingCampaignObjective | null | undefined): string => (o ? OBJECTIVE_LABELS[o] ?? UNCLASSIFIED_LABEL : UNCLASSIFIED_LABEL);
export const isObjective = (v: string | null | undefined): v is MarketingCampaignObjective => (MARKETING_CAMPAIGN_OBJECTIVES as readonly string[]).includes(v ?? '');
/** Options of an objective selector: «Sin clasificar» first (the default). */
export const OBJECTIVE_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: UNCLASSIFIED_LABEL },
  ...MARKETING_CAMPAIGN_OBJECTIVES.map((o) => ({ value: o, label: `${OBJECTIVE_LABELS[o]} — ${OBJECTIVE_HELP[o]}` })),
];
/** Options of an objective FILTER: «Todos», then the six values and «Sin clasificar» (`NONE`). */
export const OBJECTIVE_FILTER_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Todos' },
  ...MARKETING_CAMPAIGN_OBJECTIVES.map((o) => ({ value: o, label: OBJECTIVE_LABELS[o] })),
  { value: 'NONE', label: UNCLASSIFIED_LABEL },
];
export type ObjectiveFilter = MarketingCampaignObjective | 'NONE';
export const parseObjectiveFilter = (v: string | null | undefined): ObjectiveFilter | null => (v === 'NONE' ? 'NONE' : isObjective(v) ? v : null);

export const BLOCKED_REASON_LABELS: Record<string, string> = {
  GATES_CLOSED: 'El envío no estaba disponible por configuración al llegar la fecha.',
  SENDING_DISABLED: 'El envío no está disponible por configuración.',
  SENDER_UNAVAILABLE: 'El remitente ya no está autorizado.',
  PUBLICATION_UNAVAILABLE: 'Una publicación ya no está disponible.',
  INTEGRITY: 'El contenido congelado no pasó la verificación de integridad.',
};

export const statusLabel = (s: MarketingCampaignStatus): string => CAMPAIGN_STATUS_LABELS[s] ?? s;
export const isCampaignStatus = (v: string | null | undefined): v is MarketingCampaignStatus => (MARKETING_CAMPAIGN_STATUSES as readonly string[]).includes(v ?? '');

export const SENDING_UNAVAILABLE_MESSAGE = 'Envío no disponible por configuración. Podés preparar borradores, plantillas y audiencias, pero no confirmar ni enviar.';

/** Statuses that can still be edited by the owner (a SCHEDULED edit invalidates the confirmation). */
export type ViewerRole = 'MARKETING' | 'ADMIN';

export interface CampaignActions {
  canEdit: boolean;
  canDuplicate: boolean;
  canConfirm: boolean;
  canCancel: boolean;
  canStop: boolean;
  canReopen: boolean;
  canArchive: boolean;
  canResend: boolean;
  /** Read-only supervision: no authoring tool at all (D-MKT-39). */
  readOnly: boolean;
}

/**
 * Which buttons to offer. MARKETING acts only on ITS OWN campaigns (`mine`), except duplicating (it creates its own copy);
 * ADMIN only supervises: it can stop a scheduled or running campaign and nothing else. The server enforces the same rules.
 */
export function campaignActions(role: ViewerRole, c: Pick<CampaignSummaryView, 'status' | 'mine'>): CampaignActions {
  const writer = role === 'MARKETING';
  const owner = writer && c.mine;
  const stoppable = c.status === 'SCHEDULED' || isRunningCampaignStatus(c.status);
  return {
    readOnly: !writer,
    canEdit: owner && isEditableCampaignStatus(c.status),
    canDuplicate: writer,
    canConfirm: owner && c.status === 'DRAFT',
    canCancel: owner && isCancellableCampaignStatus(c.status),
    canStop: role === 'ADMIN' && stoppable,
    canReopen: owner && (c.status === 'SCHEDULED' || c.status === 'SCHEDULE_MISSED'),
    canArchive: owner && isTerminalCampaignStatus(c.status),
    canResend: owner && (c.status === 'SENDING' || c.status === 'COMPLETED' || c.status === 'PARTIAL' || c.status === 'FAILED'),
  };
}

// ---------------------------------------------------------------- list state in the URL (shareable, back-button friendly)
export const LIST_SORTS = ['createdAt', 'updatedAt', 'scheduledAt', 'name'] as const;
export type ListSort = (typeof LIST_SORTS)[number];

export const LIST_SORT_LABELS: Record<ListSort, string> = {
  createdAt: 'Creación',
  updatedAt: 'Última modificación',
  scheduledAt: 'Fecha de envío',
  name: 'Nombre',
};

export interface CampaignListState {
  status: MarketingCampaignStatus | null;
  q: string;
  owner: 'all' | 'mine';
  objective: ObjectiveFilter | null;
  /** Calendar dates (YYYY-MM-DD) in the campaign time zone; converted to instants by `listQueryOf`. */
  scheduledFrom: string;
  scheduledTo: string;
  sort: ListSort;
  direction: 'asc' | 'desc';
  page: number;
}

export const DEFAULT_LIST_STATE: CampaignListState = {
  status: null,
  q: '',
  owner: 'all',
  objective: null,
  scheduledFrom: '',
  scheduledTo: '',
  sort: 'createdAt',
  direction: 'desc',
  page: 1,
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseListParams(params: URLSearchParams): CampaignListState {
  const status = params.get('status');
  const sort = params.get('sort');
  const page = Number(params.get('page'));
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  return {
    status: isCampaignStatus(status) ? status : null,
    q: (params.get('q') ?? '').slice(0, 80),
    owner: params.get('owner') === 'mine' ? 'mine' : 'all',
    objective: parseObjectiveFilter(params.get('objective')),
    scheduledFrom: DATE_RE.test(from) ? from : '',
    scheduledTo: DATE_RE.test(to) ? to : '',
    sort: (LIST_SORTS as readonly string[]).includes(sort ?? '') ? (sort as ListSort) : DEFAULT_LIST_STATE.sort,
    direction: params.get('dir') === 'asc' ? 'asc' : 'desc',
    page: Number.isInteger(page) && page >= 1 && page <= 200 ? page : 1,
  };
}

/** Only non-default values are written, so the URL stays short. */
export function listStateToParams(state: CampaignListState): URLSearchParams {
  const p = new URLSearchParams();
  if (state.status) p.set('status', state.status);
  if (state.q.trim()) p.set('q', state.q.trim());
  if (state.owner === 'mine') p.set('owner', 'mine');
  if (state.objective) p.set('objective', state.objective);
  if (state.scheduledFrom) p.set('from', state.scheduledFrom);
  if (state.scheduledTo) p.set('to', state.scheduledTo);
  if (state.sort !== DEFAULT_LIST_STATE.sort) p.set('sort', state.sort);
  if (state.direction !== DEFAULT_LIST_STATE.direction) p.set('dir', state.direction);
  if (state.page > 1) p.set('page', String(state.page));
  return p;
}

/** Offset (minutes) of a time zone at an instant: positive east of UTC. */
export function zoneOffsetMinutes(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at);
  const get = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
}

/** Instant (ISO) of 00:00 of a calendar date in a time zone. */
export function startOfZonedDay(date: string, zone: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, 0, 0, 0));
  const offset = zoneOffsetMinutes(zone, guess);
  const exact = new Date(guess.getTime() - offset * 60_000);
  // the offset can differ at the real instant (DST): correct once
  const offset2 = zoneOffsetMinutes(zone, exact);
  return new Date(guess.getTime() - offset2 * 60_000).toISOString();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** URL state → API query. The «to» date is inclusive: the query uses the start of the following day. */
export function listQueryOf(state: CampaignListState, zone: string): Record<string, string | number | undefined> {
  return {
    status: state.status ?? undefined,
    q: state.q.trim() || undefined,
    owner: state.owner === 'mine' ? 'mine' : undefined,
    objective: state.objective ?? undefined,
    scheduledFrom: state.scheduledFrom ? startOfZonedDay(state.scheduledFrom, zone) : undefined,
    scheduledTo: state.scheduledTo ? startOfZonedDay(addDays(state.scheduledTo, 1), zone) : undefined,
    sort: state.sort,
    direction: state.direction,
    page: state.page,
    limit: 20,
  };
}

export function hasActiveListFilters(s: CampaignListState): boolean {
  return Boolean(s.status || s.q.trim() || s.owner === 'mine' || s.objective || s.scheduledFrom || s.scheduledTo);
}

/** Formats an instant in a time zone (es-AR), e.g. «02/12/2026 15:30». Never throws on a bad zone. */
export function formatInZone(iso: string | null | undefined, zone: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('es-AR', { timeZone: zone, dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(d);
  } catch {
    return new Intl.DateTimeFormat('es-AR', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' }).format(d);
  }
}

/** The date a campaign is placed at: only REAL dates (no invented schedule for a draft). */
export function campaignDateLabel(c: Pick<CampaignSummaryView, 'status' | 'scheduledAt' | 'startedAt' | 'completedAt' | 'timezone'>): string {
  const zone = c.timezone;
  if (c.completedAt) return `Finalizó ${formatInZone(c.completedAt, zone)}`;
  if (c.startedAt) return `Inició ${formatInZone(c.startedAt, zone)}`;
  if (c.scheduledAt) return `${c.status === 'SCHEDULE_MISSED' ? 'Estaba programada para' : 'Programada para'} ${formatInZone(c.scheduledAt, zone)}`;
  return 'Sin fecha de envío';
}

export const isRunningStatus = isRunningCampaignStatus;
