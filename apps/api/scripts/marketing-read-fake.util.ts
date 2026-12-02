/**
 * M4 test double: READ facade over the in-memory Prisma of M2/M2.1 (NOT PostgreSQL). It adds the query features the Marketing
 * contacts service uses and the fake did not have: `contains`/`startsWith` (+ `mode`), `AND`/`OR`/`NOT`, relation filters
 * `some`/`none`, `orderBy`, `skip`/`take`, `count` and PostgreSQL-like NULL ordering. It also COUNTS every query so the tests can
 * prove that the number of queries does not grow with the page size (no N+1).
 * It does NOT prove the real SQL, the planner or the indexes: that is the integration QA (NO EJECUTADO).
 */
import type { Db } from './consent-fixture.util';

type Row = Record<string, any>;
type Rel = { table: string; fk: string };
const RELATIONS: Record<string, Record<string, Rel>> = {
  contact: {
    identities: { table: 'contactIdentity', fk: 'contactId' },
    commercialConsentEvents: { table: 'commercialConsentEvent', fk: 'contactId' },
    interactions: { table: 'contactInteraction', fk: 'contactId' },
    confirmationRequests: { table: 'contactConfirmationRequest', fk: 'contactId' },
  },
};

const time = (v: unknown) => (v instanceof Date ? v.getTime() : (v as number));

function matchField(actual: unknown, cond: unknown): boolean {
  if (cond === null || cond === undefined) return (actual ?? null) === null;
  if (typeof cond !== 'object' || cond instanceof Date) return time(actual) === time(cond);
  const c = cond as Row;
  const ci = c.mode === 'insensitive';
  const text = (v: unknown) => (ci ? String(v).toLowerCase() : String(v));
  for (const [op, val] of Object.entries(c)) {
    if (op === 'mode') continue;
    if (op === 'in') {
      if (!(val as unknown[]).includes(actual)) return false;
    } else if (op === 'not') {
      if (val === null ? actual === null || actual === undefined : (actual ?? null) === val) return false;
    } else if (op === 'contains') {
      if (actual == null || !text(actual).includes(text(val))) return false;
    } else if (op === 'startsWith') {
      if (actual == null || !text(actual).startsWith(text(val))) return false;
    } else if (op === 'gt') {
      if (actual == null || !(time(actual) > time(val))) return false;
    } else if (op === 'gte') {
      if (actual == null || !(time(actual) >= time(val))) return false;
    } else if (op === 'lt') {
      if (actual == null || !(time(actual) < time(val))) return false;
    } else if (op === 'lte') {
      if (actual == null || !(time(actual) <= time(val))) return false;
    } else {
      throw new Error(`marketing read fake: unsupported operator ${op}`);
    }
  }
  return true;
}

export function readFacade(db: Db) {
  const stats = { calls: 0, byTable: {} as Record<string, number>, reset() { this.calls = 0; this.byTable = {}; } };
  const rows = (table: string): Row[] => db.rows(table as never) as Row[];

  function matches(table: string, row: Row, where: Row = {}): boolean {
    for (const [k, v] of Object.entries(where)) {
      if (k === 'AND') {
        if (!(Array.isArray(v) ? v : [v]).every((w: Row) => matches(table, row, w))) return false;
      } else if (k === 'OR') {
        if (!(v as Row[]).some((w) => matches(table, row, w))) return false;
      } else if (k === 'NOT') {
        if ((Array.isArray(v) ? v : [v]).some((w: Row) => matches(table, row, w))) return false;
      } else if (RELATIONS[table]?.[k]) {
        const rel = RELATIONS[table][k];
        const children = rows(rel.table).filter((c) => c[rel.fk] === row.id && c.tenantId === row.tenantId);
        const cond = v as Row;
        if (cond.some && !children.some((c) => matches(rel.table, c, cond.some))) return false;
        if (cond.none && children.some((c) => matches(rel.table, c, cond.none))) return false;
      } else if (!matchField(row[k], v)) return false;
    }
    return true;
  }

  function sorter(orderBy: Row | Row[] | undefined) {
    const list = orderBy ? (Array.isArray(orderBy) ? orderBy : [orderBy]) : [];
    return (a: Row, b: Row) => {
      for (const o of list) {
        const [field, dir] = Object.entries(o)[0] as [string, 'asc' | 'desc'];
        const x = a[field] ?? null;
        const y = b[field] ?? null;
        if (x === y) continue;
        let r: number;
        if (x === null) r = 1; // PostgreSQL: NULLs are the largest value (last in ASC, first in DESC)
        else if (y === null) r = -1;
        else r = typeof x === 'string' ? x.localeCompare(y as string) : time(x) - time(y);
        if (r !== 0) return dir === 'desc' ? -r : r;
      }
      return 0;
    };
  }

  const bump = (table: string) => {
    stats.calls += 1;
    stats.byTable[table] = (stats.byTable[table] ?? 0) + 1;
  };

  function model(table: string) {
    const base = (db.prisma as Row)[table];
    const select = (r: Row, sel?: Row) => (sel ? Object.fromEntries(Object.keys(sel).filter((k) => sel[k]).map((k) => [k, structuredClone(r[k])])) : structuredClone(r));
    return {
      ...base,
      findMany: async ({ where, orderBy, skip, take, select: sel }: Row = {}) => {
        bump(table);
        const found = rows(table).filter((r) => matches(table, r, where)).sort(sorter(orderBy));
        return found.slice(skip ?? 0, take === undefined ? undefined : (skip ?? 0) + take).map((r) => select(r, sel));
      },
      findFirst: async ({ where, select: sel }: Row = {}) => {
        bump(table);
        const r = rows(table).find((x) => matches(table, x, where));
        return r ? select(r, sel) : null;
      },
      count: async ({ where }: Row = {}) => {
        bump(table);
        return rows(table).filter((r) => matches(table, r, where)).length;
      },
      create: async (args: Row) => {
        bump(`${table}.create`);
        return base.create(args);
      },
    };
  }

  const tables = ['tenant', 'user', 'marketingStaffAccount', 'scannerAccount', 'contact', 'contactIdentity', 'contactInteraction', 'consentTextVersion', 'commercialConsentEvent', 'userMarketingPreference', 'pendingConsentIntent', 'auditLog', 'marketingSegment', 'marketingEmailTemplate', 'marketingEmailTemplateVersion', 'marketingSender', 'marketingCampaign', 'marketingCampaignRecipient', 'contactConfirmationRequest', 'contactImport'];
  const prisma: Row = { $transaction: (db.prisma as Row).$transaction };
  for (const t of tables) if ((db.prisma as Row)[t]) prisma[t] = model(t);
  return { prisma, stats };
}
