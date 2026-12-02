import { Inject, Injectable, Optional } from '@nestjs/common';
import { parseRetryPolicy, type RetryPolicy } from '@yo-te-invito/shared';

/**
 * M5 (D-MKT-45, D-MKT-47) — Operator configuration of the campaign engine. Everything defaults to CLOSED: nothing is sent unless the
 * operator turns the switch on, sets a daily budget, lists the authorised sender addresses and provides the unsubscribe secret.
 * Configuración del operador: por defecto todo cerrado.
 */
export interface CampaignRuntimeConfig {
  /** `MARKETING_EMAIL_SENDING_ENABLED=true`. Off by default. */
  sendingEnabled: boolean;
  /** `MARKETING_EMAIL_DAILY_BUDGET`: sends (attempts included) per tenant per rolling 24 h. Initial value 0. */
  dailyBudget: number;
  /** `MARKETING_ALLOWED_SENDER_ADDRESSES` (comma separated, lower case): the ONLY addresses a sender can use. */
  allowedSenderAddresses: readonly string[];
  /** Hosts allowed in button links: the platform host plus `MARKETING_ALLOWED_LINK_HOSTS`. */
  allowedLinkHosts: readonly string[];
  /** Hosts allowed for image blocks: the platform host, the public bucket host plus `MARKETING_ALLOWED_IMAGE_HOSTS`. */
  allowedImageHosts: readonly string[];
  /** `MARKETING_UNSUBSCRIBE_SECRET` (≥ 32 chars): derives the unsubscribe tokens. NEVER logged or stored. */
  unsubscribeSecret: string | null;
  retry: RetryPolicy;
  /** Base URL of the public web (unsubscribe and publication links). */
  webBaseUrl: string;
  /** `API_PUBLIC_URL`: public base of the API, target of the one-click `List-Unsubscribe-Post`. Without it nothing is sent. */
  apiBaseUrl: string | null;
  /** `MARKETING_EMAIL_RATE_PER_SECOND` (1..20, default 2): sends per second of the worker (the provider limits are the operator's). */
  ratePerSecond: number;
}

export const MIN_UNSUBSCRIBE_SECRET_LENGTH = 32;

function list(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v.length > 0);
}

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function nonNegativeInt(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

export function readCampaignConfig(env: Record<string, string | undefined> = process.env): CampaignRuntimeConfig {
  const webBaseUrl = (env.WEB_APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  const platformHost = hostOf(webBaseUrl);
  const bucketHost = hostOf(env.GCS_PUBLIC_BASE_URL) ?? (env.GCS_PUBLIC_BUCKET ? 'storage.googleapis.com' : null);
  const secret = env.MARKETING_UNSUBSCRIBE_SECRET ?? '';
  const uniq = (xs: Array<string | null>) => [...new Set(xs.filter((x): x is string => Boolean(x)))];
  return {
    sendingEnabled: env.MARKETING_EMAIL_SENDING_ENABLED === 'true',
    dailyBudget: nonNegativeInt(env.MARKETING_EMAIL_DAILY_BUDGET),
    allowedSenderAddresses: list(env.MARKETING_ALLOWED_SENDER_ADDRESSES),
    allowedLinkHosts: uniq([platformHost, ...list(env.MARKETING_ALLOWED_LINK_HOSTS)]),
    allowedImageHosts: uniq([platformHost, bucketHost, ...list(env.MARKETING_ALLOWED_IMAGE_HOSTS)]),
    unsubscribeSecret: secret.length >= MIN_UNSUBSCRIBE_SECRET_LENGTH ? secret : null,
    retry: parseRetryPolicy(env),
    webBaseUrl,
    apiBaseUrl: (env.API_PUBLIC_URL ?? '').trim().startsWith('https://') ? (env.API_PUBLIC_URL as string).trim().replace(/\/$/, '') : null,
    ratePerSecond: Math.min(20, Math.max(1, Number.parseInt(env.MARKETING_EMAIL_RATE_PER_SECOND ?? '', 10) || 2)),
  };
}

/** Reasons why the engine cannot send right now (empty = every gate is open). Used by the confirmation, the starter and the worker. */
export type SendingBlocker = 'SENDING_DISABLED' | 'BUDGET_ZERO' | 'NO_SENDER_ADDRESSES' | 'NO_UNSUBSCRIBE_SECRET' | 'NO_API_PUBLIC_URL';

export function sendingBlockers(config: CampaignRuntimeConfig): SendingBlocker[] {
  const out: SendingBlocker[] = [];
  if (!config.sendingEnabled) out.push('SENDING_DISABLED');
  if (config.dailyBudget <= 0) out.push('BUDGET_ZERO');
  if (config.allowedSenderAddresses.length === 0) out.push('NO_SENDER_ADDRESSES');
  if (!config.unsubscribeSecret) out.push('NO_UNSUBSCRIBE_SECRET');
  // The List-Unsubscribe one-click link needs an https public API URL: no mail without a working unsubscribe.
  if (!config.apiBaseUrl) out.push('NO_API_PUBLIC_URL');
  return out;
}

/** True only when a real send may happen. There is no other path: every sender of mail of the new engine checks this first. */
export const isSendingOpen = (config: CampaignRuntimeConfig): boolean => sendingBlockers(config).length === 0;

export const CAMPAIGN_ENV = Symbol('CAMPAIGN_ENV');

/** Injectable reader: the environment is read on every call (the operator can change it without code changes); tests inject a map. */
@Injectable()
export class CampaignConfigService {
  constructor(@Optional() @Inject(CAMPAIGN_ENV) private readonly env?: Record<string, string | undefined>) {}

  get(): CampaignRuntimeConfig {
    return readCampaignConfig(this.env ?? process.env);
  }
}
