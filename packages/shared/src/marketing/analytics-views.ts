import type { CalendarDate } from '../contacts/calendar-date';
import type { AnalyticsGranularity, AnalyticsPreset, EventMetric, SeriesPoint } from './analytics-period';
import type { Distribution } from './analytics-privacy';

/**
 * M7-S2 (D-MKT-81…85) — Response contracts of `GET /marketing/analytics/<category>`. Read-only aggregates: no personal value, no
 * amount and no per-producer figure ever appears here. An indicator that cannot be computed reliably says so and is never a zero.
 * Contratos de las métricas: solo agregados; lo no calculable se informa como tal.
 */
export const ANALYTICS_CATEGORIES = ['contacts', 'demographics', 'captation', 'consents', 'campaigns', 'activity'] as const;
export type AnalyticsCategory = (typeof ANALYTICS_CATEGORIES)[number];

export type AnalyticsIndicator<T> =
  | { status: 'OK'; value: T }
  | { status: 'NOT_COMPUTABLE'; reason: 'CANDIDATE_LIMIT_EXCEEDED' | 'PERIOD_VOLUME_EXCEEDED'; limit: number }
  | { status: 'UNAVAILABLE'; reason: string };

export interface AnalyticsEnvelope<T> {
  generatedAt: string;
  category: AnalyticsCategory;
  period: { preset: AnalyticsPreset | null; from: CalendarDate; to: CalendarDate; days: number; timeZone: string; granularity: AnalyticsGranularity };
  /** Equivalent previous period; `null` when there is not enough history (event metrics then carry no comparison). */
  comparison: { available: true; from: CalendarDate; to: CalendarDate } | { available: false; reason: 'INSUFFICIENT_HISTORY' | 'NO_DATA'; dataSince: string | null };
  data: T;
}

export interface CountItem {
  key: string;
  label: string;
  count: number;
}

/** Contacts. Stock = state now (no comparison); events = occurred in the period (comparable). */
export interface ContactsAnalytics {
  stock: {
    /** Contacts of the base (alive, not anonymized). NOT the number of platform users: the link User↔Contact is lazy. */
    total: number;
    /** Contacts with a linked account. */
    registered: number;
    external: AnalyticsIndicator<number>;
    eligibleEmail: AnalyticsIndicator<number>;
    notEligibleEmail: AnalyticsIndicator<number>;
    /** Source of the FIRST interaction of each contact (exclusive). `source: null` = no data. */
    bySource: AnalyticsIndicator<Array<{ source: string | null; count: number }>>;
    activeContacts: { status: 'UNAVAILABLE'; reason: string };
  };
  events: {
    newContacts: EventMetric;
    /** Contacts whose account was linked in the period. */
    newRegistrations: EventMetric;
    /** External contacts that got an account in the period (capture before `linkedAt`). NOT attributed to any campaign. */
    convertedExternal: AnalyticsIndicator<EventMetric>;
    newContactsSeries: AnalyticsIndicator<SeriesPoint[]>;
  };
}

export interface DemographicsAnalytics {
  /** Contacts the demographics were computed over. */
  total: number;
  ageRanges: AnalyticsIndicator<Distribution>;
  cities: AnalyticsIndicator<Distribution>;
  /** Contacts under 18 are never broken down by age. */
  gender: { status: 'UNAVAILABLE'; reason: string };
  province: { status: 'UNAVAILABLE'; reason: string };
}

export interface RequestCohort {
  /** Confirmation requests CREATED in the period. */
  requested: number;
  confirmed: number;
  /** Still waiting AND not expired. */
  live: number;
  /** Expired (including a PENDING one already past its expiry) or invalidated. NEVER counted as live. */
  lapsed: number;
  /** `confirmed / requested`; `null` when nothing was requested. */
  confirmationRate: number | null;
}

export interface CaptationAnalytics {
  stock: {
    totalExternal: AnalyticsIndicator<number>;
    eligibleExternal: AnalyticsIndicator<number>;
    pendingConfirmation: AnalyticsIndicator<number>;
    expiredRequests: AnalyticsIndicator<number>;
    confirmedExternal: AnalyticsIndicator<number>;
    convertedToUsers: AnalyticsIndicator<number>;
    byChannel: AnalyticsIndicator<Array<{ source: string; count: number }>>;
    byDeclaredSource: AnalyticsIndicator<Array<{ source: string; count: number }>>;
  };
  events: {
    incorporated: AnalyticsIndicator<EventMetric>;
    requestCohort: { current: RequestCohort; previous: RequestCohort | null };
    imports: AnalyticsIndicator<{ current: ImportTotalsView; previous: ImportTotalsView | null }>;
  };
  campaignAttribution: { status: 'UNAVAILABLE'; reason: string };
}

export interface ImportTotalsView {
  imports: number;
  totalRows: number;
  created: number;
  matched: number;
  duplicatesInFile: number;
  invalid: number;
  conflicts: number;
  suppressed: number;
  skipped: number;
}

export interface ConsentsAnalytics {
  /** Email channel, same filters as the CRM. WhatsApp has no provider yet. */
  stock: {
    granted: AnalyticsIndicator<number>;
    revoked: AnalyticsIndicator<number>;
    suppressed: AnalyticsIndicator<number>;
    whatsapp: { status: 'UNAVAILABLE'; reason: string };
  };
  /** Ledger events (`CommercialConsentEvent`) that occurred in the period. */
  events: AnalyticsIndicator<{
    granted: EventMetric;
    revoked: EventMetric;
    suppressed: EventMetric;
    suppressionLifted: EventMetric;
    requested: EventMetric;
    doubleOptInConfirmed: EventMetric;
    byChannel: CountItem[];
    revokedByActor: CountItem[];
    grantedSeries: SeriesPoint[];
    revokedSeries: SeriesPoint[];
  }>;
  /** Reasons the campaign engine excluded recipients (campaigns created in the period). */
  exclusionReasons: AnalyticsIndicator<CountItem[]>;
  stockHistory: { status: 'UNAVAILABLE'; reason: string };
}

export interface CampaignRow {
  id: string;
  name: string;
  status: string;
  objective: string | null;
  createdAt: string;
  recipients: number;
  smtpAccepted: number;
}

export interface CampaignsAnalytics {
  /** Everything here is about the campaigns CREATED in the period, in their CURRENT state (not a history of states). */
  basis: 'COHORT_CREATED_IN_PERIOD';
  campaigns: AnalyticsIndicator<{
    total: EventMetric;
    byStatus: CountItem[];
    byObjective: CountItem[];
    byOwner: CountItem[];
    scheduled: number;
    completed: number;
    partial: number;
    failed: number;
    cancelled: number;
    matching: number;
    eligible: number;
    excluded: number;
    latest: CampaignRow[];
  }>;
  delivery: AnalyticsIndicator<{
    /** One row per campaign and contact: the same contact in two campaigns counts twice here. */
    recipients: number;
    /** Distinct contacts across the campaigns; `null` when it exceeds the evaluation limit. */
    uniqueContacts: number | null;
    /** Accepted by the SMTP server. NOT delivery. */
    smtpAccepted: number;
    failed: number;
    uncertain: number;
    skipped: number;
    cancelled: number;
    waiting: number;
    /** Attempts beyond the first. NEVER added to the recipients. */
    retries: number;
    manualResends: number;
    unsubscribed: number;
  }>;
  unavailable: { status: 'UNAVAILABLE'; reason: string };
}

export interface ActivityAnalytics {
  favorites: AnalyticsIndicator<{ total: EventMetric; byEntity: CountItem[] }>;
  expectedEvents: AnalyticsIndicator<EventMetric>;
  follows: AnalyticsIndicator<EventMetric>;
  gastroDiscounts: AnalyticsIndicator<{ requested: EventMetric; used: EventMetric; requestedWithAccount: EventMetric }>;
  activityCoupons: AnalyticsIndicator<{ requested: EventMetric; used: EventMetric; requestedWithAccount: EventMetric }>;
  reviews: AnalyticsIndicator<EventMetric>;
  unavailable: Array<{ key: string; label: string; reason: string }>;
}

export type AnalyticsData = ContactsAnalytics | DemographicsAnalytics | CaptationAnalytics | ConsentsAnalytics | CampaignsAnalytics | ActivityAnalytics;
