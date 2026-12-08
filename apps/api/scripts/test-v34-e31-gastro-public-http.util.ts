/**
 * V3.4-E3.1 — Gastro category rails vs discounts vs map over real HTTP + PostgreSQL.
 *
 * Reproduces the production symptom: a browser whose NextAuth session outlives the API token
 * (session 30 d, API JWT 7 d) still renders the Gastronomía landing, but `/public/events`
 * rejects the stale Bearer with 401 while `/public/gastro-discounts` (no auth guard) answers 200.
 * Reproduce el síntoma de producción: descuentos 200, locales 401 con el mismo token vencido.
 * Also covers: valid roles list every ACTIVE published local (two per owner = two cards), hidden
 * states, anonymous comingSoon gate, publish / suspend / edit through the real sync service,
 * map parity and cross-tenant isolation.
 *
 * Run (API up, same DB): API_URL=http://localhost:3011 pnpm --filter api run test:v34-e31-gastro-public-http
 */
import { JwtService } from '@nestjs/jwt';
import { GastroPublicEventSyncService } from '../src/modules/gastro/gastro-public-event-sync.service';
import { withGastroMapDb } from './lib/gastro-map-db-seed';

const API_URL = (process.env.API_URL ?? 'http://localhost:3001').replace(/\/$/, '');
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-secret-change-in-production';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', msg);
    return;
  }
  console.log('OK:', msg);
}

type Json = { data?: Array<{ id: string }>; code?: string };

async function get(path: string, token?: string): Promise<{ status: number; body: Json }> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Json) : {} };
}

async function apiReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  if (!(await apiReachable())) {
    console.log(`HTTP integration: NOT RUN — API no disponible en ${API_URL}`);
    return;
  }
  const jwt = new JwtService({ secret: JWT_SECRET });

  const result = await withGastroMapDb(async (prisma, seed) => {
    const t = encodeURIComponent(seed.tenantId);
    const railsPath = `/public/events?tenantId=${t}&category=gastro&sort=recent&limit=20&page=1`;
    const discountsPath = `/public/gastro-discounts?tenantId=${t}&limit=50`;
    const mapPath = `/public/gastro-locations/map?tenantId=${t}`;

    const eventIdOf = async (profileId: string) =>
      (await prisma.gastroProfile.findUniqueOrThrow({ where: { id: profileId } })).publicEventId!;
    const visibleEvents = await Promise.all(
      [seed.visible, seed.visibleTwin, seed.noCoordinates, seed.nullIsland, seed.dataImage].map(eventIdOf),
    );
    const hiddenEvents = await Promise.all([seed.draft, seed.pending, seed.suspended].map(eventIdOf));

    const adminUser = await prisma.user.create({
      data: {
        tenantId: seed.tenantId,
        email: `e31-admin-${seed.tenantId}@gmap.test`,
        firstName: 'E31',
        lastName: 'Admin',
        role: 'ADMIN',
        status: 'ACTIVE',
      },
    });
    // Tokens WITH a real `sid` (AuthSession row): the legacy sid-less JWT window closed on 2026-12-06,
    // so sid-less fixtures would be rejected (401) for a reason unrelated to the gate under test.
    const mintWithSession = async (userId: string, role: string, extra: Record<string, unknown> = {}, expiresIn = '7d') => {
      const now = Date.now();
      const session = await prisma.authSession.create({
        data: {
          tenantId: seed.tenantId,
          userId,
          clientType: 'WEB',
          tokenHash: 'e31-fixture-not-a-real-hash',
          absoluteExpiresAt: new Date(now + 30 * 86400_000),
          expiresAt: new Date(now + 7 * 86400_000),
        },
        select: { id: true },
      });
      return jwt.sign({ sub: userId, tenantId: seed.tenantId, role, sid: session.id, ...extra }, { expiresIn });
    };
    const admin = await mintWithSession(adminUser.id, 'ADMIN');
    const owner = await mintWithSession(seed.ownerId, 'GASTRO_OWNER');
    const expired = await mintWithSession(adminUser.id, 'ADMIN', { iat: Math.floor(Date.now() / 1000) - 8 * 86400 });

    for (const [label, token] of [['ADMIN', admin], ['GASTRO_OWNER', owner]] as const) {
      const rails = await get(railsPath, token);
      const ids = (rails.body.data ?? []).map((e) => e.id);
      check(rails.status === 200, `${label}: /public/events category=gastro → 200`);
      check(
        visibleEvents.every((id) => ids.includes(id)) && ids.length === visibleEvents.length,
        `${label}: the 5 ACTIVE published locals are listed (got ${ids.length})`,
      );
      check(hiddenEvents.every((id) => !ids.includes(id)), `${label}: DRAFT / PENDING / SUSPENDED locals stay hidden`);
    }

    const anon = await get(railsPath);
    const anonIds = (anon.body.data ?? []).map((e) => e.id);
    check(
      anon.status === 200 &&
        visibleEvents.every((id) => anonIds.includes(id)) &&
        anonIds.length === visibleEvents.length &&
        hiddenEvents.every((id) => !anonIds.includes(id)),
      'anonymous: gastro is public → the 5 ACTIVE locals, never DRAFT / PENDING / SUSPENDED',
    );

    // Production symptom: same stale token, two endpoints, two outcomes.
    const staleRails = await get(railsPath, expired);
    const staleDiscounts = await get(discountsPath, expired);
    const staleMap = await get(mapPath, expired);
    console.log(
      `SYMPTOM: expired token → rails ${staleRails.status}, discounts ${staleDiscounts.status} (${(staleDiscounts.body.data ?? []).length}), map ${staleMap.status}`,
    );
    check(staleRails.status === 401, 'expired token: /public/events rejects the stale Bearer (401, never a silent guest downgrade)');
    check(staleDiscounts.status === 200 && (staleDiscounts.body.data ?? []).length === 1, 'expired token: discounts still 200 (no guard) → rail visible');
    check(staleMap.status === 200 && (staleMap.body.data ?? []).length === 3, 'expired token: map still 200 (no guard)');

    // Locals and discounts coexist for the same valid session.
    const [okRails, okDiscounts] = await Promise.all([get(railsPath, owner), get(discountsPath, owner)]);
    check(
      (okRails.body.data ?? []).length === 5 && (okDiscounts.body.data ?? []).length === 1,
      'valid token: 5 locals and 1 discount load together (discounts never hide locals)',
    );
    const railIds = (okRails.body.data ?? []).map((e) => e.id);
    const [visibleEvent, twinEvent] = [await eventIdOf(seed.visible), await eventIdOf(seed.visibleTwin)];
    check(railIds.includes(visibleEvent) && railIds.includes(twinEvent), 'same owner: both locals listed as separate cards');

    // Lifecycle through the real sync service: publish, suspend, edit.
    const sync = new GastroPublicEventSyncService(prisma);
    const pendingEvent = await eventIdOf(seed.pending);
    const published = await prisma.gastroProfile.update({ where: { id: seed.pending }, data: { status: 'ACTIVE' } });
    await sync.syncVisibilityForProfile(published);
    const afterPublish = (await get(railsPath, owner)).body.data?.map((e) => e.id) ?? [];
    check(afterPublish.includes(pendingEvent), 'publish: an approved (ACTIVE) local appears on the next request');

    const suspended = await prisma.gastroProfile.update({ where: { id: seed.visibleTwin }, data: { status: 'SUSPENDED' } });
    await sync.syncVisibilityForProfile(suspended);
    const afterSuspend = (await get(railsPath, owner)).body.data?.map((e) => e.id) ?? [];
    check(!afterSuspend.includes(twinEvent), 'suspend: the suspended local disappears');
    check(afterSuspend.includes(visibleEvent), 'suspend: the other local of the same owner stays visible');

    const edited = await prisma.gastroProfile.update({ where: { id: seed.visible }, data: { displayName: 'E31 Nombre Editado' } });
    await sync.syncPublicEvent(edited, seed.ownerId, undefined);
    const afterEdit = (await get(railsPath, owner)).body.data as Array<{ id: string; title?: string }>;
    check(afterEdit.find((e) => e.id === visibleEvent)?.title === 'E31 Nombre Editado', 'edit: the rail shows the edited name');
    const mapAfter = (await get(mapPath)).body.data as Array<{ id: string; name?: string }>;
    check(
      mapAfter.some((p) => p.id === seed.visible && p.name === 'E31 Nombre Editado') && !mapAfter.some((p) => p.id === seed.visibleTwin),
      'map: follows the same publish / suspend / edit',
    );

    const otherTenant = await get(
      `/public/events?tenantId=${encodeURIComponent(seed.otherTenantId)}&category=gastro&limit=20&page=1`,
      admin,
    );
    const foreignEvent = await eventIdOf(seed.otherTenant);
    const otherIds = (otherTenant.body.data ?? []).map((e) => e.id);
    check(otherIds.length === 1 && otherIds[0] === foreignEvent, 'cross-tenant: other tenant only lists its own local');
  });

  if (result === 'NOT_RUN') return;
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nOK: v3.4 E3.1 gastro public HTTP');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
