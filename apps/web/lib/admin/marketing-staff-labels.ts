import type { MarketingStaffAccessState } from '@yo-te-invito/shared';

/** Spanish labels and badge styles for the staff access state (admin UI). / Etiquetas del estado de acceso. */
export const MARKETING_STAFF_STATE_LABELS: Record<MarketingStaffAccessState, string> = {
  ACTIVE: 'Activa',
  SUSPENDED: 'Suspendida',
  REVOKED: 'Revocada',
  DELETED: 'Eliminada',
};

export const MARKETING_STAFF_STATE_BADGE: Record<MarketingStaffAccessState, string> = {
  ACTIVE: 'border-emerald-700/50 bg-emerald-900/20 text-emerald-300',
  SUSPENDED: 'border-amber-700/50 bg-amber-900/20 text-amber-300',
  REVOKED: 'border-red-700/50 bg-red-900/20 text-red-300',
  DELETED: 'border-border bg-bg-muted text-text-muted',
};

export const MARKETING_STAFF_STATE_FILTER_OPTIONS = [
  { value: '', label: 'Todos los estados' },
  { value: 'ACTIVE', label: MARKETING_STAFF_STATE_LABELS.ACTIVE },
  { value: 'SUSPENDED', label: MARKETING_STAFF_STATE_LABELS.SUSPENDED },
  { value: 'REVOKED', label: MARKETING_STAFF_STATE_LABELS.REVOKED },
  { value: 'DELETED', label: MARKETING_STAFF_STATE_LABELS.DELETED },
];

/** Which actions the UI offers for each state (the API enforces the same rules). / Acciones por estado. */
export function marketingStaffAllowedActions(state: MarketingStaffAccessState) {
  return {
    edit: state === 'ACTIVE' || state === 'SUSPENDED',
    setPassword: state === 'ACTIVE' || state === 'SUSPENDED',
    suspend: state === 'ACTIVE',
    reactivate: state === 'SUSPENDED',
    revoke: state === 'ACTIVE' || state === 'SUSPENDED',
    remove: state !== 'DELETED',
  };
}
