import { Injectable } from '@nestjs/common';
import { DOI_DEFAULT_PER_IDENTITY_PER_DAY, DOI_MAX_TTL_HOURS } from '@yo-te-invito/shared';

export interface DoubleOptInConfig {
  /** Independent switch of the confirmation e-mails (closed by default; D-MKT-61). */
  emailsEnabled: boolean;
  /** Requests (= e-mails) per tenant per 24 h across the whole system. 0 = nothing is requested nor sent. */
  dailyBudget: number;
  /** Per identity per 24 h (ceiling 3: the operator can only lower it). */
  perIdentityPerDay: number;
  /** Lifetime of the link (ceiling 48 h: the operator can only lower it). */
  ttlHours: number;
  /** Base URL of the public site where the confirmation page lives. */
  webAppUrl: string | null;
}

function intIn(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/** Pure reader (testable). Everything closed by default; invalid values fall back to the safe default. */
export function readDoubleOptInConfig(env: NodeJS.ProcessEnv): DoubleOptInConfig {
  let webAppUrl: string | null = null;
  const raw = (env.WEB_APP_URL ?? '').trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' || (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) webAppUrl = `${u.origin}`;
    } catch {
      webAppUrl = null;
    }
  }
  return {
    emailsEnabled: env.DOUBLE_OPT_IN_EMAILS_ENABLED === 'true',
    dailyBudget: intIn(env.DOUBLE_OPT_IN_DAILY_BUDGET, 0, 0, 10_000),
    perIdentityPerDay: intIn(env.DOUBLE_OPT_IN_PER_IDENTITY_PER_DAY, DOI_DEFAULT_PER_IDENTITY_PER_DAY, 1, DOI_DEFAULT_PER_IDENTITY_PER_DAY),
    ttlHours: intIn(env.DOUBLE_OPT_IN_TTL_HOURS, DOI_MAX_TTL_HOURS, 1, DOI_MAX_TTL_HOURS),
    webAppUrl,
  };
}

/** Requests can be made only when the switch is on, the budget is positive and the public URL is known. */
export function isDoubleOptInOpen(cfg: DoubleOptInConfig): boolean {
  return cfg.emailsEnabled && cfg.dailyBudget > 0 && cfg.webAppUrl !== null;
}

@Injectable()
export class DoubleOptInConfigService {
  get(): DoubleOptInConfig {
    return readDoubleOptInConfig(process.env);
  }
  isOpen(): boolean {
    return isDoubleOptInOpen(this.get());
  }
}
