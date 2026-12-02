import { Injectable, Optional } from '@nestjs/common';
import { RATE_RULES } from '../../common/rate-limit/rate-limit.rules';
import type { RateRule, Reservation } from '../../common/rate-limit/rate-limit.types';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { MarketingContactsError } from './marketing-contacts.errors';

export interface QuotaReservation {
  readonly request: Reservation;
  readonly rows: Reservation;
}

/**
 * M4-S4 (D-MKT-34) + M5-S2 (D-MKT-46) — Cumulative per-user quota for the recipients view: a number of requests per window AND a
 * number of rows per hour, so that paging through a big audience cannot become a mass extraction. It now lives in the DISTRIBUTED
 * limiter (Redis): it survives restarts and is shared by every instance. If the limiter is unavailable the view is BLOCKED (fail closed).
 * Cuota acumulativa por usuario sobre el limitador distribuido; sin Redis la vista se bloquea.
 */
@Injectable()
export class MarketingQuota {
  constructor(
    private readonly limiter: RateLimiterService,
    /** Rule overrides exist for the tests; Nest cannot inject interfaces, so they are @Optional and the real rules are the defaults. */
    @Optional() private readonly requestRule: RateRule = RATE_RULES.RECIPIENTS_REQUESTS,
    @Optional() private readonly rowsRule: RateRule = RATE_RULES.RECIPIENTS_ROWS,
  ) {}

  /** Reserves one request and `wantedRows` rows. A failed attempt (here or later) charges nothing once released. */
  async reserve(ctx: { tenantId: string; userId: string }, wantedRows: number): Promise<QuotaReservation> {
    const who = { tenantId: ctx.tenantId, subject: ctx.userId };
    const request = await this.limiter.consume(this.requestRule, who, 1);
    if (!request.ok) throw this.fail(request);
    const rows = await this.limiter.consume(this.rowsRule, who, wantedRows);
    if (!rows.ok) {
      await this.limiter.release(request.reservation);
      throw this.fail(rows);
    }
    return { request: request.reservation, rows: rows.reservation };
  }

  /** Charges the rows actually delivered (after the audit succeeded): the unused part of the reservation is given back. */
  async commit(reservation: QuotaReservation, delivered: number): Promise<void> {
    await this.limiter.settle(reservation.rows, delivered);
  }

  /** The attempt failed before delivering anything: nothing is charged. */
  async release(reservation: QuotaReservation): Promise<void> {
    await this.limiter.release(reservation.request);
    await this.limiter.release(reservation.rows);
  }

  private fail(decision: { ok: false; reason: 'LIMITED'; retryAfterSeconds: number } | { ok: false; reason: 'UNAVAILABLE' }): MarketingContactsError {
    return decision.reason === 'LIMITED' ? new MarketingContactsError('QUOTA_EXCEEDED', decision.retryAfterSeconds) : new MarketingContactsError('QUOTA_UNAVAILABLE');
  }
}
