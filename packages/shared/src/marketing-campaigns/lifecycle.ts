/**
 * M5-S3 (D-MKT-40, D-MKT-47) — Lifecycle of a Marketing campaign as PURE data and functions (no I/O). The service applies the
 * transition with a conditional update, so two concurrent actors never both win. Ciclo de vida puro de la campaña.
 */
export const MARKETING_CAMPAIGN_STATUSES = ['DRAFT', 'SCHEDULED', 'PREPARING', 'SENDING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED', 'SCHEDULE_MISSED'] as const;
export type MarketingCampaignStatus = (typeof MARKETING_CAMPAIGN_STATUSES)[number];

export const MARKETING_RECIPIENT_STATUSES = ['PENDING', 'SENDING', 'SENT', 'SKIPPED', 'FAILED', 'UNCERTAIN', 'CANCELLED'] as const;
export type MarketingRecipientStatus = (typeof MARKETING_RECIPIENT_STATUSES)[number];

/** Grace window after `scheduledAt` (30 min, D-MKT-47): later than that the campaign is NOT started and must be reviewed and rescheduled. */
export const SCHEDULE_GRACE_MS = 30 * 60_000;
/** Minimum lead time of a future schedule (a schedule «now» is allowed explicitly with mode NOW). */
export const MIN_SCHEDULE_LEAD_MS = 60_000;
/** Maximum distance of a schedule (guards against typos like year 2206). */
export const MAX_SCHEDULE_AHEAD_MS = 365 * 24 * 3_600_000;
/** Hard cap of unique recipients per campaign (D-MKT-45): technical limit, not a provider capacity. */
export const CAMPAIGN_MAX_RECIPIENTS = 5000;
export const DEFAULT_CAMPAIGN_TIMEZONE = 'America/Argentina/Buenos_Aires';

export const CAMPAIGN_TRANSITIONS: Readonly<Record<MarketingCampaignStatus, readonly MarketingCampaignStatus[]>> = Object.freeze({
  DRAFT: ['SCHEDULED', 'CANCELLED'],
  // editing a confirmed campaign sends it back to DRAFT (the confirmation is invalidated)
  SCHEDULED: ['DRAFT', 'PREPARING', 'CANCELLED', 'SCHEDULE_MISSED'],
  PREPARING: ['SENDING', 'CANCELLED', 'FAILED'],
  SENDING: ['COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'],
  COMPLETED: [],
  PARTIAL: [],
  FAILED: [],
  CANCELLED: [],
  // review and reschedule
  SCHEDULE_MISSED: ['DRAFT', 'CANCELLED'],
});

export function canTransition(from: MarketingCampaignStatus, to: MarketingCampaignStatus): boolean {
  return CAMPAIGN_TRANSITIONS[from].includes(to);
}

export const isTerminalCampaignStatus = (s: MarketingCampaignStatus) => CAMPAIGN_TRANSITIONS[s].length === 0;
/** Content can be edited only while the campaign has not started (a SCHEDULED edit invalidates the confirmation). */
export const isEditableCampaignStatus = (s: MarketingCampaignStatus) => s === 'DRAFT' || s === 'SCHEDULED' || s === 'SCHEDULE_MISSED';
/** Statuses in which a campaign can be cancelled by its owner (SENDING/PREPARING request cancellation). */
export const isCancellableCampaignStatus = (s: MarketingCampaignStatus) => CAMPAIGN_TRANSITIONS[s].includes('CANCELLED');
export const isRunningCampaignStatus = (s: MarketingCampaignStatus) => s === 'PREPARING' || s === 'SENDING';

export type ScheduleDecision =
  | { action: 'WAIT'; dueInMs: number }
  | { action: 'START' }
  | { action: 'MISSED'; lateByMs: number };

/** Pure decision of the reconciler for a SCHEDULED campaign. Time and gates are inputs; nothing is read from the environment. */
export function decideScheduleStart(input: { now: number; scheduledAt: number; graceMs?: number; gatesOpen: boolean }): ScheduleDecision {
  const grace = input.graceMs ?? SCHEDULE_GRACE_MS;
  if (input.now < input.scheduledAt) return { action: 'WAIT', dueInMs: input.scheduledAt - input.now };
  const lateByMs = input.now - input.scheduledAt;
  if (lateByMs > grace) return { action: 'MISSED', lateByMs };
  // inside the window: start if every safety gate is open; otherwise keep waiting until the window closes (then MISSED)
  return input.gatesOpen ? { action: 'START' } : { action: 'WAIT', dueInMs: Math.max(1_000, grace - lateByMs) };
}

export interface RecipientCounts {
  total: number;
  pending: number;
  sending: number;
  sent: number;
  skipped: number;
  failed: number;
  uncertain: number;
  cancelled: number;
}

/** Final status when nothing is left to do (no PENDING/SENDING, no scheduled retry). Returns null while work remains. */
export function finalizeCampaignOutcome(counts: RecipientCounts, cancelRequested: boolean): MarketingCampaignStatus | null {
  if (counts.pending > 0 || counts.sending > 0) return null;
  if (cancelRequested) return 'CANCELLED';
  if (counts.sent > 0 && counts.failed + counts.uncertain === 0) return 'COMPLETED';
  if (counts.sent > 0) return 'PARTIAL';
  return 'FAILED';
}
