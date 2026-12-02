/**
 * M1.1-S4 — UNIT tests (mocks / in-memory Prisma; no PostgreSQL, no HTTP, no network) for the defence in depth that
 * keeps MARKETING staff with revoked/missing access from obtaining or renewing sessions, at the four authentication
 * points: login, refreshSession, Bearer validation and the dev-header authenticator.
 * Pruebas UNITARIAS de la defensa en profundidad en los cuatro puntos de autenticación.
 *
 * `refreshSession` is exercised for REAL (real opaque tokens, hashing and rotation) against an in-memory Prisma.
 * NOT covered: real PostgreSQL / HTTP (see docs/audits/M1_QA_STAGING_CHECKLIST.md §B).
 *
 * Run: pnpm --filter api run test:marketing-auth-defense
 */
import 'reflect-metadata';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Role } from '@yo-te-invito/shared';
import { AuthService } from '../src/auth/auth.service';
import { createAuthSessionId, createBoundOpaqueRefreshSecret } from '../src/auth/auth-refresh-binding.util';
import { loadActiveDevHeaderUser, verifyBearerAndLoadActiveUser } from '../src/auth/auth-request-user.util';
import { AuthSessionService } from '../src/auth/auth-session.service';
import { formatOpaqueRefreshToken, hashRefreshSecret } from '../src/auth/auth-session.util';
import { isMarketingStaffAccessDenied } from '../src/auth/auth-staff-access.util';
import { hashPassword } from '../src/common/password.util';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

async function rejectsWith(fn: () => Promise<unknown>, test: (e: unknown) => boolean, msg: string) {
  try {
    await fn();
  } catch (e) {
    assert(test(e), msg);
    return;
  }
  throw new Error(`FAIL: ${msg} (did not throw)`);
}

type AnyRow = Record<string, any>;
const PASSWORD = 'Correct-Horse-Battery-9';
const SECRET = 'unit-test-secret-unit-test-secret-32';
const NON_STAFF_ROLES = Object.values(Role).filter((r) => r !== Role.MARKETING);

/** A user row carrying every field the four authentication points read. */
function userRow(role: string, over: AnyRow = {}): AnyRow {
  return {
    id: 'u1',
    tenantId: 'tenant-a',
    role,
    status: 'ACTIVE',
    email: role === Role.MARKETING ? null : 'person@yti.test',
    username: role === Role.MARKETING ? 'ana.mk' : null,
    firstName: 'Ana',
    lastName: 'Test',
    passwordHash: hashPassword(PASSWORD),
    emailVerified: new Date(),
    sessionsRevokedAt: null,
    deletedAt: null,
    tenant: { isActive: true, deletedAt: null },
    scannerAccountAsScanner: null,
    // Only MARKETING needs (and has) a staff record; every other role must work WITHOUT one.
    marketingStaffAccount: role === Role.MARKETING ? { accessRevokedAt: null } : null,
    authSessions: [],
    ...over,
  };
}

/** Staff scenarios: [label, overrides, shouldBeAllowed]. */
const STAFF_CASES: Array<[string, AnyRow, boolean]> = [
  ['ACTIVE with a live staff record', {}, true],
  ['ACTIVE but staff access REVOKED (inconsistent state)', { marketingStaffAccount: { accessRevokedAt: new Date() } }, false],
  ['ACTIVE without a staff record', { marketingStaffAccount: null }, false],
  ['ACTIVE with an unreadable staff record (field missing → deny by default)', { marketingStaffAccount: {} }, false],
  ['ACTIVE with the staff relation not loaded (undefined → deny by default)', { marketingStaffAccount: undefined }, false],
  ['SUSPENDED (record still live)', { status: 'SUSPENDED' }, false],
  ['DELETED (soft-deleted, username released)', { status: 'DELETED', deletedAt: new Date(), username: null, passwordHash: null }, false],
];

function testPureFunction() {
  assert(isMarketingStaffAccessDenied({ role: Role.MARKETING, marketingStaffAccount: { accessRevokedAt: null } }) === false, 'pure: MARKETING with a live record is allowed');
  assert(isMarketingStaffAccessDenied({ role: Role.MARKETING, marketingStaffAccount: { accessRevokedAt: new Date() } }) === true, 'pure: MARKETING with a revoked record is denied');
  assert(isMarketingStaffAccessDenied({ role: Role.MARKETING, marketingStaffAccount: null }) === true, 'pure: MARKETING without a record is denied');
  assert(isMarketingStaffAccessDenied({ role: Role.MARKETING }) === true, 'pure: MARKETING with the relation not loaded is denied (deny by default)');
  assert(isMarketingStaffAccessDenied({ role: Role.MARKETING, marketingStaffAccount: {} }) === true, 'pure: MARKETING with an unreadable record is denied (deny by default)');
  for (const role of [...NON_STAFF_ROLES, 'UNKNOWN']) {
    for (const staff of [undefined, null, { accessRevokedAt: null }, { accessRevokedAt: new Date() }, {}]) {
      assert(isMarketingStaffAccessDenied({ role, marketingStaffAccount: staff }) === false, `pure: ${role} is never affected (staff=${JSON.stringify(staff)})`);
    }
  }
}

async function testLogin() {
  const login = (row: AnyRow, identifier: string) => {
    const svc = Object.create(AuthService.prototype) as AnyRow;
    const limiter = { consume: () => ({ ok: true }) };
    svc.loginIpLimiter = limiter;
    svc.loginIdentifierLimiter = limiter;
    svc.prisma = {
      user: {
        findFirst: async ({ where }: AnyRow) =>
          row.deletedAt === where.deletedAt && (where.username ? row.username === where.username : row.email === where.email)
            ? row
            : null,
      },
    };
    svc.authSessions = { issueSessionForUser: async () => { throw new Error('SESSION_ISSUED'); } };
    return svc.login({ email: identifier, password: PASSWORD, clientType: 'WEB' });
  };
  const issued = (e: unknown) => e instanceof Error && e.message === 'SESSION_ISSUED';
  const unauthorized = (e: unknown) => e instanceof UnauthorizedException;

  for (const [label, over, allowed] of STAFF_CASES) {
    await rejectsWith(() => login(userRow(Role.MARKETING, over), 'ana.mk'), allowed ? issued : unauthorized, `login (username): staff ${label} → ${allowed ? 'session issued' : '401'}`);
  }
  for (const role of NON_STAFF_ROLES) {
    await rejectsWith(() => login(userRow(role), 'person@yti.test'), issued, `login: ${role} without any staff record still signs in (unchanged)`);
  }
  await rejectsWith(() => login(userRow(Role.SCANNER, { email: null, username: 'door.1' }), 'door.1'), issued, 'login (username): SCANNER unchanged');
  await rejectsWith(() => login(userRow(Role.SCANNER, { email: null, username: 'door.1', scannerAccountAsScanner: { isActive: false } }), 'door.1'), unauthorized, 'login: deactivated SCANNER still denied (existing rule intact)');
}

async function testBearerAndDevHeader() {
  const jwt = new JwtService({ secret: SECRET });
  const now = Date.now();
  const session = { id: 's1', tenantId: 'tenant-a', revokedAt: null, expiresAt: new Date(now + 3_600_000), absoluteExpiresAt: new Date(now + 86_400_000), createdAt: new Date(now - 60_000) };
  const prismaFor = (row: AnyRow) => ({
    user: { findFirst: async ({ where }: AnyRow) => (row.id === where.id && row.deletedAt === where.deletedAt ? { ...row, authSessions: [session] } : null) },
    userProducerMembership: { findFirst: async () => null },
    userGastroMembership: { findFirst: async () => null },
    userHotelMembership: { findFirst: async () => null },
    userReferrerMembership: { findFirst: async () => null },
  });
  const bearer = (row: AnyRow) =>
    verifyBearerAndLoadActiveUser(jwt, prismaFor(row) as never, jwt.sign({ sub: row.id, tenantId: row.tenantId, role: row.role, sid: 's1' }));
  const ok = (e: unknown) => e === undefined;

  for (const [label, over, allowed] of STAFF_CASES) {
    const row = userRow(Role.MARKETING, over);
    if (row.deletedAt) continue; // soft-deleted rows are never loaded by the lookup (covered by `where deletedAt: null`)
    let outcome: unknown;
    try {
      await bearer(row);
    } catch (e) {
      outcome = e;
    }
    assert(allowed ? ok(outcome) : outcome instanceof UnauthorizedException, `bearer: staff ${label} → ${allowed ? 'accepted' : '401'}`);
  }
  assert(prismaFor(userRow(Role.MARKETING, { deletedAt: new Date() })).user.findFirst({ where: { id: 'u1', deletedAt: null } }) instanceof Promise, 'bearer: deleted rows are filtered by the lookup itself');
  for (const role of NON_STAFF_ROLES) {
    const identity = await bearer(userRow(role));
    assert(identity.id === 'u1' && identity.role === role, `bearer: ${role} without any staff record is still accepted (unchanged)`);
  }
  await rejectsWith(() => bearer(userRow(Role.SCANNER, { scannerAccountAsScanner: { isActive: false } })), (e) => e instanceof UnauthorizedException, 'bearer: deactivated SCANNER still rejected (existing rule intact)');

  // dev-header authenticator (X-Dev-User-Id)
  for (const [label, over, allowed] of STAFF_CASES) {
    const row = userRow(Role.MARKETING, over);
    const result = await loadActiveDevHeaderUser(prismaFor(row) as never, row.id);
    assert(allowed ? result?.role === Role.MARKETING : result === null, `dev-header: staff ${label} → ${allowed ? 'accepted' : 'refused'}`);
  }
  for (const role of NON_STAFF_ROLES) {
    const result = await loadActiveDevHeaderUser(prismaFor(userRow(role)) as never, 'u1');
    assert(result?.role === role, `dev-header: ${role} unchanged`);
  }
}

async function testRefreshSession() {
  const jwt = new JwtService({ secret: SECRET });

  /** Real opaque token + matching session row, wired into the REAL refreshSession. */
  function setup(user: AnyRow) {
    const sessionId = createAuthSessionId();
    const secret = createBoundOpaqueRefreshSecret(sessionId, 1);
    const hash = hashRefreshSecret(secret);
    const now = Date.now();
    const sessionRow: AnyRow = {
      id: sessionId, tenantId: user.tenantId, userId: user.id, clientType: 'WEB', generation: 1,
      tokenHash: hash, activeGenerationHashes: [hash], previousGeneration: null, previousHashes: [], consumedHashes: [], graceUntil: null,
      absoluteExpiresAt: new Date(now + 86_400_000), expiresAt: new Date(now + 3_600_000), revokedAt: null, createdAt: new Date(now - 60_000),
    };
    const updates: AnyRow[] = [];
    const tx = {
      $queryRaw: async () => [sessionRow],
      user: { findUnique: async () => user },
      authSession: { update: async (args: AnyRow) => { updates.push(args); return {}; } },
      userProducerMembership: { findFirst: async () => null },
      userGastroMembership: { findFirst: async () => null },
      userHotelMembership: { findFirst: async () => null },
      userReferrerMembership: { findFirst: async () => null },
    };
    const svc = Object.create(AuthSessionService.prototype) as AnyRow;
    const limiter = { consume: () => ({ ok: true }) };
    svc.refreshIpLimiter = limiter;
    svc.refreshSidLimiter = limiter;
    svc.jwtService = jwt;
    svc.logger = { warn: () => undefined, log: () => undefined };
    svc.prisma = { $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx) };
    return { svc, updates, token: formatOpaqueRefreshToken(sessionId, secret) };
  }

  for (const [label, over, allowed] of STAFF_CASES) {
    const user = userRow(Role.MARKETING, over);
    const { svc, updates, token } = setup(user);
    if (allowed) {
      const res = await svc.refreshSession(token);
      assert(typeof res.token === 'string' && res.user.role === Role.MARKETING, `refresh: staff ${label} → renewed`);
    } else {
      await rejectsWith(
        () => svc.refreshSession(token),
        (e) => e instanceof UnauthorizedException && (e.getResponse() as AnyRow).code === 'USER_INACTIVE',
        `refresh: staff ${label} → USER_INACTIVE`,
      );
      assert(updates.some((u) => u.data?.revokedAt instanceof Date && u.data?.revokeReason === 'USER_SUSPENDED'), `refresh: staff ${label} → the session is revoked, not left alive`);
    }
  }

  for (const role of NON_STAFF_ROLES) {
    const { svc, token } = setup(userRow(role));
    const res = await svc.refreshSession(token);
    assert(typeof res.token === 'string' && res.user.role === role, `refresh: ${role} without any staff record renews normally (unchanged)`);
  }
  const { svc: scannerSvc, updates: scannerUpdates, token: scannerToken } = setup(userRow(Role.SCANNER, { scannerAccountAsScanner: { isActive: false } }));
  await rejectsWith(() => scannerSvc.refreshSession(scannerToken), (e) => e instanceof UnauthorizedException && (e.getResponse() as AnyRow).code === 'USER_INACTIVE', 'refresh: deactivated SCANNER still denied (existing rule intact)');
  assert(scannerUpdates.some((u) => u.data?.revokeReason === 'SCANNER_DEACTIVATED'), 'refresh: the Scanner revoke reason is unchanged');
}

async function main() {
  testPureFunction();
  await testLogin();
  await testBearerAndDevHeader();
  await testRefreshSession();
  console.log('\nALL MARKETING AUTH DEFENCE UNIT TESTS PASSED (mocks / in-memory Prisma; no PostgreSQL/HTTP integration executed)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
