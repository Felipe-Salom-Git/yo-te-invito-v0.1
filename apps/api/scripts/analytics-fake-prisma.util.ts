/**
 * M7-S2 — Minimal in-memory Prisma for the READ-ONLY analytics tests (count, findMany, findFirst, groupBy, aggregate). It is NOT
 * PostgreSQL: it only understands the operators the analytics services use (equality, null, not, in, gt/gte/lt/lte).
 * Any write method is deliberately missing, so a service that tried to write would fail the test.
 */
type Row = Record<string, unknown>;

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !(v instanceof Date) && !Array.isArray(v);
const norm = (v: unknown): any => (v instanceof Date ? v.getTime() : v); // eslint-disable-line @typescript-eslint/no-explicit-any

function matchField(value: unknown, cond: unknown): boolean {
  if (cond === null) return value === null || value === undefined;
  if (!isPlainObject(cond)) return norm(value) === norm(cond);
  for (const [op, arg] of Object.entries(cond)) {
    const v = norm(value);
    const a = norm(arg);
    if (op === 'not') {
      if (arg === null ? v === null || v === undefined : v === a) return false;
    } else if (op === 'in') {
      if (!(arg as unknown[]).map(norm).includes(v)) return false;
    } else {
      if (v === null || v === undefined) return false;
      if (op === 'gt' && !(v > (a as never))) return false;
      if (op === 'gte' && !(v >= (a as never))) return false;
      if (op === 'lt' && !(v < (a as never))) return false;
      if (op === 'lte' && !(v <= (a as never))) return false;
    }
  }
  return true;
}

const matches = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([k, cond]) => matchField(row[k], cond));

function sorted(rows: Row[], orderBy: unknown): Row[] {
  const o = Array.isArray(orderBy) ? orderBy[0] : orderBy;
  if (!isPlainObject(o)) return rows;
  const [field, dir] = Object.entries(o)[0] as [string, 'asc' | 'desc'];
  return [...rows].sort((x, y) => {
    const a = norm(x[field]) as never;
    const b = norm(y[field]) as never;
    return (a < b ? -1 : a > b ? 1 : 0) * (dir === 'desc' ? -1 : 1);
  });
}

const pick = (row: Row, select?: Record<string, boolean>): Row => (select ? Object.fromEntries(Object.entries(select).filter(([, on]) => on).map(([k]) => [k, row[k]])) : { ...row });

function sums(rows: Row[], spec: Record<string, boolean> = {}): Row {
  return Object.fromEntries(Object.keys(spec).map((f) => [f, rows.length === 0 ? null : rows.reduce((t, r) => t + (typeof r[f] === 'number' ? (r[f] as number) : 0), 0)]));
}

export interface FakeCalls {
  /** Every `select` the services used, per model: lets a test prove that no personal column is ever read. */
  selects: Array<{ model: string; select: string[] | null }>;
}

export function analyticsFakePrisma(tables: Record<string, Row[]>) {
  const calls: FakeCalls = { selects: [] };
  const model = (name: string) => {
    const rows = () => tables[name] ?? [];
    return {
      count: async ({ where }: { where?: Row } = {}) => rows().filter((r) => matches(r, where)).length,
      findFirst: async ({ where, orderBy, select }: { where?: Row; orderBy?: unknown; select?: Record<string, boolean> } = {}) => {
        calls.selects.push({ model: name, select: select ? Object.keys(select) : null });
        const hit = sorted(rows().filter((r) => matches(r, where)), orderBy)[0];
        return hit ? pick(hit, select) : null;
      },
      findMany: async ({ where, orderBy, select, take, distinct }: { where?: Row; orderBy?: unknown; select?: Record<string, boolean>; take?: number; distinct?: string[] } = {}) => {
        calls.selects.push({ model: name, select: select ? Object.keys(select) : null });
        let list = sorted(rows().filter((r) => matches(r, where)), orderBy);
        if (distinct) {
          const seen = new Set<string>();
          list = list.filter((r) => {
            const key = distinct.map((f) => String(norm(r[f]))).join('|');
            return seen.has(key) ? false : (seen.add(key), true);
          });
        }
        return (take === undefined ? list : list.slice(0, take)).map((r) => pick(r, select));
      },
      groupBy: async ({ by, where, _count, _sum, take }: { by: string[]; where?: Row; _count?: unknown; _sum?: Record<string, boolean>; orderBy?: unknown; take?: number }) => {
        const groups = new Map<string, Row[]>();
        for (const r of rows().filter((x) => matches(x, where))) {
          const key = by.map((f) => String(norm(r[f]))).join('|');
          groups.set(key, [...(groups.get(key) ?? []), r]);
        }
        const out = [...groups.values()].map((g) => ({
          ...Object.fromEntries(by.map((f) => [f, g[0][f]])),
          ...(_count ? { _count: { _all: g.length } } : {}),
          ...(_sum ? { _sum: sums(g, _sum) } : {}),
        }));
        return take === undefined ? out : out.slice(0, take);
      },
      aggregate: async ({ where, _count, _sum }: { where?: Row; _count?: unknown; _sum?: Record<string, boolean> }) => {
        const list = rows().filter((r) => matches(r, where));
        return { ...(_count ? { _count: { _all: list.length } } : {}), ...(_sum ? { _sum: sums(list, _sum) } : {}) };
      },
    };
  };
  const names = ['contact', 'commercialConsentEvent', 'marketingCampaign', 'marketingCampaignRecipient', 'contactConfirmationRequest', 'contactImport', 'userFavorite', 'userExpectedEvent', 'userProducerFollow', 'userGastroFollow', 'gastroDiscountClaim', 'activityCouponClaim', 'review'];
  const prisma = Object.fromEntries(names.map((n) => [n, model(n)])) as Record<string, ReturnType<typeof model>>;
  return { prisma, calls };
}
