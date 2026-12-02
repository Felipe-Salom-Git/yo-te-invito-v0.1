/**
 * M2 test double: in-memory Prisma for the contacts models (NOT PostgreSQL).
 * Models what the contact services rely on, so races and rollbacks can be exercised without a database:
 *  - READ COMMITTED reads (committed rows + the transaction's own writes), writes buffered until commit;
 *  - unique constraints with P2002 (pessimistic: a key claimed by another open transaction also conflicts);
 *  - `SELECT … FOR UPDATE` row locks (`$queryRaw`), released at commit/rollback;
 *  - the SQL CHECK constraints and composite tenant FKs of migration 20261202140000_contact_base, re-implemented here;
 *  - seeded scheduling jitter at every operation, to explore interleavings.
 * It does NOT prove the real SQL: that is the M2 integration QA (NO EJECUTADO).
 */
import { Prisma } from '@prisma/client';

type Row = Record<string, any>;
type Table = 'tenant' | 'user' | 'marketingStaffAccount' | 'scannerAccount' | 'contact' | 'contactIdentity' | 'contactInteraction';

const TABLES: Table[] = ['tenant', 'user', 'marketingStaffAccount', 'scannerAccount', 'contact', 'contactIdentity', 'contactInteraction'];

function matchValue(actual: unknown, cond: unknown): boolean {
  if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
    const c = cond as Row;
    if ('in' in c) return (c.in as unknown[]).includes(actual);
    if ('not' in c) return actual !== c.not;
    throw new Error(`fake prisma: unsupported condition ${JSON.stringify(cond)}`);
  }
  return (actual ?? null) === (cond ?? null);
}

function matches(row: Row, where: Row = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (k === 'NOT') {
      const list = Array.isArray(v) ? v : [v];
      if (list.some((w: Row) => matches(row, w))) return false;
      continue;
    }
    if (!matchValue(row[k], v)) return false;
  }
  return true;
}

function p2002(target: string[]) {
  return new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test', meta: { target } });
}

/** Unique keys of a row: [constraint name, key string, target fields]. Null members never collide (SQL semantics). */
function uniqueKeys(table: Table, r: Row): Array<[string, string[]]> {
  const out: Array<[string, string[]]> = [];
  const add = (name: string, fields: string[]) => {
    if (fields.some((f) => r[f] === null || r[f] === undefined)) return;
    out.push([`${table}|${name}|${fields.map((f) => String(r[f])).join('\u0001')}`, fields]);
  };
  if (table === 'contact') add('linkedUserId', ['linkedUserId']);
  if (table === 'contactIdentity') {
    add('email', ['tenantId', 'emailUniqueKey']);
    add('primary', ['contactId', 'primaryKey']);
    add('value', ['contactId', 'type', 'valueNormalized']);
  }
  if (table === 'contactInteraction') add('request', ['tenantId', 'sourceChannel', 'requestKey']);
  return out;
}

const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Re-implementation of the CHECK constraints of the migration (names match the SQL). */
function checkRow(table: Table, r: Row) {
  const fail = (name: string): never => {
    throw new Error(`CHECK violation: ${name}`);
  };
  if (table === 'contact') {
    if (r.birthDate && r.birthDate < new Date('1900-01-01T00:00:00Z')) fail('Contact_birthDate_min_check');
    if (r.fullName !== null && (r.fullName.trim() === '' || r.fullName.length > 200)) fail('Contact_text_check');
    if (r.city !== null && (r.city.trim() === '' || r.city.length > 120)) fail('Contact_text_check');
    if ((r.fullName === null) !== (r.fullNameTrust === null)) fail('Contact_trust_pairs_check');
    if ((r.city === null) !== (r.cityTrust === null)) fail('Contact_trust_pairs_check');
    if ((r.birthDate === null) !== (r.birthDateTrust === null)) fail('Contact_trust_pairs_check');
    if (r.linkedUserId !== null && (r.linkedAt === null || r.linkMethod === null)) fail('Contact_link_evidence_check');
    if (r.anonymizedAt !== null && (r.fullName || r.city || r.birthDate || r.linkedUserId)) fail('Contact_anonymized_check');
  }
  if (table === 'contactIdentity') {
    const activeEmail = r.type === 'EMAIL' && r.retiredAt === null;
    if (activeEmail !== (r.emailUniqueKey !== null)) fail('ContactIdentity_email_key_check');
    if (r.emailUniqueKey !== null && r.emailUniqueKey !== r.valueNormalized) fail('ContactIdentity_email_key_check');
    const activePrimary = r.isPrimary && r.retiredAt === null;
    if (activePrimary !== (r.primaryKey !== null)) fail('ContactIdentity_primary_key_check');
    if (r.primaryKey !== null && r.primaryKey !== r.type) fail('ContactIdentity_primary_key_check');
    if (r.isPrimary && r.retiredAt !== null) fail('ContactIdentity_primary_key_check');
    if ((r.verifiedAt === null) !== (r.verifiedVia === null)) fail('ContactIdentity_verification_check');
    if (r.verifiedVia !== null && r.type !== 'EMAIL') fail('ContactIdentity_verification_check');
    if (r.anonymizedAt === null) {
      const v: string = r.valueNormalized;
      const okEmail =
        r.type === 'EMAIL' && v === v.trim().toLowerCase() && /^[^\s@]+@[^\s@]+$/.test(v) && v.length <= 254;
      const okPhone = r.type === 'PHONE' && E164.test(v);
      if (!okEmail && !okPhone) fail('ContactIdentity_value_format_check');
    }
    if (r.anonymizedAt !== null && r.retiredAt === null) fail('ContactIdentity_anonymized_check');
  }
  if (table === 'contactInteraction') {
    const code = /^[A-Z][A-Z0-9_]{1,63}$/;
    if (r.requestKey.length < 8 || r.requestKey.length > 128) fail('ContactInteraction_structured_check');
    if (!code.test(r.kind) || !code.test(r.sourceChannel) || !code.test(r.outcome)) fail('ContactInteraction_structured_check');
    if (r.appliedFields.length > 16 || r.ignoredFields.length > 16) fail('ContactInteraction_structured_check');
  }
}

const DEFAULTS: Record<string, () => Row> = {
  tenant: () => ({ isActive: true, deletedAt: null }),
  user: () => ({
    email: null, emailVerified: null, firstName: 'N', lastName: 'N', phone: null, role: 'USER', status: 'ACTIVE',
    deletedAt: null, preferences: null,
  }),
  marketingStaffAccount: () => ({}),
  scannerAccount: () => ({}),
  contact: () => ({
    fullName: null, city: null, birthDate: null, fullNameTrust: null, cityTrust: null, birthDateTrust: null,
    linkedUserId: null, linkedAt: null, linkMethod: null, deletedAt: null, anonymizedAt: null,
  }),
  contactIdentity: () => ({
    emailUniqueKey: null, primaryKey: null, isPrimary: false, verifiedAt: null, verifiedVia: null,
    retiredAt: null, anonymizedAt: null, firstSeenAt: new Date(), lastSeenAt: new Date(),
  }),
  contactInteraction: () => ({
    sourceEntityType: null, sourceEntityId: null, appliedFields: [], ignoredFields: [], payloadHash: null,
    actorUserId: null, occurredAt: new Date(),
  }),
};

export interface FakeOptions {
  /** Seed of the scheduling jitter (each operation yields 0..3 times). 0 disables it. */
  seed?: number;
  /** Throws on the interaction insert of the next transaction(s) that reach it (rollback tests). */
  failInteractionCreate?: boolean;
}

export function createContactsFakePrisma(options: FakeOptions = {}) {
  const committed = new Map<Table, Map<string, Row>>(TABLES.map((t) => [t, new Map()]));
  const claims = new Map<string, { txId: number; done: Promise<void> }>();
  const locks = new Map<string, Promise<void>>();
  const state = { seq: 0, txSeq: 0, failInteractionCreate: options.failInteractionCreate ?? false, commits: 0, rollbacks: 0 };
  let rng = options.seed ?? 0;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) % 4294967296;
    return rng / 4294967296;
  };
  const jitter = async () => {
    if (!options.seed) return;
    const n = Math.floor(rand() * 4);
    for (let i = 0; i < n; i += 1) await new Promise<void>((r) => setImmediate(r));
  };

  class Ctx {
    id = ++state.txSeq;
    writes = new Map<Table, Map<string, Row | null>>(TABLES.map((t) => [t, new Map()]));
    claimed = new Set<string>();
    private finish!: () => void;
    done = new Promise<void>((r) => (this.finish = r));
    held: Array<() => void> = [];
    view(table: Table): Row[] {
      const merged = new Map(committed.get(table));
      for (const [id, row] of this.writes.get(table) as Map<string, Row | null>) {
        if (row === null) merged.delete(id);
        else merged.set(id, row);
      }
      return [...merged.values()];
    }
    find(table: Table, id: string): Row | undefined {
      return this.view(table).find((r) => r.id === id);
    }
    /** Like PostgreSQL: a key held by another open transaction makes this one WAIT; then it re-checks (P2002 if committed). */
    async claim(table: Table, r: Row, ignoreId?: string) {
      for (const [key, fields] of uniqueKeys(table, r)) {
        for (let guard = 0; ; guard += 1) {
          const clash = this.view(table).find((o) => o.id !== (ignoreId ?? r.id) && uniqueKeys(table, o).some(([k]) => k === key));
          if (clash) throw p2002(fields);
          const owner = claims.get(key);
          if (!owner || owner.txId === this.id) break;
          if (guard > 50) throw new Error('fake prisma: deadlock');
          await Promise.race([owner.done, new Promise<void>((_, rej) => setTimeout(() => rej(new Error('fake prisma: lock wait timeout')), 3000))]);
        }
        claims.set(key, { txId: this.id, done: this.done });
        this.claimed.add(key);
      }
    }
    release() {
      this.finish();
      for (const key of this.claimed) if (claims.get(key)?.txId === this.id) claims.delete(key);
      this.claimed.clear();
      this.held.forEach((r) => r());
      this.held = [];
    }
    commit() {
      for (const table of TABLES) {
        for (const [id, row] of this.writes.get(table) as Map<string, Row | null>) {
          const target = committed.get(table) as Map<string, Row>;
          if (row === null) target.delete(id);
          else target.set(id, row);
        }
      }
      state.commits += 1;
      this.release();
    }
    rollback() {
      state.rollbacks += 1;
      this.release();
    }
  }

  function fkCheck(ctx: Ctx, table: Table, r: Row) {
    if (table === 'contactIdentity' || table === 'contactInteraction') {
      const c = ctx.find('contact', r.contactId);
      if (!c || c.tenantId !== r.tenantId) throw new Error(`FK violation: ${table} -> Contact (contactId, tenantId)`);
    }
    if (table === 'contact' && !ctx.find('tenant', r.tenantId)) throw new Error('FK violation: Contact -> Tenant');
  }

  function model(ctx: Ctx, table: Table) {
    const clone = (r: Row) => structuredClone(r);
    return {
      findFirst: async ({ where }: Row = {}) => {
        await jitter();
        const found = ctx.view(table).find((r) => matches(r, where));
        return found ? clone(found) : null;
      },
      findMany: async ({ where, take }: Row = {}) => {
        await jitter();
        const rows = ctx.view(table).filter((r) => matches(r, where));
        return rows.slice(0, take ?? rows.length).map(clone);
      },
      create: async ({ data }: Row) => {
        await jitter();
        if (table === 'contactInteraction' && state.failInteractionCreate) throw new Error('injected interaction failure');
        const row: Row = { ...DEFAULTS[table](), ...data };
        row.id = row.id ?? `${table}-${++state.seq}`;
        row.createdAt = row.createdAt ?? new Date();
        row.updatedAt = new Date();
        fkCheck(ctx, table, row);
        checkRow(table, row);
        await ctx.claim(table, row);
        (ctx.writes.get(table) as Map<string, Row | null>).set(row.id, row);
        return clone(row);
      },
      update: async ({ where, data }: Row) => {
        await jitter();
        const current = ctx.find(table, where.id);
        if (!current) throw new Error(`update: ${table} ${where.id} not found`);
        const next: Row = { ...current, ...data, updatedAt: new Date() };
        fkCheck(ctx, table, next);
        checkRow(table, next);
        await ctx.claim(table, next, current.id);
        (ctx.writes.get(table) as Map<string, Row | null>).set(next.id, next);
        return clone(next);
      },
    };
  }

  function client(ctx: Ctx) {
    const c: Row = {};
    for (const t of TABLES) c[t] = model(ctx, t);
    c.$queryRaw = async (_strings: unknown, ...values: unknown[]) => {
      await jitter();
      const key = String(values[0]);
      const previous = locks.get(key) ?? Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((r) => (release = r));
      locks.set(key, previous.then(() => mine));
      await previous;
      ctx.held.push(release);
      return [];
    };
    return c;
  }

  const prisma: Row = {
    ...client(new Ctx()),
    $transaction: async (fn: (tx: Row) => Promise<unknown>) => {
      const ctx = new Ctx();
      try {
        const result = await fn(client(ctx));
        ctx.commit();
        return result;
      } catch (error) {
        ctx.rollback();
        throw error;
      }
    },
  };
  // Non-transactional calls autocommit.
  for (const t of TABLES) {
    for (const op of ['create', 'update'] as const) {
      const direct = prisma[t][op];
      prisma[t][op] = async (args: Row) => {
        const ctx = new Ctx();
        try {
          const r = await (model(ctx, t) as Row)[op](args);
          ctx.commit();
          return r;
        } catch (e) {
          ctx.rollback();
          throw e;
        } finally {
          void direct;
        }
      };
    }
  }

  const rows = (table: Table) => [...(committed.get(table) as Map<string, Row>).values()].map((r) => structuredClone(r));
  /** Seeds a committed row directly (fixtures). */
  const seed = (table: Table, data: Row) => {
    const row: Row = { ...DEFAULTS[table](), ...data };
    row.id = row.id ?? `${table}-${++state.seq}`;
    row.createdAt = row.createdAt ?? new Date();
    row.updatedAt = new Date();
    checkRow(table, row);
    (committed.get(table) as Map<string, Row>).set(row.id, row);
    return structuredClone(row);
  };
  const snapshot = () => JSON.stringify(TABLES.map((t) => rows(t)));
  return { prisma, state, rows, seed, snapshot };
}
