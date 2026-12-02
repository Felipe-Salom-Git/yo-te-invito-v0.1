/**
 * M1-S3 — UNIT tests (mocks; no PostgreSQL, no HTTP, no network) for the staff/consumer separation (D-MKT-8).
 * Pruebas UNITARIAS (mocks) de la separación entre cuentas de staff y de consumidor.
 *
 * Covers: NotStaffAccountGuard behaviour over every role, completeness of its application to consumer
 * controllers, `POST /public/orders` buyer identity (no impersonation, no staff purchases, guests preserved),
 * applyRole, transfer recipients, profile applications.
 * NOT covered here: Google sign-in behaviour (needs Google token verification / network) → static check only.
 *
 * Run: pnpm --filter api run test:marketing-consumer-separation
 */
import 'reflect-metadata';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import { Role, isEmailCampaignEligible } from '@yo-te-invito/shared';
import { hashPassword } from '../src/common/password.util';
import { CampaignAudienceService } from '../src/modules/admin-campaigns/campaign-audience.service';
import { AdminGastroLocationsService } from '../src/modules/admin/admin-gastro-locations.service';
import { GeoController } from '../src/modules/geo/geo.controller';
import { UploadsAuthorizationService } from '../src/modules/uploads/uploads-authorization.service';
import { PublicEngagementService } from '../src/public/public-engagement.service';
import { AuthService } from '../src/auth/auth.service';
import { NotStaffAccountGuard } from '../src/common/guards/not-staff-account.guard';
import { TicketTransferOfferService } from '../src/modules/me/ticket-transfer-offer.service';
import { PublicOrdersService } from '../src/public/public-orders.service';
import { PublicOrdersController } from '../src/public/public-orders.controller';
import { OptionalJwtOrDevAuthGuard } from '../src/auth/optional-jwt-or-dev-auth.guard';
import { MeController } from '../src/modules/me/me.controller';
import { ProfilesController } from '../src/modules/profiles/profiles.controller';
import { MeReviewsController } from '../src/modules/reviews/me-reviews.controller';
import { ReviewsController } from '../src/modules/reviews/reviews.controller';
import { PublicGastroDiscountsController } from '../src/public/public-gastro-discounts.controller';
import { PublicActivityCouponsController } from '../src/modules/activity-coupons/public-activity-coupons.controller';
import { MeMarketingPreferencesController } from '../src/modules/marketing-preferences/me-marketing-preferences.controller';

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

const ctxWith = (user: unknown) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as unknown as ExecutionContext;

function guardsOf(target: object, key?: string): unknown[] {
  return (Reflect.getMetadata('__guards__', key ? (target as Record<string, object>)[key] : target) as unknown[]) ?? [];
}

function testGuardBehaviour() {
  const guard = new NotStaffAccountGuard();
  for (const role of Object.values(Role)) {
    if (role === Role.MARKETING) {
      let denied = false;
      try { guard.canActivate(ctxWith({ id: 'u', role })); } catch (e) { denied = e instanceof ForbiddenException; }
      assert(denied, 'NotStaffAccountGuard: MARKETING is denied (403)');
    } else {
      assert(guard.canActivate(ctxWith({ id: 'u', role })) === true, `NotStaffAccountGuard: ${role} unaffected (no regression, Scanner behaviour kept)`);
    }
  }
  assert(guard.canActivate(ctxWith(undefined)) === true, 'NotStaffAccountGuard: anonymous visitors pass on public endpoints (auth is enforced by the guard before it)');
}

function testGuardIsAppliedEverywhere() {
  // Completeness: every controller file in modules/me except the identity bootstrap controller.
  const meDir = path.join(__dirname, '..', 'src', 'modules', 'me');
  const files = fs.readdirSync(meDir).filter((f) => f.endsWith('.controller.ts'));
  assert(files.length === 15, `me/* has 15 controllers (found ${files.length}); a new one must be added to this check`);
  for (const file of files) {
    const mod = require(path.join(meDir, file)) as Record<string, new () => unknown>;
    const cls = Object.values(mod).find((v) => typeof v === 'function' && Reflect.getMetadata('path', v) !== undefined);
    assert(!!cls, `${file}: exports a controller`);
    if (file === 'me.controller.ts') continue;
    assert(guardsOf(cls!).includes(NotStaffAccountGuard), `${file}: NotStaffAccountGuard at class level`);
  }
  // me.controller.ts: only GET /me (identity/role bootstrap) is open to staff.
  const proto = MeController.prototype as unknown as Record<string, object>;
  const handlers = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
  for (const name of handlers) {
    const guarded = (Reflect.getMetadata('__guards__', proto[name]) as unknown[] | undefined)?.some(
      (g) => g === NotStaffAccountGuard || (g as { name?: string }).name === 'ReferrerRolesGuard',
    );
    if (name === 'getMe') assert(!guarded, 'MeController.getMe stays open (identity/role bootstrap for the web)');
    else assert(guarded, `MeController.${name}: guarded against staff`);
  }
  // Other consumer entry points.
  for (const [label, cls] of [
    ['ProfilesController (commercial profile applications)', ProfilesController],
    ['MeReviewsController', MeReviewsController],
    ['MeMarketingPreferencesController', MeMarketingPreferencesController],
  ] as const) {
    assert(guardsOf(cls).includes(NotStaffAccountGuard), `${label}: guarded at class level`);
  }
  for (const [label, cls, key] of [
    ['gastro discount claim', PublicGastroDiscountsController, 'claim'],
    ['activity coupon claim', PublicActivityCouponsController, 'claim'],
    ['legacy event review', ReviewsController, 'create'],
  ] as const) {
    const g = guardsOf(cls.prototype, key);
    assert(g.includes(OptionalJwtOrDevAuthGuard) && g.includes(NotStaffAccountGuard), `${label}: optional auth + staff rejection`);
  }
}

async function testPublicOrders() {
  const calls: Array<Record<string, any>> = [];
  const tx = {
    user: {
      findFirst: async (args: Record<string, any>) => {
        calls.push(args);
        const w = args.where;
        if (w.id === 'real-user') return { id: 'real-user', email: 'buyer@yti.test' };
        if (w.id === 'no-email-staff') return { id: 'no-email-staff', email: null };
        if (w.email?.equals === 'buyer@yti.test') return { id: 'real-user' };
        return null;
      },
    },
  };
  const svc = new PublicOrdersService({} as never, {} as never, {} as never);
  const resolve = (dto: Record<string, unknown>, actor: Record<string, string> | null) =>
    (svc as unknown as { resolveOrderBuyerUserId: (...a: unknown[]) => Promise<string | null> })
      .resolveOrderBuyerUserId(tx, 'tenant-a', dto, actor);
  const dto = (over: Record<string, unknown> = {}) => ({ buyer: { email: 'Buyer@YTI.test', firstName: 'B', lastName: 'Y' }, ...over });

  // Staff cannot purchase (checked before touching the database).
  for (const role of [Role.MARKETING, Role.SCANNER]) {
    await rejects(
      () => svc.create('tenant-a', dto() as never, { id: 'x', tenantId: 'tenant-a', role }),
      ForbiddenException,
      `purchase: ${role} account cannot create orders (403)`,
    );
  }
  // Other roles and guests are NOT blocked by the staff rule (they fail later for lack of an event, i.e. not Forbidden).
  const svcWithDb = new PublicOrdersService(
    { $transaction: async (fn: (t: unknown) => Promise<unknown>) => fn({ event: { findFirst: async () => null } }) } as never,
    {} as never,
    {} as never,
  );
  for (const actor of [null, { id: 'u', tenantId: 'tenant-a', role: Role.USER }, { id: 'a', tenantId: 'tenant-a', role: Role.ADMIN }]) {
    await rejects(() => svcWithDb.create('tenant-a', dto({ eventId: 'e1', items: [] }) as never, actor), NotFoundException, `purchase: ${actor?.role ?? 'guest'} proceeds past the staff rule (regression check)`);
  }

  // Impersonation: an anonymous caller cannot pick a user.
  calls.length = 0;
  assert((await resolve(dto({ buyerUserId: 'real-user' }), null)) === 'real-user', 'guest with the real email is still linked by email (legit flow preserved)');
  assert(!calls.some((c) => c.where.id !== undefined), 'anonymous: body buyerUserId is never looked up (cannot impersonate)');
  calls.length = 0;
  assert((await resolve(dto({ buyerUserId: 'no-email-staff', buyer: { email: 'other@x.com', firstName: 'A', lastName: 'B' } }), null)) === null, 'anonymous naming a user without email: order stays a guest order (the old hole is closed)');
  assert(!calls.some((c) => c.where.id !== undefined), 'anonymous: no lookup by the client-supplied id');
  assert((await resolve(dto({ buyer: { email: 'new@x.com', firstName: 'A', lastName: 'B' } }), null)) === null, 'guest purchase with an unknown email is preserved (null buyer)');

  // Authenticated: identity from the token.
  const actor = { id: 'real-user', tenantId: 'tenant-a', role: Role.USER };
  assert((await resolve(dto(), actor)) === 'real-user', 'authenticated: order linked to the token user');
  assert((await resolve(dto({ buyerUserId: 'real-user' }), actor)) === 'real-user', 'authenticated naming itself is accepted');
  await rejects(() => resolve(dto({ buyerUserId: 'someone-else' }), actor), BadRequestException, 'authenticated naming ANOTHER user → 400 (no impersonation)');
  await rejects(() => resolve(dto({ buyer: { email: 'other@x.com', firstName: 'A', lastName: 'B' } }), actor), BadRequestException, 'authenticated with a different buyer email → 400 (existing rule kept)');
  calls.length = 0;
  await resolve(dto(), { id: 'real-user', tenantId: 'tenant-other', role: Role.USER });
  assert(!calls.some((c) => c.where.id !== undefined), 'token from another tenant is not used to link buyers');

  // Staff never linked by email, even defensively.
  const byEmailCall = calls.length ? calls : (await resolve(dto(), null), calls);
  const roleFilter = byEmailCall.find((c) => c.where.email)?.where.role?.notIn as string[] | undefined;
  assert(!!roleFilter?.includes(Role.MARKETING) && roleFilter.includes(Role.SCANNER), 'email linking excludes MARKETING and SCANNER accounts');

  const guards = Reflect.getMetadata('__guards__', PublicOrdersController.prototype.create) as unknown[];
  assert(guards?.includes(OptionalJwtOrDevAuthGuard), 'POST /public/orders derives identity through OptionalJwtOrDevAuthGuard (invalid Bearer → 401, no silent downgrade)');
}

async function testApplyRoleAndTransfers() {
  const auth = Object.create(AuthService.prototype) as AuthService;
  let created = 0 as number;
  (auth as unknown as { prisma: unknown }).prisma = {
    user: { findFirst: async () => ({ id: 'm1', role: Role.MARKETING }) },
    roleApplication: { findFirst: async () => null, create: async () => { created += 1; return { id: 'a' }; } },
  };
  await rejects(
    () => auth.applyRole({ email: 'x@y.com', password: 'Passw0rd-long', firstName: 'A', lastName: 'B', role: Role.PRODUCER_OWNER } as never),
    ConflictException,
    'applyRole: an existing MARKETING account is rejected (409)',
  );
  assert(created === 0, 'applyRole: no application is created for a MARKETING account');
  (auth as unknown as { prisma: unknown }).prisma = {
    user: { findFirst: async () => null },
    roleApplication: { findFirst: async () => null, create: async () => { created += 1; return { id: 'a' }; } },
  };
  await auth.applyRole({ email: 'ok@y.com', password: 'Passw0rd-long', firstName: 'A', lastName: 'B', role: Role.PRODUCER_OWNER } as never);
  assert(created === 1, 'applyRole: regular applicants are unaffected');

  const googleSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'auth', 'auth.service.ts'), 'utf8');
  assert(/user\.role === Role\.SCANNER \|\|[\s\S]{0,200}user\.role === Role\.MARKETING/.test(googleSrc), 'STATIC check only: findOrCreateFromGoogle denies MARKETING (behavioural test needs Google token verification)');

  const transfers = Object.create(TicketTransferOfferService.prototype) as unknown as {
    prisma: unknown;
    resolveBuyer: (t: string, s: string, b: Record<string, string>) => Promise<{ buyerUserId: string | null }>;
  };
  transfers.prisma = {
    user: { findFirst: async (a: { where: { id?: string } }) => (a.where.id === 'mk' ? { id: 'mk', email: null, role: Role.MARKETING } : a.where.id === 'u2' ? { id: 'u2', email: 'u2@y.com', role: Role.USER } : null) },
  };
  await rejects(() => transfers.resolveBuyer('tenant-a', 'seller', { buyerUserId: 'mk' }), NotFoundException, 'transfer: a MARKETING account cannot be a recipient');
  assert((await transfers.resolveBuyer('tenant-a', 'seller', { buyerUserId: 'u2' })).buyerUserId === 'u2', 'transfer: regular recipients still work');
}

async function testAuditFindings() {
  // M-1 — an ADMIN cannot hand a commercial (gastro) membership to an internal staff account.
  const gastro = Object.create(AdminGastroLocationsService.prototype) as unknown as {
    prisma: unknown;
    assertOwnerUser: (t: string, id: string) => Promise<{ id: string }>;
  };
  const users: Record<string, { id: string; role: string }> = {
    mk: { id: 'mk', role: Role.MARKETING },
    u1: { id: 'u1', role: Role.USER },
    sc: { id: 'sc', role: Role.SCANNER },
  };
  gastro.prisma = { user: { findFirst: async ({ where }: { where: { id: string } }) => users[where.id] ?? null } };
  await rejects(() => gastro.assertOwnerUser('tenant-a', 'mk'), ForbiddenException, 'gastro owner: a MARKETING account cannot become a profile owner (403)');
  await rejects(() => gastro.assertOwnerUser('tenant-a', 'ghost'), NotFoundException, 'gastro owner: unknown user still 404');
  assert((await gastro.assertOwnerUser('tenant-a', 'u1')).id === 'u1', 'gastro owner: regular users still accepted');
  assert((await gastro.assertOwnerUser('tenant-a', 'sc')).id === 'sc', 'gastro owner: SCANNER behaviour intentionally unchanged (out of M1 scope)');

  // B-1 — MARKETING is excluded from campaigns by ROLE, not only because it has no email.
  const fullyEligible = { emailOptIn: true, email: 'x@y.com', emailVerified: new Date(), status: 'ACTIVE', userTenantId: 't', campaignTenantId: 't' };
  const staffCheck = isEmailCampaignEligible({ ...fullyEligible, role: Role.MARKETING });
  assert(!staffCheck.ok && staffCheck.reason === 'STAFF_ROLE', 'campaign eligibility: MARKETING rejected even with email, verification and opt-in');
  assert(isEmailCampaignEligible({ ...fullyEligible, role: Role.USER }).ok === true, 'campaign eligibility: regular users unaffected');
  const scannerCheck = isEmailCampaignEligible({ ...fullyEligible, role: Role.SCANNER });
  assert(!scannerCheck.ok && scannerCheck.reason === 'SCANNER_ROLE', 'campaign eligibility: SCANNER reason unchanged');
  let captured: { where: { role: { notIn: string[] } } } | undefined;
  const staffRowFromBrokenDb = { id: 'mk', email: 'mk@y.com', emailVerified: new Date(), status: 'ACTIVE', role: Role.MARKETING, tenantId: 't', preferences: null };
  const audience = new CampaignAudienceService({
    userMarketingPreference: { findMany: async () => [{ userId: 'mk' }] },
    user: { findMany: async (args: typeof captured) => { captured = args; return [staffRowFromBrokenDb]; } },
  } as never);
  const members = await audience.resolve({ tenantId: 't', campaignTenantId: 't', audienceKind: 'ALL_ELIGIBLE', contentType: 'GASTRO_DISCOUNT', contentId: 'c' });
  assert(!!captured?.where.role.notIn.includes('MARKETING') && captured.where.role.notIn.includes('SCANNER'), 'campaign audience query excludes MARKETING and SCANNER roles');
  assert(members.length === 0, 'campaign audience: a MARKETING row is dropped even if the DB filter were bypassed (second line of defence)');

  // I-4a — AuthService.login with a staff account in every state (username identifier, no email).
  const PASSWORD = 'Correct-Horse-Battery-9';
  const staffRow = (over: Record<string, unknown> = {}) => ({
    id: 'm1', tenantId: 'tenant-a', email: null, username: 'ana.mk', role: Role.MARKETING, status: 'ACTIVE', firstName: 'Ana', lastName: 'Mk',
    passwordHash: hashPassword(PASSWORD), emailVerified: new Date(), sessionsRevokedAt: null, deletedAt: null,
    tenant: { isActive: true, deletedAt: null }, scannerAccountAsScanner: null,
    marketingStaffAccount: { accessRevokedAt: null }, ...over,
  });
  const loginWith = (row: Record<string, unknown> | null, password = PASSWORD) => {
    const svc = Object.create(AuthService.prototype) as unknown as {
      login: (b: unknown) => Promise<unknown>;
      [k: string]: unknown;
    };
    const limiter = { consume: () => ({ ok: true }) };
    svc.loginIpLimiter = limiter;
    svc.loginIdentifierLimiter = limiter;
    svc.prisma = { user: { findFirst: async ({ where }: { where: { username?: string; deletedAt: null } }) => (row && row.username === where.username && row.deletedAt === where.deletedAt ? row : null) } };
    svc.authSessions = { issueSessionForUser: async () => { throw new Error('SESSION_ISSUED'); } };
    return svc.login({ email: 'ana.mk', password, clientType: 'WEB' });
  };
  await rejects(() => loginWith(staffRow({ status: 'SUSPENDED' })), UnauthorizedException, 'login: SUSPENDED/REVOKED staff cannot sign in (401)');
  await rejects(() => loginWith(staffRow({ status: 'DELETED', deletedAt: new Date(), username: null, passwordHash: null })), UnauthorizedException, 'login: DELETED staff cannot sign in (401)');
  await rejects(() => loginWith(staffRow({ tenant: { isActive: false, deletedAt: null } })), UnauthorizedException, 'login: staff of an inactive tenant cannot sign in (401)');
  await rejects(() => loginWith(staffRow(), 'wrong-password-1'), UnauthorizedException, 'login: wrong password → 401');
  try { await loginWith(staffRow()); } catch (e) { assert((e as Error).message === 'SESSION_ISSUED', 'login: ACTIVE staff reaches issuance and nothing else rejected it'); }
}

async function testUploadsGeoAndMetrics() {
  // ── M1.1-S2 uploads: staff cannot use the consumer "user" scope; every other role/scope is unchanged.
  const uploads = new UploadsAuthorizationService(
    { hasProducerAccess: async () => false, hasGastroAccess: async () => false, hasHotelAccess: async () => false } as never,
    {} as never,
  );
  const up = (role: string, fields: Record<string, unknown>) =>
    uploads.assertCanUploadPublicImage({ id: 'u1', tenantId: 'tenant-a', role }, fields as never);
  await rejects(() => up(Role.MARKETING, { scope: 'user', entityId: 'u1', purpose: 'profile' }), ForbiddenException, 'uploads: MARKETING cannot upload a personal profile image');
  await rejects(() => up(Role.MARKETING, { scope: 'platform', entityId: 'x', purpose: 'banner' }), ForbiddenException, 'uploads: MARKETING cannot use the platform scope');
  await rejects(() => up(Role.MARKETING, { scope: 'gastro', entityId: 'g1', purpose: 'banner' }), ForbiddenException, 'uploads: MARKETING has no commercial upload scope (no memberships)');
  await rejects(() => up(Role.MARKETING, { scope: 'rental', entityId: 'r1', purpose: 'banner' }), ForbiddenException, 'uploads: MARKETING cannot use the rental scope');
  assert((await up(Role.ADMIN, { scope: 'platform', entityId: 'x', purpose: 'banner' })) === undefined, 'uploads: ADMIN keeps full access (future campaign images stay possible via ADMIN or a dedicated scope)');
  assert((await up(Role.USER, { scope: 'user', entityId: 'u1', purpose: 'profile' })) === undefined, 'uploads: a USER can still upload its own profile image');
  await rejects(() => up(Role.USER, { scope: 'user', entityId: 'someone-else', purpose: 'profile' }), ForbiddenException, 'uploads: a USER still cannot upload for another user');
  assert((await up(Role.SCANNER, { scope: 'user', entityId: 'u1', purpose: 'profile' })) === undefined, 'uploads: SCANNER behaviour unchanged');

  // ── geo: the paid address geocoder rejects staff; public lookups stay open.
  const geo = GeoController.prototype as unknown as Record<string, object>;
  const geoGuards = (Reflect.getMetadata('__guards__', geo.resolveAddress) as unknown[]) ?? [];
  assert(geoGuards.includes(NotStaffAccountGuard) && geoGuards.indexOf(NotStaffAccountGuard) > 0, 'geo: resolve-address rejects staff, after authentication');
  assert(((Reflect.getMetadata('__guards__', geo.listProvinces) as unknown[]) ?? []).length === 0, 'geo: provinces lookup stays public');
  assert(((Reflect.getMetadata('__guards__', geo.listLocalities) as unknown[]) ?? []).length === 0, 'geo: localities lookup stays public');

  // ── commercial visitor metrics: authenticated staff is not counted; everyone else is counted as before.
  const writes = { event: 0, gastro: 0, producer: 0 };
  const prisma = {
    event: { findFirst: async () => ({ id: 'e1', producerId: 'p', producerProfileId: null }), update: async () => { writes.event += 1; } },
    gastroProfile: { findFirst: async () => ({ id: 'g1' }), update: async () => { writes.gastro += 1; } },
    gastroProfileView: { create: async () => undefined },
    producerProfile: { findFirst: async () => ({ id: 'pp1' }), update: async () => { writes.producer += 1; } },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  };
  const managers = new Set(['manager']);
  const profilesAuth = {
    canManageEvent: async (_t: string, id: string) => managers.has(id),
    canManageGastroProfile: async (_t: string, id: string) => managers.has(id),
    canManageProducerProfile: async (_t: string, id: string) => managers.has(id),
  };
  const engagement = new PublicEngagementService(prisma as never, profilesAuth as never);
  const viewers: Array<[string, { id: string; tenantId: string; role: string } | undefined, boolean]> = [
    ['anonymous visitor', undefined, true],
    ['USER', { id: 'u1', tenantId: 'tenant-a', role: Role.USER }, true],
    ['SCANNER', { id: 's1', tenantId: 'tenant-a', role: Role.SCANNER }, true],
    ['commercial non-manager', { id: 'c1', tenantId: 'tenant-a', role: Role.PRODUCER_OWNER }, true],
    ['ADMIN', { id: 'a1', tenantId: 'tenant-a', role: Role.ADMIN }, false],
    ['profile manager', { id: 'manager', tenantId: 'tenant-a', role: Role.USER }, false],
    ['MARKETING staff', { id: 'm1', tenantId: 'tenant-a', role: Role.MARKETING }, false],
  ];
  for (const [label, viewer, counted] of viewers) {
    for (const [kind, call, key] of [
      ['event', () => engagement.recordEventView('tenant-a', 'e1', viewer), 'event'],
      ['gastro profile', () => engagement.recordGastroProfileView('tenant-a', 'g1', viewer), 'gastro'],
      ['producer profile', () => engagement.recordProducerProfileView('tenant-a', 'pp1', viewer), 'producer'],
    ] as const) {
      const before = writes[key];
      const result = await call();
      assert(result.recorded === counted && writes[key] - before === (counted ? 1 : 0), `metrics: ${kind} view by ${label} ${counted ? 'is counted' : 'is not counted'}`);
    }
  }
}

async function main() {
  testGuardBehaviour();
  testGuardIsAppliedEverywhere();
  await testPublicOrders();
  await testApplyRoleAndTransfers();
  await testAuditFindings();
  await testUploadsGeoAndMetrics();
  console.log('\nALL STAFF/CONSUMER SEPARATION UNIT TESTS PASSED (mocks only; no PostgreSQL/HTTP/Google integration executed)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
