/**
 * V3.4-E3.2 — Full-stack PostgreSQL + Multi-Instance NestJS HTTP verification suite.
 * Covers all mandatory E3.2 scenarios: login across all 7 roles, SHA-256 DB storage, rotation,
 * real multi-instance concurrency, replay detection vs random-secret DoS resistance, logout,
 * password change, suspended/deleted/scanner-deactivated revocation, live role verification,
 * cross-tenant isolation, legacy `sid`-less transition + sunset, QR claim + gastro rails + scanner
 * validation after refresh, and session survival across API server restart/redeploy.
 *
 * Run: pnpm --filter api run test:v34-e32-auth-http
 */
import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import {
  AUTH_REFRESH_ERROR_CODES,
  AUTH_SESSION_REVOKE_REASONS,
  type AuthLoginResponse,
  type AuthRefreshResponse,
} from '@yo-te-invito/shared';
import { createOpaqueRefreshSecret, formatOpaqueRefreshToken } from '../src/auth/auth-session.util';
import {
  httpJson,
  startEphemeralApiInstance,
  withE32SeededWorld,
  type StartedApiInstance,
} from './lib/e32-auth-http-harness';

const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-in-production';

let passed = 0;
function check(cond: unknown, label: string): asserts cond {
  if (!cond) {
    throw new Error(`FAIL: ${label}`);
  }
  passed += 1;
  console.log(`OK [${passed}]: ${label}`);
}

function decodeJwtPayload(token: string): {
  sub: string;
  tenantId: string;
  role: string;
  sid?: string;
  iat: number;
  exp: number;
} {
  return JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString('utf8'));
}

async function main() {
  let instanceA: StartedApiInstance | null = null;
  let instanceB: StartedApiInstance | null = null;
  let instanceC: StartedApiInstance | null = null;

  try {
    [instanceA, instanceB] = await Promise.all([
      startEphemeralApiInstance(),
      startEphemeralApiInstance(),
    ]);
    const urlA = instanceA.baseUrl;
    const urlB = instanceB.baseUrl;
    const jwt = new JwtService({ secret: JWT_SECRET });

    await withE32SeededWorld(async (prisma, world) => {
      // 1. Login across all 7 roles + SHA-256 hash-only persistence in PostgreSQL
      const roleCases = [
        ['USER', world.users.userA.email, 'WEB'],
        ['ADMIN', world.users.adminA.email, 'WEB'],
        ['GASTRO_OWNER', world.users.gastroOwnerA.email, 'WEB'],
        ['PRODUCER_OWNER', world.users.producerOwnerA.email, 'WEB'],
        ['HOTEL_OWNER', world.users.hotelOwnerA.email, 'WEB'],
        ['REFERRER', world.users.referrerA.email, 'WEB'],
        ['SCANNER', world.users.scannerA.username, 'SCANNER'],
      ] as const;

      for (const [expectedRole, identifier, clientType] of roleCases) {
        const res = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
          body: { identifier, password: world.password, tenantId: world.tenantA, clientType },
        });
        check(
          (res.status === 200 || res.status === 201) && res.body.user.role === expectedRole,
          `login ${expectedRole} -> ${res.status}`,
        );
        check(Boolean(res.body.refreshToken), `login ${expectedRole} issues opaque refreshToken`);
        const claims = decodeJwtPayload(res.body.token);
        check(Boolean(claims.sid), `login ${expectedRole} JWT embeds revocable sid`);
        const ttlSec = claims.exp - claims.iat;
        if (clientType === 'SCANNER') {
          check(ttlSec >= 43_000, `SCANNER accessToken uses 12h shift TTL (got ${ttlSec}s)`);
        } else {
          check(ttlSec <= 960, `WEB accessToken uses short 15m TTL (got ${ttlSec}s)`);
        }
        const dbRow = await prisma.authSession.findUniqueOrThrow({ where: { id: claims.sid! } });
        check(
          /^[0-9a-f]{64}$/.test(dbRow.tokenHash) && !res.body.refreshToken!.includes(dbRow.tokenHash),
          `${expectedRole}: PostgreSQL stores ONLY 64-char SHA-256 hash (never raw refreshToken)`,
        );
      }

      // 2 & 3. Expired accessToken + valid refreshToken rotation & Condition #2 (no refresh from expired JWT)
      const userLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.userA.email, password: world.password, tenantId: world.tenantA },
      });
      const sidUser1 = decodeJwtPayload(userLogin.body.token).sid!;
      const expiredUserJwt = jwt.sign(
        {
          sub: world.users.userA.id,
          tenantId: world.tenantA,
          role: 'USER',
          sid: sidUser1,
          iat: Math.floor(Date.now() / 1000) - 1200,
        },
        { expiresIn: '60s' },
      );

      const meExpired = await httpJson(urlA, 'GET', '/me/account', { token: expiredUserJwt });
      check(meExpired.status === 401, 'expired accessToken -> 401 on protected endpoint');

      const pubExpired = await httpJson(
        urlA,
        'GET',
        `/public/events?tenantId=${encodeURIComponent(world.tenantA)}&category=gastro`,
        { token: expiredUserJwt },
      );
      check(pubExpired.status === 401, 'expired accessToken -> 401 on OptionalJwtOrDevAuthGuard (never silent downgrade)');

      const refreshWithExpiredJwt = await httpJson<{ code?: string }>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: expiredUserJwt },
      });
      check(
        refreshWithExpiredJwt.status === 401 &&
          refreshWithExpiredJwt.body.code === AUTH_REFRESH_ERROR_CODES.INVALID_REFRESH_TOKEN,
        'Condition #2: /auth/refresh strictly rejects an expired access JWT',
      );

      const rotated1 = await httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: userLogin.body.refreshToken },
      });
      check(
        rotated1.status === 200 && rotated1.body.refreshToken !== userLogin.body.refreshToken,
        'valid opaque refreshToken rotates to new refreshToken + fresh accessToken',
      );
      const meAfterRefresh = await httpJson<{ id: string }>(urlA, 'GET', '/me/account', {
        token: rotated1.body.token,
      });
      check(meAfterRefresh.status === 200 && meAfterRefresh.body.id === world.users.userA.id, 'GET /me/account succeeds with refreshed accessToken');

      // 4 & 5. Idle `expiresAt` expiration & Non-extendable `absoluteExpiresAt` max lifetime
      const idleLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.userA.email, password: world.password, tenantId: world.tenantA },
      });
      const idleSid = decodeJwtPayload(idleLogin.body.token).sid!;
      await prisma.authSession.update({
        where: { id: idleSid },
        data: { expiresAt: new Date(Date.now() - 5_000) },
      });
      const idleRes = await httpJson<{ code?: string }>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: idleLogin.body.refreshToken },
      });
      const idleRow = await prisma.authSession.findUniqueOrThrow({ where: { id: idleSid } });
      check(
        idleRes.status === 401 &&
          idleRes.body.code === AUTH_REFRESH_ERROR_CODES.REFRESH_EXPIRED &&
          idleRow.revokeReason === AUTH_SESSION_REVOKE_REASONS.IDLE_EXPIRED,
        'expired idle refreshToken -> 401 REFRESH_EXPIRED and persists IDLE_EXPIRED',
      );

      const maxLifeLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.userA.email, password: world.password, tenantId: world.tenantA },
      });
      const maxLifeSid = decodeJwtPayload(maxLifeLogin.body.token).sid!;
      const soonAbs = new Date(Date.now() + 2_000);
      await prisma.authSession.update({
        where: { id: maxLifeSid },
        data: { absoluteExpiresAt: soonAbs },
      });
      const cappedRefresh = await httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: maxLifeLogin.body.refreshToken },
      });
      check(
        cappedRefresh.status === 200 &&
          new Date(cappedRefresh.body.sessionExpiresAt).getTime() <= soonAbs.getTime(),
        'sliding rotation never extends sessionExpiresAt past absoluteExpiresAt',
      );
      await prisma.authSession.update({
        where: { id: maxLifeSid },
        data: { absoluteExpiresAt: new Date(Date.now() - 1_000) },
      });
      const maxLifeRes = await httpJson<{ code?: string }>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: cappedRefresh.body.refreshToken },
      });
      check(
        maxLifeRes.status === 401 &&
          maxLifeRes.body.code === AUTH_REFRESH_ERROR_CODES.SESSION_MAX_LIFETIME,
        'exceeding absoluteExpiresAt -> 401 SESSION_MAX_LIFETIME',
      );

      // 6 & 7. Explicit logout immediately invalidates BOTH refreshToken AND active accessToken
      const logoutRes = await httpJson<{ revoked: boolean }>(urlA, 'POST', '/auth/logout', {
        token: rotated1.body.token,
        body: { refreshToken: rotated1.body.refreshToken },
      });
      check(logoutRes.status === 200 && logoutRes.body.revoked === true, 'POST /auth/logout revokes session');
      const meAfterLogout = await httpJson(urlA, 'GET', '/me/account', { token: rotated1.body.token });
      const refreshAfterLogout = await httpJson<{ code?: string }>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: rotated1.body.refreshToken },
      });
      check(
        meAfterLogout.status === 401 &&
          refreshAfterLogout.status === 401 &&
          refreshAfterLogout.body.code === AUTH_REFRESH_ERROR_CODES.SESSION_REVOKED,
        'logout immediately invalidates both active accessToken and refreshToken',
      );

      // 8. Multi-instance concurrency across Instance A and Instance B + Forged DoS + True Replay!
      const concLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.gastroOwnerA.email, password: world.password, tenantId: world.tenantA },
      });
      const concSid = decodeJwtPayload(concLogin.body.token).sid!;
      const r1Token = concLogin.body.refreshToken!;

      // Fire 4 simultaneous refresh calls with the SAME R1 across TWO distinct NestJS instances!
      const [cA1, cB1, cA2, cB2] = await Promise.all([
        httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', { body: { refreshToken: r1Token } }),
        httpJson<AuthRefreshResponse>(urlB, 'POST', '/auth/refresh', { body: { refreshToken: r1Token } }),
        httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', { body: { refreshToken: r1Token } }),
        httpJson<AuthRefreshResponse>(urlB, 'POST', '/auth/refresh', { body: { refreshToken: r1Token } }),
      ]);
      check(
        cA1.status === 200 && cB1.status === 200 && cA2.status === 200 && cB2.status === 200,
        `Condition #1: 4 concurrent refreshes across 2 server instances ALL succeeded (${cA1.status},${cB1.status},${cA2.status},${cB2.status})`,
      );
      const afterBurstRow = await prisma.authSession.findUniqueOrThrow({ where: { id: concSid } });
      check(
        afterBurstRow.revokedAt === null && afterBurstRow.generation === 2,
        'concurrent burst across instances produced zero false TOKEN_REUSE revocations',
      );

      // Forged random secret with known `concSid` MUST NOT revoke the legitimate session!
      const forgedToken = formatOpaqueRefreshToken(concSid, createOpaqueRefreshSecret());
      const forgedRes = await httpJson<{ code?: string }>(urlB, 'POST', '/auth/refresh', {
        body: { refreshToken: forgedToken },
      });
      const afterForgedRow = await prisma.authSession.findUniqueOrThrow({ where: { id: concSid } });
      check(
        forgedRes.status === 401 &&
          forgedRes.body.code === AUTH_REFRESH_ERROR_CODES.INVALID_REFRESH_TOKEN &&
          afterForgedRow.revokedAt === null,
        'forged secret against known sid returns 401 WITHOUT revoking victim session',
      );

      // Either sibling token (e.g. Instance B's cB2) rotates cleanly to G=3!
      const rotG3 = await httpJson<AuthRefreshResponse>(urlB, 'POST', '/auth/refresh', {
        body: { refreshToken: cB2.body.refreshToken },
      });
      check(rotG3.status === 200, 'sibling refreshToken from Instance B rotates cleanly to G=3');

      // Now replay consumed R1 -> MUST detect TOKEN_REUSE and commit revocation in PostgreSQL!
      const replayRes = await httpJson<{ code?: string }>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: r1Token },
      });
      const afterReplayRow = await prisma.authSession.findUniqueOrThrow({ where: { id: concSid } });
      check(
        replayRes.status === 401 &&
          replayRes.body.code === AUTH_REFRESH_ERROR_CODES.REFRESH_TOKEN_REUSED &&
          afterReplayRow.revokedAt !== null &&
          afterReplayRow.revokeReason === AUTH_SESSION_REVOKE_REASONS.TOKEN_REUSE,
        'replaying consumed R1 triggers 401 REFRESH_TOKEN_REUSED and commits revocation in DB',
      );
      const g3AfterReplay = await httpJson(urlA, 'GET', '/me/account', { token: rotG3.body.token });
      check(g3AfterReplay.status === 401, 'compromised session revocation immediately kills G=3 accessToken too');

      // 9. Distinct identities & Cross-tenant isolation
      const [loginA, loginB] = await Promise.all([
        httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
          body: { email: world.users.userA.email, password: world.password, tenantId: world.tenantA },
        }),
        httpJson<AuthLoginResponse>(urlB, 'POST', '/auth/login', {
          body: { email: world.users.userB.email, password: world.password, tenantId: world.tenantB },
        }),
      ]);
      const [refA, refB] = await Promise.all([
        httpJson<AuthRefreshResponse>(urlB, 'POST', '/auth/refresh', { body: { refreshToken: loginA.body.refreshToken } }),
        httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', { body: { refreshToken: loginB.body.refreshToken } }),
      ]);
      check(
        refA.body.user.id === world.users.userA.id &&
          refA.body.user.tenantId === world.tenantA &&
          refB.body.user.id === world.users.userB.id &&
          refB.body.user.tenantId === world.tenantB,
        'concurrent refreshes for distinct users/tenants never cross-contaminate identities',
      );
      const crossTenantForgedJwt = jwt.sign(
        { sub: world.users.userA.id, tenantId: world.tenantB, role: 'USER', sid: decodeJwtPayload(refA.body.token).sid },
        { expiresIn: '15m' },
      );
      const crossTenantCheck = await httpJson(urlA, 'GET', '/me/account', { token: crossTenantForgedJwt });
      check(crossTenantCheck.status === 401, 'cross-tenant JWT mismatch is strictly rejected with 401');

      // 10. Live permissions & role change verification (Condition #4)
      const adminLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.adminA.email, password: world.password, tenantId: world.tenantA },
      });
      const adminListOk = await httpJson(urlA, 'GET', '/admin/users?limit=5', { token: adminLogin.body.token });
      check(adminListOk.status === 200, 'ADMIN accesses /admin/users -> 200');

      // Representative data for the comingSoon gate: APPROVED public events of event/hotel exist in this tenant,
      // so an empty list below means "gate closed", never "no data". Gastro is public since the launch.
      const listIds = async (category: string, token?: string) => {
        const r = await httpJson<{ data: Array<{ id: string }> }>(
          urlA,
          'GET',
          `/public/events?tenantId=${encodeURIComponent(world.tenantA)}&category=${category}`,
          token ? { token } : {},
        );
        return { status: r.status, ids: (r.body.data ?? []).map((x) => x.id) };
      };
      const adminSeesEvent = await listIds('event', adminLogin.body.token);
      const adminSeesHotel = await listIds('hotel', adminLogin.body.token);
      check(
        adminSeesEvent.ids.includes(world.restrictedEventIds.event) &&
          adminSeesHotel.ids.includes(world.restrictedEventIds.hotel),
        'ADMIN previews the comingSoon categories (event + hotel fixtures are visible: the gate check is representative)',
      );
      const anonEvent = await listIds('event');
      const anonHotel = await listIds('hotel');
      check(
        anonEvent.status === 200 && anonHotel.status === 200 && anonEvent.ids.length === 0 && anonHotel.ids.length === 0,
        'anonymous: event and hotel stay restricted even though fixtures exist (empty list)',
      );
      const anonGastro = await listIds('gastro');
      check(anonGastro.status === 200, 'anonymous: gastro answers 200 (public category)');

      // Downgrade adminA -> USER in DB while JWT still says `role: 'ADMIN'`!
      await prisma.user.update({ where: { id: world.users.adminA.id }, data: { role: 'USER' } });
      const adminListAfterDowngrade = await httpJson(urlA, 'GET', '/admin/users?limit=5', {
        token: adminLogin.body.token,
      });
      const eventPreviewAfterDowngrade = await listIds('event', adminLogin.body.token);
      const hotelPreviewAfterDowngrade = await listIds('hotel', adminLogin.body.token);
      const adminRefreshedAsUser = await httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: adminLogin.body.refreshToken },
      });
      check(
        adminListAfterDowngrade.status === 403 &&
          eventPreviewAfterDowngrade.ids.length === 0 &&
          hotelPreviewAfterDowngrade.ids.length === 0 &&
          adminRefreshedAsUser.body.user.role === 'USER',
        'Condition #4: downgraded role in DB immediately blocks admin route (403), comingSoon preview, and updates refreshed JWT',
      );
      await prisma.user.update({ where: { id: world.users.adminA.id }, data: { role: 'ADMIN' } });

      // 11. Password change revokes all sessions + Legacy `sid`-less JWT transition & sunset
      const legacyTokenBeforePw = jwt.sign(
        { sub: world.users.userA.id, tenantId: world.tenantA, role: 'USER' },
        { expiresIn: '7d' },
      );
      // Deterministic window control (independent of today's date and of the default cutoff, which has
      // already passed): one instance with an explicit OPEN window (+1h; the server clamps it to <= 8d) and
      // another with a window CLOSED in the past. Both share the same database as the default instance.
      const openWindowInstance = await startEphemeralApiInstance({
        AUTH_LEGACY_JWT_UNTIL: new Date(Date.now() + 3_600_000).toISOString(),
      });
      let newPassword: string;
      try {
      const legacyOk = await httpJson(openWindowInstance.baseUrl, 'GET', '/me/account', { token: legacyTokenBeforePw });
      check(legacyOk.status === 200, 'legacy 7d JWT without sid works during bounded transition window (explicit open window)');
      const legacyDefaultClosed = await httpJson(urlA, 'GET', '/me/account', { token: legacyTokenBeforePw });
      check(
        legacyDefaultClosed.status === 401,
        'legacy JWT without sid is rejected by the default configuration once the default cutoff (2026-12-06) has passed',
      );

      const sunsetInstance = await startEphemeralApiInstance({
        AUTH_LEGACY_JWT_UNTIL: '2020-01-01T00:00:00.000Z',
      });
      try {
        const legacyAfterSunset = await httpJson(sunsetInstance.baseUrl, 'GET', '/me/account', {
          token: legacyTokenBeforePw,
        });
        check(
          legacyAfterSunset.status === 401,
          'Condition #2: legacy JWT without sid is rejected once AUTH_LEGACY_JWT_UNTIL passes',
        );
      } finally {
        await sunsetInstance.close();
      }

      newPassword = 'UpdatedPassword456!';
      const pwChangeRes = await httpJson(urlA, 'POST', '/me/account/change-password', {
        token: refA.body.token,
        body: { currentPassword: world.password, newPassword },
      });
      check(pwChangeRes.status === 200 || pwChangeRes.status === 201, 'POST /me/account/change-password succeeds');
      const oldAccessAfterPw = await httpJson(urlA, 'GET', '/me/account', { token: refA.body.token });
      const oldLegacyAfterPw = await httpJson(urlA, 'GET', '/me/account', { token: legacyTokenBeforePw });
      const oldRefreshAfterPw = await httpJson(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: refA.body.refreshToken },
      });
      // The decisive check for legacy tokens runs where the window is OPEN: a 401 there can only come from the revocation.
      const oldLegacyAfterPwOpenWindow = await httpJson(openWindowInstance.baseUrl, 'GET', '/me/account', {
        token: legacyTokenBeforePw,
      });
      check(
        oldAccessAfterPw.status === 401 &&
          oldLegacyAfterPw.status === 401 &&
          oldLegacyAfterPwOpenWindow.status === 401 &&
          oldRefreshAfterPw.status === 401,
        'password change immediately revokes sid sessions, refreshTokens, AND legacy sid-less JWTs (also with the window open)',
      );
      } finally {
        await openWindowInstance.close();
      }

      // Re-login with new password succeeds!
      const reloginUserA = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.userA.email, password: newPassword, tenantId: world.tenantA },
      });
      check(
        reloginUserA.status === 200 || reloginUserA.status === 201,
        'login with new password after password change succeeds',
      );

      // 12. Suspended user, Deactivated scanner, & Deleted user revocation
      await prisma.user.update({ where: { id: world.users.hotelOwnerA.id }, data: { status: 'SUSPENDED' } });
      const suspLogin = await httpJson(urlA, 'POST', '/auth/login', {
        body: { email: world.users.hotelOwnerA.email, password: world.password, tenantId: world.tenantA },
      });
      check(suspLogin.status === 401, 'suspended account cannot log in');

      const scannerLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { identifier: world.users.scannerA.username, password: world.password, clientType: 'SCANNER' },
      });
      const gastroOwnerLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.gastroOwnerA.email, password: world.password, tenantId: world.tenantA },
      });
      const deactRes = await httpJson(
        urlA,
        'PATCH',
        `/gastro/scanners/${world.users.scannerA.scannerAccountId}`,
        { token: gastroOwnerLogin.body.token, body: { isActive: false } },
      );
      check(deactRes.status === 200, 'gastro owner deactivates scanner account');
      const scannerTargetsBlocked = await httpJson(urlA, 'GET', '/scanner/scan-targets', {
        token: scannerLogin.body.token,
      });
      const scannerRefreshBlocked = await httpJson(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: scannerLogin.body.refreshToken },
      });
      check(
        scannerTargetsBlocked.status === 401 && scannerRefreshBlocked.status === 401,
        'deactivating scanner immediately blocks active scanner Bearer and refreshToken',
      );
      // Reactivate scanner for QR validation test below
      await httpJson(
        urlA,
        'PATCH',
        `/gastro/scanners/${world.users.scannerA.scannerAccountId}`,
        { token: gastroOwnerLogin.body.token, body: { isActive: true } },
      );

      // Admin deletes user -> sessions wiped & blocked
      const delTargetLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.deletableUserA.email, password: world.password, tenantId: world.tenantA },
      });
      const adminFreshLogin = await httpJson<AuthLoginResponse>(urlA, 'POST', '/auth/login', {
        body: { email: world.users.adminA.email, password: world.password, tenantId: world.tenantA },
      });
      const delRes = await httpJson(
        urlA,
        'DELETE',
        `/admin/users/${world.users.deletableUserA.id}`,
        { token: adminFreshLogin.body.token },
      );
      check(delRes.status === 200, 'admin deletes user cleanly');
      const deletedRefresh = await httpJson(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: delTargetLogin.body.refreshToken },
      });
      check(deletedRefresh.status === 401, 'deleted user refreshToken is rejected');

      // 13. QR claim + Gastro public rails + Scanner QR validation after refresh + API Restart survival!
      const refreshedBuyer = await httpJson<AuthRefreshResponse>(urlA, 'POST', '/auth/refresh', {
        body: { refreshToken: reloginUserA.body.refreshToken },
      });
      const claimRes = await httpJson<{ claimId: string; accessToken: string; qrPayload: string }>(
        urlA,
        'POST',
        `/public/gastro-discounts/${world.gastroDiscountId}/claim`,
        {
          token: refreshedBuyer.body.token,
          body: {
            tenantId: world.tenantA,
            email: world.users.userA.email,
            requestKey: randomUUID(),
          },
        },
      );
      check(
        (claimRes.status === 200 || claimRes.status === 201) && Boolean(claimRes.body.claimId),
        `QR claim after token refresh succeeds (${claimRes.status})`,
      );
      const claimRow = await prisma.gastroDiscountClaim.findUniqueOrThrow({
        where: { id: claimRes.body.claimId },
      });
      check(claimRow.userId === world.users.userA.id, 'refreshed QR claim binds authenticated userId');

      const refreshedGastroOwner = await httpJson<AuthRefreshResponse>(urlB, 'POST', '/auth/refresh', {
        body: { refreshToken: gastroOwnerLogin.body.refreshToken },
      });
      const gastroRails = await httpJson<{ data: Array<{ id: string }> }>(
        urlB,
        'GET',
        `/public/events?tenantId=${encodeURIComponent(world.tenantA)}&category=gastro&limit=20&page=1`,
        { token: refreshedGastroOwner.body.token },
      );
      check(
        gastroRails.status === 200 &&
          gastroRails.body.data.some((e) => e.id === world.gastroPublicEventId),
        'public gastro carousels load active local after token refresh (E3.1 regression-free)',
      );

      // Shut down BOTH Instance A and Instance B, boot brand-new Instance C (simulates deploy/restart!)
      await Promise.all([instanceA.close(), instanceB.close()]);
      instanceA = null;
      instanceB = null;
      instanceC = await startEphemeralApiInstance();
      const urlC = instanceC.baseUrl;

      const afterRestartRefresh = await httpJson<AuthRefreshResponse>(urlC, 'POST', '/auth/refresh', {
        body: { refreshToken: refreshedGastroOwner.body.refreshToken },
      });
      check(
        afterRestartRefresh.status === 200,
        'session survives full API restart/redeploy on new server instance C',
      );

      // Scanner logs in on Instance C, refreshes, and validates the claimed Gastro QR!
      const scannerReLogin = await httpJson<AuthLoginResponse>(urlC, 'POST', '/auth/login', {
        body: { identifier: world.users.scannerA.username, password: world.password, clientType: 'SCANNER' },
      });
      const scannerRefreshed = await httpJson<AuthRefreshResponse>(urlC, 'POST', '/auth/refresh', {
        body: { refreshToken: scannerReLogin.body.refreshToken },
      });
      const validateQr = await httpJson<{ status?: string }>(
        urlC,
        'POST',
        '/scanner/gastro-discounts/validate',
        {
          token: scannerRefreshed.body.token,
          body: {
            qrPayload:
              typeof claimRes.body.qrPayload === 'string'
                ? claimRes.body.qrPayload
                : JSON.stringify(claimRes.body.qrPayload),
            deviceId: 'e32-door-1',
          },
        },
      );
      check(
        (validateQr.status === 200 || validateQr.status === 201) &&
          validateQr.body.status === 'VALID',
        'refreshed SCANNER validates claimed gastro QR end-to-end on restarted API instance',
      );

      // --- PRE-DEPLOY ADVERSARIAL SECURITY CHECKS (SEC-E32-01, 02, 03, 04, 06) ---

      // SEC-E32-01: Unauthenticated account takeover via POST /auth/google MUST fail closed!
      const adminSessionCountBefore = await prisma.authSession.count({
        where: { userId: world.users.adminA.id },
      });
      const googleNoToken = await httpJson(urlC, 'POST', '/auth/google', {
        body: { email: world.users.adminA.email },
      });
      check(googleNoToken.status === 400, 'POST /auth/google without idToken -> 400 Bad Request');

      const googleForged = await httpJson(urlC, 'POST', '/auth/google', {
        body: {
          email: world.users.adminA.email,
          idToken: 'eyJhbGciOiJSUzI1NiIsImtpZCI6ImZha2UifQ.eyJlbWFpbCI6ImFkbWluQGUzMi50ZXN0In0.forgedsignature12345',
        },
      });
      check(
        googleForged.status === 401 || googleForged.status === 503,
        `POST /auth/google with forged idToken blocked (${googleForged.status})`,
      );
      const adminSessionCountAfter = await prisma.authSession.count({
        where: { userId: world.users.adminA.id },
      });
      check(
        adminSessionCountAfter === adminSessionCountBefore,
        'POST /auth/google zero unauthorized AuthSession minted for ADMIN',
      );

      // SEC-E32-03: POST /scanner/validate requires authentication & GET /scanner/events/:eventId/logs blocks cross-owner access
      const unauthValidate = await httpJson(
        urlC,
        'POST',
        `/scanner/validate?tenantId=${encodeURIComponent(world.tenantA)}`,
        {
          body: { eventId: world.gastroPublicEventId, qrPayload: 'any-qr' },
        },
      );
      check(unauthValidate.status === 401, 'unauthenticated POST /scanner/validate -> 401');

      const producerLoginC = await httpJson<AuthLoginResponse>(urlC, 'POST', '/auth/login', {
        body: { email: world.users.producerOwnerA.email, password: world.password, tenantId: world.tenantA },
      });
      const crossProducerLogs = await httpJson(
        urlC,
        'GET',
        `/scanner/events/${world.gastroPublicEventId}/logs?tenantId=${encodeURIComponent(world.tenantA)}`,
        { token: producerLoginC.body.token },
      );
      check(
        crossProducerLogs.status === 403,
        'PRODUCER_OWNER cannot read scan logs of another owner event (403)',
      );

      const unauthorizedOfflineSync = await httpJson(
        urlC,
        'POST',
        '/scanner/offline-validations/sync',
        {
          token: scannerRefreshed.body.token,
          body: {
            snapshotVersion: '1',
            contentId: randomUUID(),
            contentType: 'EVENT',
            validations: [{ localId: 'loc-1', qrPayload: 'qr-1', scannedAt: new Date().toISOString() }],
          },
        },
      );
      check(
        unauthorizedOfflineSync.status === 403 || unauthorizedOfflineSync.status === 404,
        `SCANNER cannot sync offline validations for unassigned event (${unauthorizedOfflineSync.status})`,
      );

      // SEC-E32-06: Admin cannot self-demote via PATCH /admin/users/:userId/role
      const adminBackupLogin = await httpJson<AuthLoginResponse>(urlC, 'POST', '/auth/login', {
        body: { email: world.users.adminBackupA.email, password: world.password, tenantId: world.tenantA },
      });
      const selfDemote = await httpJson(
        urlC,
        'PATCH',
        `/admin/users/${world.users.adminBackupA.id}/role`,
        {
          token: adminBackupLogin.body.token,
          body: { role: 'USER' },
        },
      );
      check(selfDemote.status === 403, 'ADMIN self-demotion blocked with 403');

      // SEC-E32-02: Live HTTP replay after >32 rotations (`consumedHashes` eviction) STILL revokes session!
      const evictionLogin = await httpJson<AuthLoginResponse>(urlC, 'POST', '/auth/login', {
        body: { email: world.users.referrerA.email, password: world.password, tenantId: world.tenantA },
      });
      const evictedTokenR1 = evictionLogin.body.refreshToken!;
      const evictionSid = decodeJwtPayload(evictionLogin.body.token).sid!;
      // Fast-forward session to generation=36 with empty consumedHashes (simulating >32 rotations evicting R_1)
      await prisma.authSession.update({
        where: { id: evictionSid },
        data: {
          generation: 36,
          tokenHash: 'f'.repeat(64),
          activeGenerationHashes: ['f'.repeat(64)],
          previousHashes: [],
          graceUntil: null,
          consumedHashes: [],
        },
      });
      const evictedReplayHttp = await httpJson<{ code?: string }>(urlC, 'POST', '/auth/refresh', {
        body: { refreshToken: evictedTokenR1 },
      });
      const evictedRow = await prisma.authSession.findUniqueOrThrow({ where: { id: evictionSid } });
      check(
        evictedReplayHttp.status === 401 &&
          evictedReplayHttp.body.code === AUTH_REFRESH_ERROR_CODES.REFRESH_TOKEN_REUSED &&
          evictedRow.revokeReason === AUTH_SESSION_REVOKE_REASONS.TOKEN_REUSE,
        'live HTTP replay of R_1 after >32 rotations (consumedHashes empty) triggers 401 REFRESH_TOKEN_REUSED and revokes session',
      );
    });

  console.log(`\nALL ${passed} V3.4 E3.2 HTTP + POSTGRESQL + MULTI-INSTANCE CHECKS PASSED.`);
  process.exit(0);
} finally {
    await Promise.all([
      instanceA?.close().catch(() => undefined),
      instanceB?.close().catch(() => undefined),
      instanceC?.close().catch(() => undefined),
    ]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
