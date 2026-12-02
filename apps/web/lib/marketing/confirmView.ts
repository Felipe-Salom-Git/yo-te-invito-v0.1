/**
 * M5.1-S4 — Pure logic of the explicit confirmation, cancellation and manual resend screens. Lógica pura de confirmación, cancelación y reenvío.
 * The server decides everything (gates, limits, eligibility); this module only turns its answers into text and builds valid inputs.
 */
import {
  CANCEL_REASONS,
  CAMPAIGN_MAX_RECIPIENTS,
  MAX_SCHEDULE_AHEAD_MS,
  MIN_SCHEDULE_LEAD_MS,
  RESEND_MAX_CAMPAIGN_SHARE,
  RESEND_MAX_PER_RECIPIENT,
  RESEND_MAX_PER_REQUEST,
  RESEND_MIN_CAMPAIGN_ALLOWANCE,
  type CampaignMetrics,
  type CampaignRecipientRow,
} from '@yo-te-invito/shared';
import { zoneOffsetMinutes } from './campaignsView';

// ---------------------------------------------------------------- warnings of the confirmation summary
export interface WarningView {
  text: string;
  /** `true` = the server will refuse the confirmation while it holds. */
  blocking: boolean;
}

export function describeWarning(code: string): WarningView {
  if (code.startsWith('SENDING_BLOCKED')) return { text: 'Envío no disponible por configuración: se puede revisar el resumen, pero no confirmar.', blocking: true };
  switch (code) {
    case 'AUDIENCE_EMPTY':
      return { text: 'La audiencia no tiene destinatarios elegibles.', blocking: true };
    case 'PUBLICATION_UNAVAILABLE':
      return { text: 'Hay una publicación que ya no está disponible. Quitala o esperá a que vuelva a estar pública.', blocking: true };
    case 'SOME_CONTACTS_EXCLUDED':
      return { text: 'Una parte de los contactos que coinciden queda excluida (sin consentimiento vigente u otros motivos). Solo reciben el email los elegibles.', blocking: false };
    case 'AUDIENCE_EXCEEDS_DAILY_BUDGET':
      return { text: 'La audiencia supera el cupo diario de envíos: una parte podría quedar para el día siguiente.', blocking: false };
    default:
      return { text: code, blocking: false };
  }
}

export const hasBlockingWarning = (codes: readonly string[]): boolean => codes.some((c) => describeWarning(c).blocking);

export const EXCLUSION_NOTE = `Máximo ${CAMPAIGN_MAX_RECIPIENTS.toLocaleString('es-AR')} destinatarios por campaña.`;

// ---------------------------------------------------------------- schedule input (a local date-time in the campaign zone → an instant)
/** `YYYY-MM-DDTHH:mm` typed in the campaign zone → ISO instant (UTC), or null when it is not a real date/time. */
export function zonedLocalToIso(local: string, zone: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi, 0);
  const probe = new Date(asUtc);
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d || probe.getUTCHours() !== h) return null;
  const first = asUtc - zoneOffsetMinutes(zone, probe) * 60_000;
  const second = asUtc - zoneOffsetMinutes(zone, new Date(first)) * 60_000;
  return new Date(second).toISOString();
}

export type ScheduleCheck = { ok: true; iso: string } | { ok: false; message: string };

/** Same window as the server (≥ 1 minute ahead, ≤ 1 year). The server validates again. */
export function checkSchedule(local: string, zone: string, now: Date = new Date()): ScheduleCheck {
  const iso = zonedLocalToIso(local, zone);
  if (!iso) return { ok: false, message: 'Elegí una fecha y hora válidas.' };
  const delta = new Date(iso).getTime() - now.getTime();
  if (delta < MIN_SCHEDULE_LEAD_MS) return { ok: false, message: 'La fecha tiene que ser al menos un minuto en el futuro.' };
  if (delta > MAX_SCHEDULE_AHEAD_MS) return { ok: false, message: 'La fecha no puede superar un año desde hoy.' };
  return { ok: true, iso };
}

// ---------------------------------------------------------------- cancellation
export const CANCEL_REASON_LABELS: Record<(typeof CANCEL_REASONS)[number], string> = {
  CHANGED_MIND: 'Cambié de idea',
  CONTENT_ERROR: 'Error en el contenido',
  AUDIENCE_ERROR: 'Error en la audiencia',
  OPERATIONAL: 'Motivo operativo',
  SECURITY: 'Motivo de seguridad',
  OTHER: 'Otro motivo',
};

// ---------------------------------------------------------------- results
/** Labels use «aceptado por SMTP», never «entregado»: the engine only knows what the mail server accepted. */
export const METRIC_LABELS: Array<{ key: keyof Omit<CampaignMetrics, 'note'>; label: string; help?: string }> = [
  { key: 'expected', label: 'Contactos coincidentes', help: 'Cumplían el criterio al iniciar el envío.' },
  { key: 'eligible', label: 'Destinatarios elegibles', help: 'Con consentimiento vigente al iniciar.' },
  { key: 'excluded', label: 'Excluidos' },
  { key: 'pending', label: 'Pendientes' },
  { key: 'processed', label: 'Procesados' },
  { key: 'smtpAccepted', label: 'Aceptados por SMTP', help: 'El servidor de correo recibió el mensaje. No equivale a entregado en la bandeja.' },
  { key: 'failed', label: 'Fallidos' },
  { key: 'uncertain', label: 'Inciertos', help: 'No se pudo confirmar si el servidor lo aceptó.' },
  { key: 'skipped', label: 'Omitidos', help: 'Dejaron de ser elegibles antes del envío (baja, supresión, cambio de datos).' },
  { key: 'cancelled', label: 'Cancelados' },
  { key: 'retries', label: 'Reintentos' },
  { key: 'unsubscribed', label: 'Bajas' },
];

export const RECIPIENT_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  SENDING: 'Enviando',
  SENT: 'Aceptado por SMTP',
  SKIPPED: 'Omitido',
  FAILED: 'Fallido',
  UNCERTAIN: 'Incierto',
  CANCELLED: 'Cancelado',
};

export const RESEND_REJECT_LABELS: Record<string, string> = {
  NOT_FOUND: 'No se encontró el destinatario.',
  ALREADY_ACCEPTED: 'Ya fue aceptado por el servidor de correo: para volver a comunicarte, usá una campaña nueva.',
  NOT_FAILED_OR_UNCERTAIN: 'Solo se reenvían los destinatarios fallidos o inciertos.',
  RETRY_IN_PROGRESS: 'Todavía tiene un reintento automático en curso.',
  UNSUBSCRIBED: 'Se dio de baja.',
  PERMANENT_REJECTION: 'El servidor rechazó la dirección de forma permanente.',
  RECIPIENT_RESEND_LIMIT: 'Ya alcanzó el máximo de reenvíos por destinatario.',
  CAMPAIGN_RESEND_LIMIT: 'La campaña alcanzó su límite de reenvíos.',
  CONCURRENT_CHANGE: 'Cambió mientras se procesaba la solicitud; volvé a intentarlo.',
};
export const rejectLabel = (reason: string): string => RESEND_REJECT_LABELS[reason] ?? `No se pudo reenviar (${reason}).`;

/** Whether the row can even be OFFERED for a manual resend (the server re-checks every rule). */
export function isResendCandidate(r: Pick<CampaignRecipientRow, 'status' | 'unsubscribed' | 'nextAttemptAt' | 'resendCount' | 'lastResult'>): boolean {
  return (r.status === 'FAILED' || r.status === 'UNCERTAIN') && !r.unsubscribed && r.nextAttemptAt === null && r.lastResult !== 'PERMANENT_RECIPIENT' && r.resendCount < RESEND_MAX_PER_RECIPIENT;
}

/** Campaign-wide resend allowance: max(10, 10 % of the recipients) — the same rule as the server. */
export const resendAllowance = (totalRecipients: number): number => Math.max(RESEND_MIN_CAMPAIGN_ALLOWANCE, Math.floor(totalRecipients * RESEND_MAX_CAMPAIGN_SHARE));

export function toggleSelection(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  return selected.length >= RESEND_MAX_PER_REQUEST ? [...selected] : [...selected, id];
}

/** Idempotency key of ONE resend request (16–64 chars of [A-Za-z0-9_-]); kept while the dialog is open so a repeat is a no-op. */
export function newRequestKey(random: () => string = () => globalThis.crypto.randomUUID()): string {
  return random().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64).padEnd(16, '0');
}

export const RESEND_MAX = RESEND_MAX_PER_REQUEST;

/** Structured error code of an API error (`{code, message}` bodies of the campaigns API), or null. */
export function apiErrorCode(err: unknown): string | null {
  const body = (err as { body?: unknown } | null)?.body;
  const code = body && typeof body === 'object' ? (body as Record<string, unknown>).code : null;
  return typeof code === 'string' ? code : null;
}
