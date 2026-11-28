/**
 * V3.4-E2 — Public gastro map feed against real PostgreSQL.
 *
 * Proves: only published (ACTIVE + public event) locals with valid coordinates, one point per
 * local, two locals of the same owner → two points, missing / (0,0) coordinates never break
 * the feed, cross-tenant isolation, taxonomy + discount summary, no private fields, no `data:`
 * images, and a CONSTANT number of queries (no N+1).
 *
 * Run: pnpm --filter api run test:v34-gastro-map-db
 */
import { publicGastroMapQuerySchema } from '@yo-te-invito/shared';
import { PublicGastroMapService } from '../src/public/public-gastro-map.service';
import { withGastroMapDb } from './lib/gastro-map-db-seed';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', msg);
    return;
  }
  console.log('OK:', msg);
}

const ALLOWED_POINT_KEYS = [
  'address', 'city', 'discounts', 'id', 'imageUrl', 'lat', 'lng', 'name',
  'province', 'ratingAvg', 'ratingCount', 'subcategories', 'tags',
];

async function main() {
  const result = await withGastroMapDb(async (prisma, seed) => {
    const service = new PublicGastroMapService(prisma);
    const res = await service.list({ tenantId: seed.tenantId });
    const ids = res.data.map((p) => p.id);
    const byId = new Map(res.data.map((p) => [p.id, p]));

    // 1. Only published + visible locals with valid coordinates.
    check(
      ids.length === 3 && ids.includes(seed.visible) && ids.includes(seed.visibleTwin) && ids.includes(seed.dataImage),
      '1) only the 3 published locals with valid coordinates are returned',
    );
    for (const [name, id] of [
      ['DRAFT', seed.draft], ['PENDING', seed.pending], ['SUSPENDED', seed.suspended],
      ['no public event', seed.noPublicEvent], ['no coordinates', seed.noCoordinates], ['(0,0)', seed.nullIsland],
    ] as const) {
      check(!ids.includes(id), `1) ${name} local is never exposed`);
    }

    // 2. One point per local (2 subcategories + 1 tag must not duplicate it).
    check(new Set(ids).size === ids.length, '2) one point per local (no duplicates)');
    const visible = byId.get(seed.visible)!;
    check(visible.subcategories.length === 2, '2) the 2 subcategories live INSIDE the single point');

    // 3. Two locals of the same owner → two points.
    check(ids.includes(seed.visible) && ids.includes(seed.visibleTwin), '3) two locals of the same owner → two points');
    check(
      byId.get(seed.visible)!.lat !== byId.get(seed.visibleTwin)!.lat,
      '3) each local keeps its own coordinates (not owner-wide)',
    );

    // 4. Missing / invalid coordinates never break the feed and are reported, never invented.
    check(res.withoutCoordinates === 2, '4) withoutCoordinates counts null and (0,0) locals (2)');
    check(res.data.every((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0)), '4) every returned point has a usable coordinate');

    // 5. Cross-tenant isolation.
    check(!ids.includes(seed.otherTenant), '5) other-tenant local is not exposed to this tenant');
    const other = await service.list({ tenantId: seed.otherTenantId });
    check(other.data.length === 1 && other.data[0]!.id === seed.otherTenant, '5) the other tenant only sees its own local');
    check(other.data[0]!.discounts.activeCount === 1, '5) the other tenant discount stays with the other tenant');
    const ghost = await service.list({ tenantId: 'tenant-that-does-not-exist' });
    check(ghost.data.length === 0 && ghost.withoutCoordinates === 0 && !ghost.truncated, '5) unknown tenant → empty feed');

    // Taxonomy (G2): primary first, inactive hidden; tags active only.
    check(
      visible.subcategories[0]!.isPrimary === true &&
        visible.subcategories.every((s) => s.id !== seed.subInactive),
      'G2) primary subcategory first, inactive subcategory hidden',
    );
    check(
      visible.tags.length === 1 && visible.tags[0]!.id === seed.tagTerraza,
      'G2) only active tags are exposed',
    );

    // Discounts: same visibility rules as the ficha (PUBLIC, active, not archived, same tenant).
    check(visible.discounts.activeCount === 1, 'discounts) courtesy-only / expired / archived are not counted');
    check(
      visible.discounts.highlight?.type === 'PERCENT' && visible.discounts.highlight.value === 15,
      'discounts) highlight carries the real benefit',
    );
    const twin = byId.get(seed.visibleTwin)!;
    check(twin.discounts.activeCount === 0 && twin.discounts.highlight === null, 'discounts) none invented for a local without discounts');

    // Rating: real or null.
    check(visible.ratingAvg === 8.4 && visible.ratingCount === 5, 'rating) existing rating is passed through');
    check(twin.ratingAvg === null, 'rating) no rating invented without votes');

    // Images + privacy.
    check(visible.imageUrl === 'https://cdn.example.test/visible.jpg', 'image) https image is kept');
    check(byId.get(seed.dataImage)!.imageUrl === null, 'image) data: image is never sent in the map payload');
    check(
      res.data.every((p) => Object.keys(p).sort().join(',') === ALLOWED_POINT_KEYS.join(',')),
      'privacy) every point exposes exactly the contract fields',
    );
    const json = JSON.stringify(res);
    check(!json.includes('@gmap.test') && !/qrToken|accessToken|commission|agreement|membership|ownerId|userId/i.test(json), 'privacy) no owner / contact / commercial data in the payload');

    // Limit → truncated.
    const limited = await service.list({ tenantId: seed.tenantId, limit: 1 });
    check(limited.data.length <= 1 && limited.truncated === true, 'limit) cuts the list and flags truncated');

    // Contract validation (Zod) used by the controller.
    check(!publicGastroMapQuerySchema.safeParse({}).success, 'zod) tenantId is required');
    check(!publicGastroMapQuerySchema.safeParse({ tenantId: 't', limit: 5000 }).success, 'zod) limit above the maximum is rejected');
    check(publicGastroMapQuerySchema.safeParse({ tenantId: 't', limit: '50' }).success, 'zod) numeric limit string is coerced');

    // No N+1: query count is constant whatever the number of locals.
    let queries = 0;
    prisma.$use(async (params, next) => {
      queries += 1;
      return next(params);
    });
    await service.list({ tenantId: seed.tenantId });
    const baseline = queries;
    for (let i = 0; i < 25; i++) {
      const ev = await prisma.event.create({
        data: { tenantId: seed.tenantId, producerId: seed.ownerId, category: 'gastro', title: `bulk ${i}`, startAt: new Date('2026-01-01T03:00:00.000Z'), status: 'APPROVED' },
      });
      await prisma.gastroProfile.create({
        data: { tenantId: seed.tenantId, displayName: `bulk ${i}`, status: 'ACTIVE', city: 'Bariloche', geoLat: -41 - i / 1000, geoLng: -71 - i / 1000, publicEventId: ev.id },
      });
    }
    queries = 0;
    const big = await service.list({ tenantId: seed.tenantId });
    check(big.data.length === 28, 'perf) 25 more locals → 28 points');
    check(queries === baseline && queries <= 4, `perf) constant queries regardless of locals (${baseline} → ${queries})`);
  });

  if (result === 'NOT_RUN') {
    console.log('DB integration: NOT RUN');
    process.exitCode = 0;
    return;
  }
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nOK: v3.4 gastro map DB feed');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
