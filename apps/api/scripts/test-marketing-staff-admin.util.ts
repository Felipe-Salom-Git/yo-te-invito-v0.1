/**
 * M1-S3 — UNIT tests (in-memory Prisma double; no PostgreSQL, no HTTP) for the ADMIN lifecycle of
 * internal MARKETING staff accounts (D-MKT-8).
 * Pruebas UNITARIAS (Prisma en memoria; sin PostgreSQL ni HTTP) del ciclo de vida de staff MARKETING.
 *
 * Covers: ADMIN-only wiring, tenant isolation, strict inputs (no escalation), passwords, lifecycle states,
 * session revocation, logical delete + username reuse, audit integrity, generic admin paths blocked.
 * NOT covered (needs migrated PostgreSQL + HTTP): see docs/audits/M1_S3_MARKETING_STAFF_ACCOUNTS.md.
 *
 * Run: pnpm --filter api run test:marketing-staff-admin
 */
import 'reflect-metadata';
import * as crypto from 'crypto';
import { ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import {
  Role,
  createMarketingStaffBodySchema,
  deriveMarketingStaffAccessState,
  resetMarketingStaffPasswordBodySchema,
  updateMarketingStaffBodySchema,
} from '@yo-te-invito/shared';
import { JwtOrDevAuthGuard } from '../src/auth/jwt-or-dev-auth.guard';
import { REQUIRE_ROLES_KEY, RolesGuard } from '../src/common/guards/roles.guard';
import { AdminMarketingStaffController } from '../src/modules/admin-marketing-staff/admin-marketing-staff.controller';
import { AdminMarketingStaffService } from '../src/modules/admin-marketing-staff/admin-marketing-staff.service';
import { assertNoCredentialKeys, writeStaffAudit } from '../src/modules/admin-marketing-staff/marketing-staff-audit.util';
import { AdminDeepDeleteService } from '../src/modules/admin/admin-deep-delete.service';
import { AdminUsersService } from '../src/modules/admin/admin-users.service';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function rejects(fn: () => Promise<unknown>, ctor: new (...a: never[]) => Error, msg: string) {
  try {
    await fn();
  } catch (e) {
    assert(e instanceof ctor, `${msg} (got ${(e as Error)?.constructor?.name})`);
    return;
  }
  throw new Error(`FAIL: ${msg} (did not throw)`);
}

type AnyRow = Record<string, any>;

/** In-memory Prisma double covering exactly what the staff service uses. */
function createFakePrisma() {
  const users: AnyRow[] = [];
  const staff: AnyRow[] = [];
  const sessions: AnyRow[] = [];
  const audit: AnyRow[] = [];
  const state = { seq: 0, failNextUserCreateWithP2002: false, failAudit: false };
  const snapshot = () => structuredClone({ users, staff, sessions, audit });
  const restore = (s: ReturnType<typeof snapshot>) => {
    users.splice(0, users.length, ...s.users);
    staff.splice(0, staff.length, ...s.staff);
    sessions.splice(0, sessions.length, ...s.sessions);
    audit.splice(0, audit.length, ...s.audit);
  };
  const locks = new Map<string, Promise<void>>();
  /** Random yields to provoke interleavings between concurrent operations. */
  const jitter = () => new Promise<void>((r) => setTimeout(r, Math.floor(Math.random() * 3)));

  const matches = (row: AnyRow, where: AnyRow): boolean =>
    Object.entries(where).every(([k, v]) => {
      if (k === 'OR') return (v as AnyRow[]).some((w) => matches(row, w));
      if (k === 'user') return matches(row.user ?? {}, v);
      const actual = row[k];
      if (v !== null && typeof v === 'object' && !(v instanceof Date)) {
        if ('not' in v) return v.not === null ? actual !== null && actual !== undefined : actual !== v.not;
        if ('contains' in v) return String(actual ?? '').toLowerCase().includes(String(v.contains).toLowerCase());
        throw new Error('fake prisma: unsupported where operator ' + JSON.stringify(v));
      }
      return (actual ?? null) === (v ?? null);
    });

  const withUser = (a: AnyRow) => {
    const u = users.find((x) => x.id === a.userId)!;
    return {
      ...a,
      user: { username: u.username, firstName: u.firstName, lastName: u.lastName, status: u.status, deletedAt: u.deletedAt, role: u.role },
    };
  };

  const prisma: AnyRow = {
    user: {
      findFirst: async ({ where }: AnyRow) => users.find((u) => matches(u, where)) ?? null,
      create: async ({ data }: AnyRow) => {
        const dup = data.username && users.some((u) => u.username === data.username);
        if (dup || state.failNextUserCreateWithP2002) {
          state.failNextUserCreateWithP2002 = false;
          throw new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' });
        }
        const row = { id: `u${++state.seq}`, deletedAt: null, sessionsRevokedAt: null, ...data };
        users.push(row);
        return row;
      },
      update: async ({ where, data }: AnyRow) => {
        await jitter();
        return Object.assign(users.find((u) => u.id === where.id)!, data);
      },
      updateMany: async ({ where, data }: AnyRow) => {
        users.filter((u) => matches(u, where)).forEach((u) => Object.assign(u, data));
        return { count: 1 };
      },
    },
    auditLog: {
      create: async ({ data }: AnyRow) => {
        if (state.failAudit) throw new Error('AUDIT_WRITE_FAILED');
        audit.push({ ...data });
        return data;
      },
    },
    authSession: {
      updateMany: async ({ where, data }: AnyRow) => {
        sessions.filter((s) => matches(s, where)).forEach((s) => Object.assign(s, data));
        return { count: 1 };
      },
    },
    marketingStaffAccount: {
      findFirst: async ({ where }: AnyRow) => {
        await jitter();
        const hit = staff.map(withUser).find((a) => matches(a, where));
        return hit ? { ...hit, user: { ...hit.user } } : null;
      },
      create: async ({ data }: AnyRow) => {
        const row = { id: `s${++state.seq}`, accessRevokedAt: null, accessRevokedByUserId: null, accessRevokedReason: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        staff.push(row);
        return withUser(row);
      },
      update: async ({ where, data }: AnyRow) => {
        await jitter();
        return Object.assign(staff.find((a) => a.userId === where.userId)!, data, { updatedAt: new Date() });
      },
      count: async ({ where }: AnyRow) => staff.map(withUser).filter((a) => matches(a, where)).length,
      findMany: async ({ where, skip = 0, take = 100 }: AnyRow) =>
        staff.map(withUser).filter((a) => matches(a, where)).slice(skip, skip + take),
    },
    $transaction: async (arg: unknown) => {
      if (Array.isArray(arg)) return Promise.all(arg);
      // Interactive transaction: `$queryRaw` (SELECT … FOR UPDATE) takes a per-account lock held until the tx ends.
      const held: Array<() => void> = [];
      // Rollback point: taken at tx start and refreshed once the row lock is held (writes only happen after it).
      let rollbackPoint = snapshot();
      const tx: AnyRow = Object.create(prisma);
      tx.$queryRaw = async (_strings: unknown, ...values: unknown[]) => {
        if (process.env.FAKE_PRISMA_DISABLE_LOCKS === '1') return [];
        const key = String(values[0]);
        const previous = locks.get(key) ?? Promise.resolve();
        let release!: () => void;
        const mine = new Promise<void>((r) => (release = r));
        locks.set(key, previous.then(() => mine));
        await previous;
        held.push(release);
        rollbackPoint = snapshot();
        return [];
      };
      try {
        return await (arg as (t: AnyRow) => Promise<unknown>)(tx);
      } catch (error) {
        restore(rollbackPoint); // an error inside the transaction undoes ALL its writes (state + audit)
        throw error;
      } finally {
        held.forEach((r) => r());
      }
    },
  };
  return { prisma, users, staff, sessions, state, audit };
}

function verifyScrypt(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  return crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64).toString('hex') === hashHex;
}

const ADMIN_A = { id: 'admin-a', tenantId: 'tenant-a', role: Role.ADMIN };
const ADMIN_B = { id: 'admin-b', tenantId: 'tenant-b', role: Role.ADMIN };
const GOOD_PASSWORD = 'Correct-Horse-Battery-9';

async function testControllerWiringAndRoles() {
  const guards = Reflect.getMetadata('__guards__', AdminMarketingStaffController) as unknown[];
  assert(guards[0] === JwtOrDevAuthGuard && guards[1] === RolesGuard, 'controller: JwtOrDevAuthGuard + RolesGuard at class level');
  assert(JSON.stringify(Reflect.getMetadata(REQUIRE_ROLES_KEY, AdminMarketingStaffController)) === JSON.stringify([Role.ADMIN]), 'controller is @RequireRole(ADMIN) only');

  const proto = AdminMarketingStaffController.prototype as unknown as Record<string, unknown>;
  const handlers = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
  assert(handlers.length === 9, 'exactly 9 handlers (list, create, getOne, update, suspend, reactivate, revoke, password, remove)');
  for (const name of handlers) {
    const fn = proto[name] as object;
    assert(Reflect.getMetadata('method', fn) !== undefined, `handler ${name} is a routed method under the class-level guard`);
    assert(Reflect.getMetadata(REQUIRE_ROLES_KEY, fn) === undefined, `handler ${name} does not loosen the class-level role`);
  }
  for (const name of ['create', 'resetPassword']) {
    const headers = Reflect.getMetadata('__headers__', proto[name] as object) as Array<{ name: string; value: string }>;
    assert(headers?.some((h) => h.name === 'Cache-Control' && h.value === 'no-store'), `${name} responds with Cache-Control: no-store`);
  }

  const reflector = new Reflector();
  const rolesGuard = new RolesGuard(reflector);
  for (const role of Object.values(Role)) {
    const ctx = {
      getHandler: () => proto.create,
      getClass: () => AdminMarketingStaffController,
      switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
    } as unknown as ExecutionContext;
    if (role === Role.ADMIN) assert(rolesGuard.canActivate(ctx) === true, 'staff admin endpoints: ADMIN allowed');
    else {
      let denied = false;
      try { rolesGuard.canActivate(ctx); } catch (e) { denied = e instanceof ForbiddenException; }
      assert(denied, `staff admin endpoints: ${role} denied (403)`);
    }
  }
  const noUser = { getHandler: () => proto.create, getClass: () => AdminMarketingStaffController, switchToHttp: () => ({ getRequest: () => ({}) }) } as unknown as ExecutionContext;
  let unauth = false;
  try { rolesGuard.canActivate(noUser); } catch (e) { unauth = e instanceof UnauthorizedException; }
  assert(unauth, 'staff admin endpoints: no identity → 401');
}

function testStrictInputs() {
  const base = { username: 'Ana.Mk', firstName: 'Ana', lastName: 'Mk' };
  const parsed = createMarketingStaffBodySchema.safeParse({ ...base, password: GOOD_PASSWORD });
  assert(parsed.success && parsed.data.username === 'ana.mk', 'create: valid body accepted, username normalized to lowercase');
  assert(createMarketingStaffBodySchema.safeParse({ ...base, generatePassword: true }).success, 'create: generated password request accepted');
  assert(!createMarketingStaffBodySchema.safeParse({ ...base, password: 'short-pass' }).success, 'create: password under 12 chars rejected');
  assert(createMarketingStaffBodySchema.safeParse({ ...base, password: 'x'.repeat(12) }).success, 'create: exactly 12 chars accepted');
  assert(!createMarketingStaffBodySchema.safeParse(base).success, 'create: neither password nor generatePassword rejected');
  assert(!createMarketingStaffBodySchema.safeParse({ ...base, password: GOOD_PASSWORD, generatePassword: true }).success, 'create: both password and generatePassword rejected');
  assert(!createMarketingStaffBodySchema.safeParse({ ...base, username: 'a@b.com', password: GOOD_PASSWORD }).success, 'create: email-like username rejected');
  for (const extra of [{ role: 'ADMIN' }, { tenantId: 'tenant-b' }, { email: 'x@y.com' }, { status: 'ACTIVE' }, { emailVerified: true }]) {
    assert(!createMarketingStaffBodySchema.safeParse({ ...base, password: GOOD_PASSWORD, ...extra }).success, `create: unknown field ${Object.keys(extra)[0]} rejected (strict, no escalation/tenant injection)`);
  }
  assert(!updateMarketingStaffBodySchema.safeParse({ role: 'ADMIN' }).success, 'update: role/other fields rejected');
  assert(!updateMarketingStaffBodySchema.safeParse({}).success, 'update: empty body rejected');
  assert(!resetMarketingStaffPasswordBodySchema.safeParse({ password: 'short' }).success, 'reset: short password rejected');
  assert(!resetMarketingStaffPasswordBodySchema.safeParse({}).success, 'reset: needs a password source');
  assert(deriveMarketingStaffAccessState({ userStatus: 'SUSPENDED', userDeletedAt: null, accessRevokedAt: new Date() }) === 'REVOKED', 'state: REVOKED takes precedence over SUSPENDED');
  assert(deriveMarketingStaffAccessState({ userStatus: 'DELETED', userDeletedAt: new Date(), accessRevokedAt: new Date() }) === 'DELETED', 'state: DELETED takes precedence over REVOKED');
}

async function testLifecycle() {
  const db = createFakePrisma();
  const svc = new AdminMarketingStaffService(db.prisma as never);
  const auditLog = db.audit;
  const dump = () => JSON.stringify([auditLog, db.users.map((u) => ({ ...u, passwordHash: undefined })), db.staff]);

  // ── create with an ADMIN-defined password
  const created = await svc.create(ADMIN_A, { username: 'ana.mk', firstName: 'Ana', lastName: 'Mk', password: GOOD_PASSWORD });
  const u1 = db.users[0];
  assert(u1.role === Role.MARKETING && u1.email === null && u1.status === 'ACTIVE' && u1.tenantId === 'tenant-a', 'create: new MARKETING user, email null, ACTIVE, tenant from the ADMIN');
  assert(u1.emailVerified instanceof Date, 'create: administrative enablement sets emailVerified (needed by login, no SMTP)');
  assert(u1.passwordHash !== GOOD_PASSWORD && verifyScrypt(GOOD_PASSWORD, u1.passwordHash), 'create: only a scrypt hash is stored and it verifies');
  assert(created.state === 'ACTIVE' && !('generatedPassword' in created), 'create: ACTIVE, and an admin-defined password is NOT echoed back');
  assert(db.staff[0].createdByUserId === 'admin-a' && db.staff[0].adminEnabledByUserId === 'admin-a' && db.staff[0].adminEnabledAt instanceof Date, 'create: administrative enablement recorded (who/when)');
  const createdAudit = auditLog.find((a) => a.action === 'MARKETING_USER_CREATED')!;
  assert(createdAudit.metadata.emailVerification === 'ADMIN_ENABLED_NOT_OWNERSHIP_PROOF', 'audit: enablement recorded as administrative, not ownership proof');
  assert(!dump().includes(GOOD_PASSWORD), 'audit/store: the password never appears');

  // ── generated password: shown once, hashed, never audited
  const gen = await svc.create(ADMIN_A, { username: 'bea.mk', firstName: 'Bea', lastName: 'Mk', generatePassword: true });
  assert(typeof gen.generatedPassword === 'string' && gen.generatedPassword.length >= 24, 'create: generated password has ≥ 24 chars (CSPRNG)');
  assert(verifyScrypt(gen.generatedPassword!, db.users[1].passwordHash), 'create: generated password verifies against the stored hash only');
  assert(!dump().includes(gen.generatedPassword!), 'generated password is absent from audit and storage in clear');
  assert(!('generatedPassword' in (await svc.getOne('tenant-a', gen.userId))), 'generated password is not retrievable afterwards');
  const g2 = await svc.create(ADMIN_A, { username: 'cai.mk', firstName: 'Cai', lastName: 'Mk', generatePassword: true });
  assert(g2.generatedPassword !== gen.generatedPassword, 'generated passwords are unique per account');

  // ── username conflicts
  await rejects(() => svc.create(ADMIN_A, { username: 'ana.mk', firstName: 'X', lastName: 'Y', password: GOOD_PASSWORD }), ConflictException, 'create: duplicate username → 409');
  db.state.failNextUserCreateWithP2002 = true;
  await rejects(() => svc.create(ADMIN_A, { username: 'new.name', firstName: 'X', lastName: 'Y', password: GOOD_PASSWORD }), ConflictException, 'create: concurrent duplicate (P2002) → 409');

  // ── tenant isolation
  for (const [label, fn] of [
    ['getOne', () => svc.getOne('tenant-b', created.userId)],
    ['update', () => svc.update(ADMIN_B, created.userId, { firstName: 'Z' })],
    ['suspend', () => svc.suspend(ADMIN_B, created.userId)],
    ['reactivate', () => svc.reactivate(ADMIN_B, created.userId)],
    ['revoke', () => svc.revoke(ADMIN_B, created.userId, {})],
    ['resetPassword', () => svc.resetPassword(ADMIN_B, created.userId, { password: GOOD_PASSWORD })],
    ['remove', () => svc.remove(ADMIN_B, created.userId)],
  ] as const) {
    await rejects(fn, NotFoundException, `tenant isolation: ADMIN of another tenant cannot ${label} (404)`);
  }
  assert((await svc.list('tenant-b', { page: 1, limit: 20 })).items.length === 0, 'tenant isolation: list of another tenant is empty');
  assert((await svc.list('tenant-a', { page: 1, limit: 20 })).items.length === 3, 'list: own tenant sees its 3 accounts');
  assert(db.users[0].status === 'ACTIVE' && db.users[0].passwordHash !== null, 'tenant isolation: failed cross-tenant calls changed nothing');

  // ── non-MARKETING users are never reachable through the staff endpoints
  db.users.push({ id: 'plain', tenantId: 'tenant-a', role: Role.USER, status: 'ACTIVE', username: 'plain', firstName: 'P', lastName: 'U', deletedAt: null, passwordHash: 'x' });
  db.staff.push({ id: 'fake', tenantId: 'tenant-a', userId: 'plain', adminEnabledAt: new Date(), accessRevokedAt: null, createdAt: new Date(), updatedAt: new Date() });
  await rejects(() => svc.suspend(ADMIN_A, 'plain'), NotFoundException, 'staff endpoints cannot act on a non-MARKETING user (no conversion/escalation)');
  db.staff.pop();
  db.users.pop();

  // ── update, suspend, reactivate
  const upd = await svc.update(ADMIN_A, created.userId, { firstName: 'Ana María' });
  assert(upd.firstName === 'Ana María' && upd.username === 'ana.mk', 'update: names editable, username immutable');
  db.sessions.push({ id: 'sess1', userId: created.userId, revokedAt: null, revokeReason: null });
  const susp = await svc.suspend(ADMIN_A, created.userId);
  assert(susp.state === 'SUSPENDED' && db.users[0].status === 'SUSPENDED', 'suspend: ACTIVE → SUSPENDED');
  assert(db.sessions[0].revokedAt instanceof Date && db.sessions[0].revokeReason === 'USER_SUSPENDED' && db.users[0].sessionsRevokedAt instanceof Date, 'suspend: existing sessions revoked');
  await rejects(() => svc.suspend(ADMIN_A, created.userId), ConflictException, 'suspend twice → 409');
  assert((await svc.reactivate(ADMIN_A, created.userId)).state === 'ACTIVE', 'reactivate: SUSPENDED → ACTIVE');
  await rejects(() => svc.reactivate(ADMIN_A, created.userId), ConflictException, 'reactivate an ACTIVE account → 409');

  // ── password reset invalidates sessions, never audits the secret
  db.sessions.push({ id: 'sess2', userId: created.userId, revokedAt: null, revokeReason: null });
  const oldHash = db.users[0].passwordHash;
  const reset = await svc.resetPassword(ADMIN_A, created.userId, { generatePassword: true });
  assert(db.users[0].passwordHash !== oldHash && verifyScrypt(reset.generatedPassword!, db.users[0].passwordHash), 'reset: new hash replaces the old one');
  assert(db.sessions[1].revokeReason === 'PASSWORD_RESET', 'reset: sessions invalidated (PASSWORD_RESET)');
  assert(auditLog.some((a) => a.action === 'MARKETING_USER_PASSWORD_SET') && !dump().includes(reset.generatedPassword!), 'reset: audited without the password');

  // ── revocation: permanent, role stays MARKETING (never USER)
  db.sessions.push({ id: 'sess3', userId: created.userId, revokedAt: null, revokeReason: null });
  const rev = await svc.revoke(ADMIN_A, created.userId, { reason: 'Fin de contrato' });
  assert(rev.state === 'REVOKED' && rev.accessRevokedReason === 'Fin de contrato', 'revoke: REVOKED with reason');
  assert(db.users[0].role === Role.MARKETING, 'revoke: role is NOT converted to USER');
  assert(db.staff[0].accessRevokedByUserId === 'admin-a' && db.users[0].status === 'SUSPENDED', 'revoke: who recorded, user also denied by status');
  assert(db.sessions[2].revokeReason === 'ADMIN_REVOKED', 'revoke: sessions invalidated (ADMIN_REVOKED)');
  await rejects(() => svc.reactivate(ADMIN_A, created.userId), ConflictException, 'revoked account cannot be reactivated (permanent)');
  await rejects(() => svc.revoke(ADMIN_A, created.userId, {}), ConflictException, 'revoking twice → 409');
  await rejects(() => svc.resetPassword(ADMIN_A, created.userId, { password: GOOD_PASSWORD }), ConflictException, 'revoked account: password cannot be reset');
  await rejects(() => svc.update(ADMIN_A, created.userId, { firstName: 'Q' }), ConflictException, 'revoked account: cannot be edited');
  await rejects(() => svc.suspend(ADMIN_A, created.userId), ConflictException, 'revoked account: cannot be suspended');

  // ── logical delete frees the username without linking the new account to the old one
  db.sessions.push({ id: 'sess4', userId: created.userId, revokedAt: null, revokeReason: null });
  const del = await svc.remove(ADMIN_A, created.userId);
  const dead = db.users[0];
  assert(del.state === 'DELETED' && dead.status === 'DELETED' && dead.deletedAt instanceof Date, 'delete: logical, state DELETED with deletedAt');
  assert(dead.passwordHash === null && dead.username === null, 'delete: password hash invalidated and username released');
  assert(db.sessions[3].revokeReason === 'USER_DELETED', 'delete: sessions revoked');
  assert(db.users.length === 3 && db.staff.length === 3, 'delete: no physical deletion (rows preserved)');
  const deletedAudit = auditLog.find((a) => a.action === 'MARKETING_USER_DELETED')!;
  assert(deletedAudit.before.username === 'ana.mk' && deletedAudit.entityId === created.userId, 'audit: delete snapshot keeps the former username and the account id');
  await rejects(() => svc.remove(ADMIN_A, created.userId), ConflictException, 'delete twice → 409');
  await rejects(() => svc.resetPassword(ADMIN_A, created.userId, { password: GOOD_PASSWORD }), ConflictException, 'deleted account: no credential changes');

  const again = await svc.create(ADMIN_A, { username: 'ana.mk', firstName: 'Ana', lastName: 'Nueva', password: GOOD_PASSWORD });
  assert(again.username === 'ana.mk' && again.userId !== created.userId && again.accountId !== created.accountId, 'username reuse: brand-new user and staff account ids');
  assert(again.state === 'ACTIVE' && again.accessRevokedAt === null && again.accessRevokedReason === null, 'username reuse: the new account does NOT inherit the revoked/deleted state');
  assert(db.staff[0].userId === created.userId && db.users[0].deletedAt instanceof Date && db.users[0].username === null, 'username reuse: the old account stays deleted and unlinked');
  assert(auditLog.filter((a) => a.entityId === created.userId).every((a) => a.entityId !== again.userId), 'audit: history stays bound to the old account id only');
  assert(!dump().includes(GOOD_PASSWORD), 'no password in any audit/state after the full lifecycle');

  // ── list filters by derived state
  const states = (await svc.list('tenant-a', { page: 1, limit: 50, state: 'DELETED' })).items.map((i) => i.userId);
  assert(states.length === 1 && states[0] === created.userId, 'list: state filter DELETED returns only the deleted account');
  assert((await svc.list('tenant-a', { page: 1, limit: 50, state: 'ACTIVE' })).items.length === 3, 'list: state filter ACTIVE');
  assert(!JSON.stringify(await svc.list('tenant-a', { page: 1, limit: 50 })).match(/passwordHash|email/i), 'list: never exposes hashes or email');
}

async function testConcurrentTransitionsKeepInvariants() {
  const scenarios: Array<[string, (s: AdminMarketingStaffService, id: string) => Array<Promise<unknown>>, string]> = [
    ['reactivate || revoke on a SUSPENDED account', (s, id) => [s.reactivate(ADMIN_A, id), s.revoke(ADMIN_A, id, {})], 'REVOKED'],
    ['reactivate || remove on a SUSPENDED account', (s, id) => [s.reactivate(ADMIN_A, id), s.remove(ADMIN_A, id)], 'DELETED'],
    ['revoke || revoke', (s, id) => [s.revoke(ADMIN_A, id, {}), s.revoke(ADMIN_A, id, {})], 'REVOKED'],
    ['remove || remove', (s, id) => [s.remove(ADMIN_A, id), s.remove(ADMIN_A, id)], 'DELETED'],
    ['reactivate || reactivate', (s, id) => [s.reactivate(ADMIN_A, id), s.reactivate(ADMIN_A, id)], 'ACTIVE'],
  ];
  for (const [label, run, finalState] of scenarios) {
    let violations = 0;
    let doubleWins = 0;
    const TRIALS = 25;
    for (let i = 0; i < TRIALS; i += 1) {
      const db = createFakePrisma();
      const svc = new AdminMarketingStaffService(db.prisma as never);
      const acc = await svc.create(ADMIN_A, { username: `u${i}`, firstName: 'A', lastName: 'B', password: GOOD_PASSWORD });
      await svc.suspend(ADMIN_A, acc.userId);
      const results = await Promise.allSettled(run(svc, acc.userId));
      const user = db.users[0];
      const revoked = db.staff[0].accessRevokedAt !== null;
      // Invariants: a REVOKED or DELETED account must never be ACTIVE again.
      if (user.status === 'ACTIVE' && (revoked || user.deletedAt !== null)) violations += 1;
      const final = (await svc.getOne('tenant-a', acc.userId).catch(() => null))?.state;
      if (final !== finalState) violations += 1;
      const wins = results.filter((r) => r.status === 'fulfilled').length;
      if ((label === 'revoke || revoke' || label === 'remove || remove') && wins !== 1) doubleWins += 1;
    }
    assert(violations === 0 && doubleWins === 0, `concurrency: ${label} → always ${finalState}, no resurrection, single winner for duplicates (${TRIALS} interleavings)`);
  }
}

async function testAuditFailureIsAtomic() {
  const GEN = { generatePassword: true } as const;
  const operations: Array<[string, 'ACTIVE' | 'SUSPENDED', (s: AdminMarketingStaffService, id: string) => Promise<unknown>]> = [
    ['update', 'ACTIVE', (s, id) => s.update(ADMIN_A, id, { firstName: 'Cambiado' })],
    ['suspend', 'ACTIVE', (s, id) => s.suspend(ADMIN_A, id)],
    ['reactivate', 'SUSPENDED', (s, id) => s.reactivate(ADMIN_A, id)],
    ['revoke', 'ACTIVE', (s, id) => s.revoke(ADMIN_A, id, { reason: 'motivo' })],
    ['resetPassword (generated)', 'ACTIVE', (s, id) => s.resetPassword(ADMIN_A, id, GEN)],
    ['resetPassword (admin-defined)', 'ACTIVE', (s, id) => s.resetPassword(ADMIN_A, id, { password: GOOD_PASSWORD })],
    ['remove', 'ACTIVE', (s, id) => s.remove(ADMIN_A, id)],
  ];
  for (const [label, prep, run] of operations) {
    const db = createFakePrisma();
    const svc = new AdminMarketingStaffService(db.prisma as never);
    const acc = await svc.create(ADMIN_A, { username: 'atomic.mk', firstName: 'A', lastName: 'B', password: GOOD_PASSWORD });
    if (prep === 'SUSPENDED') await svc.suspend(ADMIN_A, acc.userId);
    db.sessions.push({ id: 'live', userId: acc.userId, revokedAt: null, revokeReason: null });
    const before = JSON.stringify({ users: db.users, staff: db.staff, sessions: db.sessions, audit: db.audit });

    db.state.failAudit = true;
    let failure: unknown;
    let returned: unknown;
    try {
      returned = await run(svc, acc.userId);
    } catch (e) {
      failure = e;
    }
    assert((failure as Error)?.message === 'AUDIT_WRITE_FAILED' && returned === undefined, `atomicity: ${label} fails as a whole when the audit write fails (nothing is returned)`);
    const after = JSON.stringify({ users: db.users, staff: db.staff, sessions: db.sessions, audit: db.audit });
    assert(after === before, `atomicity: ${label} leaves the account, sessions and audit exactly as before (full rollback)`);
    assert(!String((failure as Error)?.stack ?? '').includes(GOOD_PASSWORD), `atomicity: ${label} error carries no credentials`);

    db.state.failAudit = false;
    const auditBefore = db.audit.length;
    const retried = (await run(svc, acc.userId)) as { generatedPassword?: string } | undefined;
    assert(db.audit.length === auditBefore + 1, `atomicity: ${label} retried after the failure completes once, with exactly one audit row`);
    if (label === 'resetPassword (generated)') {
      assert(typeof retried?.generatedPassword === 'string', 'atomicity: the generated password is disclosed only by the successful attempt');
      assert(!JSON.stringify(db.audit).includes(retried!.generatedPassword!), 'atomicity: the generated password never reaches the audit');
    }
  }

  // create: a failing audit write leaves no user, no staff account and no reserved username.
  const db = createFakePrisma();
  const svc = new AdminMarketingStaffService(db.prisma as never);
  db.state.failAudit = true;
  let created: unknown;
  try {
    created = await svc.create(ADMIN_A, { username: 'atomic.new', firstName: 'A', lastName: 'B', ...GEN });
  } catch (e) {
    assert((e as Error).message === 'AUDIT_WRITE_FAILED', 'atomicity: create fails with the audit error');
  }
  assert(created === undefined && db.users.length === 0 && db.staff.length === 0 && db.audit.length === 0, 'atomicity: failed create leaves no user, staff account or audit row (the password was never disclosed)');
  db.state.failAudit = false;
  const ok = await svc.create(ADMIN_A, { username: 'atomic.new', firstName: 'A', lastName: 'B', ...GEN });
  assert(ok.state === 'ACTIVE' && typeof ok.generatedPassword === 'string' && db.audit.length === 1, 'atomicity: the same username can be created right after the failed attempt');

  // lost response after a SUCCESSFUL commit → safe recovery: reset generates a new password and revokes every session.
  db.sessions.push({ id: 'old', userId: ok.userId, revokedAt: null, revokeReason: null });
  const recovered = await svc.resetPassword(ADMIN_A, ok.userId, GEN);
  assert(recovered.generatedPassword !== ok.generatedPassword, 'recovery: resetting after a lost response issues a different password');
  assert(db.sessions.find((s) => s.id === 'old')!.revokedAt instanceof Date, 'recovery: every session is revoked by the reset');
  assert(!verifyScrypt(ok.generatedPassword!, db.users[0].passwordHash) && verifyScrypt(recovered.generatedPassword!, db.users[0].passwordHash), 'recovery: the lost password stops working');

  // credential guard of the transactional audit writer
  assertNoCredentialKeys({ passwordSource: 'GENERATED', sessionsRevoked: true, nested: { state: 'ACTIVE' } });
  for (const bad of [{ password: 'x' }, { generatedPassword: 'x' }, { nested: { passwordHash: 'h' } }, { list: [{ Token: 't' }] }, { SECRET: 's' }]) {
    let threw = false;
    try { assertNoCredentialKeys(bad); } catch { threw = true; }
    assert(threw, `audit writer rejects credential fields: ${Object.keys(bad)[0]}`);
  }
  let wrote = 0;
  let blocked = false;
  try {
    await writeStaffAudit({ auditLog: { create: async () => { wrote += 1; } } } as never, { tenantId: 't', actor: { id: 'a', role: 'ADMIN' }, action: 'MARKETING_USER_CREATED' as never, entityId: 'e', metadata: { password: 'x' } });
  } catch { blocked = true; }
  assert(blocked && wrote === 0, 'audit writer refuses to persist a payload with credentials');
}

async function testGenericAdminPathsCannotBypass() {
  const audit = { logAction: async () => undefined };
  const marketingUser = { id: 'm1', tenantId: 'tenant-a', role: Role.MARKETING, email: null, status: 'ACTIVE', deletedAt: null };
  const anyModel = new Proxy({}, { get: () => async () => 0 });
  const prisma = new Proxy(
    { user: { findFirst: async () => marketingUser, count: async () => 1, findMany: async () => [] } } as AnyRow,
    { get: (t, k: string) => t[k] ?? new Proxy({}, { get: (_o, fn: string) => (fn === 'findMany' ? async () => [] : fn === 'findFirst' ? async () => null : async () => 0) }) },
  );
  void anyModel;
  const users = new AdminUsersService(prisma as never, audit as never);
  const preflight = await users.getDeletePreflight('tenant-a', 'm1', 'admin-a');
  assert(preflight.canDelete === false && preflight.blockers.some((b) => b.type === 'MARKETING_STAFF'), 'generic delete preflight blocks MARKETING (dedicated endpoint only)');
  await rejects(() => users.deleteUser('tenant-a', 'm1', { id: 'admin-a', role: Role.ADMIN }), ConflictException, 'generic DELETE /admin/users cannot remove a MARKETING account');

  const deep = new AdminDeepDeleteService(prisma as never, audit as never, users);
  await rejects(
    () => (deep as unknown as { executeUser: (...a: unknown[]) => Promise<unknown> }).executeUser('tenant-a', { id: 'admin-a', role: Role.ADMIN }, 'm1', { summary: { criticalCount: 0 } }),
    ForbiddenException,
    'deep delete cannot remove a MARKETING account',
  );
}

async function main() {
  await testControllerWiringAndRoles();
  testStrictInputs();
  await testLifecycle();
  await testConcurrentTransitionsKeepInvariants();
  await testAuditFailureIsAtomic();
  await testGenericAdminPathsCannotBypass();
  console.log('\nALL MARKETING STAFF ADMIN UNIT TESTS PASSED (in-memory Prisma; no PostgreSQL/HTTP integration executed)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
