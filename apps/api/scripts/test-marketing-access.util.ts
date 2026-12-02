/**
 * M1-S2 — UNIT tests (mocks, no PostgreSQL, no HTTP, no network) for MARKETING access control.
 * Pruebas UNITARIAS (mocks, sin PostgreSQL ni HTTP) del control de acceso de MARKETING.
 *
 * Covers: access matrix over every Role, deny-by-default, tenant only from the trusted DB row,
 * deactivation/revocation (role, status, tenant, sessions) and generic role-admin hardening.
 * NOT covered here (needs real PostgreSQL + HTTP, see docs/audits/M1_S2_MARKETING_GUARD.md): end-to-end HTTP.
 *
 * Run: pnpm --filter api run test:marketing-access
 */
import 'reflect-metadata';
import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  Role,
  adminUpdateRoleBodySchema,
  adminUsersListQuerySchema,
  marketingMeResponseSchema,
} from '@yo-te-invito/shared';
import { verifyBearerAndLoadActiveUser } from '../src/auth/auth-request-user.util';
import { JwtOrDevAuthGuard } from '../src/auth/jwt-or-dev-auth.guard';
import { AdminApplicationsService } from '../src/modules/admin/admin-applications.service';
import { AdminUsersService } from '../src/modules/admin/admin-users.service';
import { CurrentMarketingContext } from '../src/modules/marketing/marketing-context.decorator';
import { MarketingMeController } from '../src/modules/marketing/marketing-me.controller';
import { MeAccountService } from '../src/modules/me/me-account.service';
import { MarketingModule } from '../src/modules/marketing/marketing.module';
import { MarketingGuard } from '../src/modules/marketing/marketing.guard';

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

type Row = {
  id: string;
  tenantId: string;
  role: string;
  status: string;
  email: string | null;
  firstName: string;
  lastName: string;
  deletedAt: Date | null;
  sessionsRevokedAt: Date | null;
  tenant: { isActive: boolean; deletedAt: Date | null };
  marketingStaffAccount: { accessRevokedAt: Date | null } | null;
  scannerAccountAsScanner: null;
  authSessions: Array<Record<string, unknown>>;
};

function row(over: Partial<Row> = {}): Row {
  return {
    id: 'u1',
    tenantId: 'tenant-a',
    role: Role.MARKETING,
    status: 'ACTIVE',
    email: 'mk@yti.test',
    firstName: 'Ana',
    lastName: 'Mk',
    deletedAt: null,
    sessionsRevokedAt: null,
    tenant: { isActive: true, deletedAt: null },
    marketingStaffAccount: { accessRevokedAt: null },
    scannerAccountAsScanner: null,
    authSessions: [],
    ...over,
  };
}

/** In-memory Prisma double that honours the `where` filters the code under test relies on. */
function fakePrisma(rows: Row[]) {
  const calls = { userUpdate: 0 };
  const prisma = {
    user: {
      findFirst: async ({ where }: { where: { id?: string; tenantId?: string; deletedAt?: null } }) =>
        rows.find(
          (r) =>
            (where.id === undefined || r.id === where.id) &&
            (where.tenantId === undefined || r.tenantId === where.tenantId) &&
            (where.deletedAt === undefined || r.deletedAt === where.deletedAt),
        ) ?? null,
      update: async () => {
        calls.userUpdate += 1;
        return {};
      },
    },
    userProducerMembership: { findFirst: async () => null },
    userGastroMembership: { findFirst: async () => null },
    userHotelMembership: { findFirst: async () => null },
    userReferrerMembership: { findFirst: async () => null },
  };
  return { prisma, calls };
}

/** Request whose untrusted parts throw if the guard ever reads them. / Request que falla si se leen partes no confiables. */
function hostFor(user: unknown) {
  const request: Record<string, unknown> = { user };
  for (const key of ['body', 'query', 'params', 'headers']) {
    Object.defineProperty(request, key, {
      get() {
        throw new Error(`guard must not read request.${key}`);
      },
    });
  }
  const host = { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
  return { host, request };
}

async function testAccessMatrix() {
  const roles = Object.values(Role);
  assert(roles.length === 9 && roles.includes(Role.MARKETING), 'Role enum has 9 values including MARKETING');
  for (const role of roles) {
    const { prisma } = fakePrisma([row({ role })]);
    const guard = new MarketingGuard(prisma as never);
    const { host } = hostFor({ id: 'u1', tenantId: 'tenant-a', role });
    if (role === Role.MARKETING || role === Role.ADMIN) {
      assert((await guard.canActivate(host)) === true, `role ${role} is allowed (MARKETING staff / tenant ADMIN)`);
    } else {
      await rejects(() => guard.canActivate(host), ForbiddenException, `role ${role} is denied (403)`);
    }
  }
}

async function testDenyByDefault() {
  const { prisma } = fakePrisma([row()]);
  const guard = new MarketingGuard(prisma as never);
  for (const [label, user] of [
    ['no request.user', undefined],
    ['null user', null],
    ['empty id', { id: '', tenantId: 'tenant-a', role: Role.MARKETING }],
    ['blank tenantId', { id: 'u1', tenantId: '  ', role: Role.MARKETING }],
    ['missing tenantId', { id: 'u1', role: Role.MARKETING }],
    ['non-string id', { id: 7, tenantId: 'tenant-a', role: Role.MARKETING }],
  ] as const) {
    await rejects(() => guard.canActivate(hostFor(user).host), UnauthorizedException, `deny by default: ${label} → 401`);
  }
  await rejects(
    () => guard.canActivate(hostFor({ id: 'u1', tenantId: 'tenant-a' }).host),
    ForbiddenException,
    'deny by default: missing role → 403',
  );
  await rejects(
    () => guard.canActivate(hostFor({ id: 'u1', tenantId: 'tenant-a', role: 'marketing' }).host),
    ForbiddenException,
    'role comparison is exact (lowercase marketing denied)',
  );
}

async function testTenantFromTrustedSourceOnly() {
  const { prisma } = fakePrisma([row()]);
  const guard = new MarketingGuard(prisma as never);
  const { host, request } = hostFor({ id: 'u1', tenantId: 'tenant-a', role: Role.MARKETING });
  assert((await guard.canActivate(host)) === true, 'guard never reads body/query/params/headers (Proxy would throw)');
  const ctx = request.marketingContext as { tenantId: string; userId: string };
  assert(ctx.tenantId === 'tenant-a' && ctx.userId === 'u1', 'context tenant/user come from the database row');
  assert(Object.isFrozen(ctx), 'marketing context is immutable');

  // Identity says tenant-a but the account actually lives in tenant-b → no row for (id, tenant-a) → 401.
  const cross = fakePrisma([row({ tenantId: 'tenant-b' })]);
  await rejects(
    () => new MarketingGuard(cross.prisma as never).canActivate(hostFor({ id: 'u1', tenantId: 'tenant-a', role: Role.MARKETING }).host),
    UnauthorizedException,
    'cross-tenant identity is rejected (401)',
  );
}

async function testDeactivationAndRevocation() {
  const cases: Array<[string, Partial<Row>, new (...a: never[]) => Error]> = [
    ['role revoked (now USER)', { role: Role.USER }, ForbiddenException],
    ['role changed to a commercial role in DB', { role: Role.GASTRO_OWNER }, ForbiddenException],
    ['role changed to SCANNER in DB', { role: Role.SCANNER }, ForbiddenException],
    ['status SUSPENDED', { status: 'SUSPENDED' }, ForbiddenException],
    ['status DELETED', { status: 'DELETED' }, ForbiddenException],
    ['soft-deleted user', { deletedAt: new Date() }, UnauthorizedException],
    ['tenant inactive', { tenant: { isActive: false, deletedAt: null } }, ForbiddenException],
    ['tenant soft-deleted', { tenant: { isActive: true, deletedAt: new Date() } }, ForbiddenException],
    ['staff access REVOKED (accessRevokedAt set)', { marketingStaffAccount: { accessRevokedAt: new Date() } }, ForbiddenException],
    ['MARKETING user without a staff account row', { marketingStaffAccount: null }, ForbiddenException],
  ];
  for (const [label, over, err] of cases) {
    const { prisma } = fakePrisma([row(over)]);
    await rejects(
      () => new MarketingGuard(prisma as never).canActivate(hostFor({ id: 'u1', tenantId: 'tenant-a', role: Role.MARKETING }).host),
      err,
      `stale MARKETING identity denied: ${label}`,
    );
  }
}

async function testAdminAccessKeepsTheSameChecks() {
  const adminId = { id: 'a1', tenantId: 'tenant-a', role: Role.ADMIN };
  const okRow = row({ id: 'a1', role: Role.ADMIN, email: 'admin@yti.test' });
  const f = fakePrisma([okRow]);
  const host = hostFor(adminId);
  assert((await new MarketingGuard(f.prisma as never).canActivate(host.host)) === true, 'ADMIN of the tenant is admitted');
  assert((host.request.marketingContext as { role: string }).role === Role.ADMIN, 'context keeps the real DB role (ADMIN)');

  const cases: Array<[string, Partial<Row>, new (...a: never[]) => Error]> = [
    ['ADMIN suspended', { status: 'SUSPENDED' }, ForbiddenException],
    ['ADMIN soft-deleted', { deletedAt: new Date() }, UnauthorizedException],
    ['ADMIN tenant inactive', { tenant: { isActive: false, deletedAt: null } }, ForbiddenException],
    ['ADMIN demoted to USER', { role: Role.USER }, ForbiddenException],
    ['ADMIN of ANOTHER tenant (cross-tenant)', { tenantId: 'tenant-b' }, UnauthorizedException],
  ];
  for (const [label, over, err] of cases) {
    const g = fakePrisma([row({ id: 'a1', role: Role.ADMIN, ...over })]);
    await rejects(() => new MarketingGuard(g.prisma as never).canActivate(hostFor(adminId).host), err, `ADMIN denied: ${label}`);
  }
}

async function testSessionRevocationThroughAuthPipeline() {
  const jwt = new JwtService({ secret: 'unit-test-secret-unit-test-secret-32' });
  const now = Date.now();
  const session = (over: Record<string, unknown> = {}) => ({
    id: 's1',
    tenantId: 'tenant-a',
    revokedAt: null,
    expiresAt: new Date(now + 3_600_000),
    absoluteExpiresAt: new Date(now + 86_400_000),
    createdAt: new Date(now - 60_000),
    ...over,
  });
  const token = () => jwt.sign({ sub: 'u1', tenantId: 'tenant-a', role: Role.MARKETING, sid: 's1' });

  const ok = fakePrisma([row({ authSessions: [session()] })]);
  const identity = await verifyBearerAndLoadActiveUser(jwt, ok.prisma as never, token());
  assert(identity.role === Role.MARKETING && identity.tenantId === 'tenant-a', 'active MARKETING session resolves role from DB');

  const revoked: Array<[string, Partial<Row>]> = [
    ['session revoked', { authSessions: [session({ revokedAt: new Date() })] }],
    ['sessionsRevokedAt after session creation (admin revoke)', { sessionsRevokedAt: new Date(now), authSessions: [session()] }],
    ['session expired', { authSessions: [session({ expiresAt: new Date(now - 1000) })] }],
    ['account suspended', { status: 'SUSPENDED', authSessions: [session()] }],
  ];
  for (const [label, over] of revoked) {
    const f = fakePrisma([row(over)]);
    await rejects(() => verifyBearerAndLoadActiveUser(jwt, f.prisma as never, token()), UnauthorizedException, `auth pipeline rejects: ${label}`);
  }

  // Role revoked in DB: the pipeline reports the DB role (never the JWT claim) and MarketingGuard denies.
  const demoted = fakePrisma([row({ role: Role.USER, authSessions: [session()] })]);
  const dbIdentity = await verifyBearerAndLoadActiveUser(jwt, demoted.prisma as never, token());
  assert(dbIdentity.role === Role.USER, 'JWT claim MARKETING is ignored: effective role comes from the database');
  await rejects(
    () => new MarketingGuard(demoted.prisma as never).canActivate(hostFor(dbIdentity).host),
    ForbiddenException,
    'role revocation takes effect on the next request (403)',
  );
}

async function testControllerWiring() {
  const guards = Reflect.getMetadata('__guards__', MarketingMeController) as unknown[];
  assert(
    Array.isArray(guards) && guards[0] === JwtOrDevAuthGuard && guards[1] === MarketingGuard,
    'MarketingMeController: JwtOrDevAuthGuard then MarketingGuard at class level',
  );
  const controllers = Reflect.getMetadata('controllers', MarketingModule) as unknown[];
  for (const c of controllers) {
    const g = Reflect.getMetadata('__guards__', c as object) as unknown[] | undefined;
    assert(!!g?.includes(MarketingGuard), `every MarketingModule controller is guarded (${(c as { name: string }).name})`);
  }
  assert(controllers.length === 1, 'MarketingModule exposes only GET /marketing/me (no campaigns/contacts yet)');
  assert(Reflect.getMetadata('path', MarketingMeController) === 'marketing', 'controller path is /marketing');
  assert(Reflect.getMetadata('path', MarketingMeController.prototype.me) === 'me', 'handler path is /marketing/me');

  const args = Reflect.getMetadata('__routeArguments__', MarketingMeController, 'me') as Record<string, { factory: (d: unknown, c: ExecutionContext) => unknown }>;
  const factory = Object.values(args)[0].factory;
  assert(typeof factory === 'function' && CurrentMarketingContext !== undefined, 'context param decorator is registered');
  assert((() => { try { factory(undefined, hostFor({ id: 'u1' }).host); return false; } catch (e) { return e instanceof ForbiddenException; } })(),
    'context decorator fails closed when the guard did not run');

  const body = new MarketingMeController().me({
    userId: 'u1', tenantId: 'tenant-a', role: Role.MARKETING, email: null, firstName: 'Ana', lastName: 'Mk',
  });
  assert(marketingMeResponseSchema.safeParse(body).success, 'GET /marketing/me response matches the shared contract');
  assert(!('passwordHash' in body) && !('status' in body), 'response exposes no credentials or internal state');
}

async function testGenericRoleAdminHardening() {
  assert(!adminUpdateRoleBodySchema.safeParse({ role: Role.MARKETING }).success, 'PATCH role body rejects MARKETING (Zod)');
  for (const r of Object.values(Role).filter((x) => x !== Role.MARKETING)) {
    assert(adminUpdateRoleBodySchema.safeParse({ role: r }).success, `PATCH role body still accepts ${r}`);
  }
  assert(adminUsersListQuerySchema.safeParse({ role: Role.MARKETING }).success, 'users list can FILTER by MARKETING');

  const audit = { logAction: async () => undefined };
  const mk = fakePrisma([row()]);
  const svc = new AdminUsersService(mk.prisma as never, audit as never);
  await rejects(() => svc.updateRole('tenant-a', 'u1', { role: Role.USER }, 'admin1'), ForbiddenException, 'updateRole cannot modify an existing MARKETING account');
  await rejects(() => svc.updateRole('tenant-a', 'u1', { role: Role.MARKETING as never }, 'admin1'), ForbiddenException, 'updateRole service refuses to assign MARKETING (defence in depth)');
  assert(mk.calls.userUpdate === 0, 'no user.update happened for MARKETING cases');

  const plain = fakePrisma([row({ id: 'u2', role: Role.USER, email: 'x@y.test' })]);
  const ok = await new AdminUsersService(plain.prisma as never, audit as never).updateRole('tenant-a', 'u2', { role: Role.REFERRER }, 'admin1').catch((e) => e);
  assert(!(ok instanceof Error) && plain.calls.userUpdate === 1, 'non-MARKETING role changes (USER → REFERRER) still work and update once');

  const appFake = {
    roleApplication: { findFirst: async () => ({ id: 'a1', email: 'mk@yti.test', role: Role.PRODUCER_OWNER, passwordHash: 'h', firstName: 'A', lastName: 'B', tenantId: 'tenant-a' }) },
    user: { findFirst: async () => row(), update: async () => { mk.calls.userUpdate += 1; return {}; } },
  };
  await rejects(() => new AdminApplicationsService(appFake as never).approve('tenant-a', 'a1', 'admin1'), ConflictException, 'role application cannot overwrite a MARKETING account');
  assert(mk.calls.userUpdate === 0, 'application approval did not touch the MARKETING user');
}

async function testNoSelfServicePasswordChange() {
  let updates = 0;
  const prisma = {
    user: {
      findFirst: async () => ({ passwordHash: 'x', role: Role.MARKETING }),
      update: async () => { updates += 1; return {}; },
    },
    $transaction: async () => { updates += 1; },
  };
  await rejects(
    () => new MeAccountService(prisma as never).changePassword('tenant-a', 'u1', { currentPassword: 'old-pass', newPassword: 'new-pass-1' }),
    ForbiddenException,
    'MARKETING cannot change its own password through /me/account/change-password',
  );
  assert(updates === 0, 'no password write happened for MARKETING');
}

async function main() {
  await testAccessMatrix();
  await testDenyByDefault();
  await testTenantFromTrustedSourceOnly();
  await testDeactivationAndRevocation();
  await testAdminAccessKeepsTheSameChecks();
  await testSessionRevocationThroughAuthPipeline();
  await testControllerWiring();
  await testGenericRoleAdminHardening();
  await testNoSelfServicePasswordChange();
  console.log('\nALL MARKETING ACCESS UNIT TESTS PASSED (mocks only; no PostgreSQL/HTTP integration executed)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
