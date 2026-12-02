import { Injectable } from '@nestjs/common';
import { RECIPIENTS_REQUESTS_PER_WINDOW, RECIPIENTS_ROWS_PER_HOUR, RECIPIENTS_WINDOW_MS } from '@yo-te-invito/shared';

export type QuotaDecision = { ok: true } | { ok: false; retryAfterSeconds: number };

/**
 * M4-S4 (D-MKT-34) — Cumulative per-user quota for the recipients view: a number of requests per window AND a number of rows
 * per hour, so that paging through a big audience cannot become a mass extraction. In memory, per instance (the same model as the
 * other limiters of the project); a persistent/distributed limiter is a known pending item and must be revisited before real data.
 * Cuota acumulativa por usuario: peticiones por ventana y filas por hora.
 */
@Injectable()
export class MarketingQuota {
  private readonly requests = new Map<string, number[]>();
  private readonly rows = new Map<string, Array<{ at: number; n: number }>>();

  constructor(
    private readonly maxRequests = RECIPIENTS_REQUESTS_PER_WINDOW,
    private readonly requestWindowMs = RECIPIENTS_WINDOW_MS,
    private readonly maxRows = RECIPIENTS_ROWS_PER_HOUR,
    private readonly rowsWindowMs = 3_600_000,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Checks (without consuming rows) whether `wantedRows` more rows may be delivered to `key`; consumes one request. */
  check(key: string, wantedRows: number): QuotaDecision {
    const t = this.now();
    const reqs = (this.requests.get(key) ?? []).filter((at) => t - at < this.requestWindowMs);
    if (reqs.length >= this.maxRequests) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((reqs[0] + this.requestWindowMs - t) / 1000)) };
    }
    const rows = (this.rows.get(key) ?? []).filter((r) => t - r.at < this.rowsWindowMs);
    const used = rows.reduce((sum, r) => sum + r.n, 0);
    if (used + wantedRows > this.maxRows) {
      return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil(((rows[0]?.at ?? t) + this.rowsWindowMs - t) / 1000)) };
    }
    reqs.push(t);
    this.requests.set(key, reqs);
    this.rows.set(key, rows);
    return { ok: true };
  }

  /** Records the rows actually delivered (after the audit succeeded). */
  commit(key: string, delivered: number): void {
    if (delivered <= 0) return;
    const list = this.rows.get(key) ?? [];
    list.push({ at: this.now(), n: delivered });
    this.rows.set(key, list);
  }
}
