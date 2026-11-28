/**
 * V3.4-E2 — PostgreSQL fixtures for the public gastro map.
 * Everything lives in two throwaway tenants removed by `cleanupGastroMapSeed` (even on failure).
 * Fixtures de PostgreSQL del mapa gastronómico en dos tenants descartables.
 */
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../src/prisma/prisma.service';

const hex = (n: number) => randomBytes(n).toString('hex');

export type GastroMapSeed = {
  tenantId: string;
  otherTenantId: string;
  ownerId: string;
  subParrilla: string;
  subCafe: string;
  subInactive: string;
  tagTerraza: string;
  tagInactive: string;
  /** Visible, 2 subcategories + tag + rating + public discount. Same owner as `visibleTwin`. */
  visible: string;
  /** Visible, same owner as `visible` (multi-local: owner has 2 locals → 2 pins). */
  visibleTwin: string;
  noCoordinates: string;
  nullIsland: string;
  draft: string;
  pending: string;
  suspended: string;
  noPublicEvent: string;
  dataImage: string;
  otherTenant: string;
};

type ProfileOpts = {
  tenantId: string;
  ownerId: string;
  name: string;
  status?: 'ACTIVE' | 'DRAFT' | 'PENDING' | 'SUSPENDED';
  lat?: number | null;
  lng?: number | null;
  city?: string;
  withPublicEvent?: boolean;
  bannerUrl?: string | null;
  rating?: { avg: number; count: number };
};

export async function seedGastroMapTenant(prisma: PrismaService): Promise<GastroMapSeed> {
  const tag = `gmap-${hex(4)}`;
  const tenant = await prisma.tenant.create({ data: { name: `Gastro map ${tag}` } });
  const other = await prisma.tenant.create({ data: { name: `Gastro map other ${tag}` } });
  try {
    return await seedInto(prisma, tag, tenant.id, other.id);
  } catch (error) {
    // Never leave half-seeded throwaway tenants behind.
    await cleanupGastroMapSeed(prisma, { tenantId: tenant.id, otherTenantId: other.id } as GastroMapSeed);
    throw error;
  }
}

async function seedInto(
  prisma: PrismaService,
  tag: string,
  tenantId: string,
  otherTenantId: string,
): Promise<GastroMapSeed> {
  const tenant = { id: tenantId };
  const other = { id: otherTenantId };
  const owner = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      email: `${tag}@gmap.test`,
      firstName: 'Map',
      lastName: 'Owner',
      role: 'GASTRO_OWNER',
      status: 'ACTIVE',
    },
  });
  const otherOwner = await prisma.user.create({
    data: {
      tenantId: other.id,
      email: `${tag}-other@gmap.test`,
      firstName: 'Other',
      lastName: 'Owner',
      role: 'GASTRO_OWNER',
      status: 'ACTIVE',
    },
  });

  const sub = (name: string, isActive = true) =>
    prisma.contentSubcategory.create({
      data: { tenantId: tenant.id, category: 'gastro', name: `${tag} ${name}`, slug: `${tag}-${name}`.toLowerCase(), isActive },
    });
  const [parrilla, cafe, inactive] = [await sub('Parrilla'), await sub('Cafe'), await sub('Vieja', false)];
  const tagRow = (name: string, isActive = true) =>
    prisma.contentTag.create({
      data: { tenantId: tenant.id, name: `${tag} ${name}`, slug: `${tag}-${name}`.toLowerCase(), categoryScope: 'gastro', isActive },
    });
  const [terraza, oculta] = [await tagRow('Terraza'), await tagRow('Oculta', false)];

  const profile = async (o: ProfileOpts) => {
    const event = o.withPublicEvent === false
      ? null
      : await prisma.event.create({
          data: {
            tenantId: o.tenantId,
            producerId: o.ownerId,
            category: 'gastro',
            title: `${tag} ${o.name}`,
            startAt: new Date('2026-01-01T03:00:00.000Z'),
            status: 'APPROVED',
          },
        });
    const row = await prisma.gastroProfile.create({
      data: {
        tenantId: o.tenantId,
        displayName: `${tag} ${o.name}`,
        status: o.status ?? 'ACTIVE',
        address: `Calle ${o.name} 123`,
        city: o.city ?? 'Bariloche',
        province: 'Río Negro',
        geoLat: o.lat === undefined ? -41.1335 : o.lat,
        geoLng: o.lng === undefined ? -71.3103 : o.lng,
        publicEventId: event?.id ?? null,
        bannerUrl: o.bannerUrl ?? null,
        ratingAvg: o.rating?.avg ?? null,
        ratingCount: o.rating?.count ?? 0,
        createdByUserId: o.ownerId,
      },
    });
    await prisma.userGastroMembership.create({
      data: { tenantId: o.tenantId, userId: o.ownerId, profileId: row.id },
    });
    return { id: row.id, eventId: event?.id ?? null };
  };

  const visible = await profile({
    tenantId: tenant.id, ownerId: owner.id, name: 'Visible', lat: -41.1335, lng: -71.3103,
    bannerUrl: 'https://cdn.example.test/visible.jpg', rating: { avg: 8.4, count: 5 },
  });
  const twin = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'Gemelo', lat: -41.14, lng: -71.32, city: 'San Martín' });
  const noCoords = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'SinCoord', lat: null, lng: null });
  const nullIsland = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'Cero', lat: 0, lng: 0 });
  const draft = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'Borrador', status: 'DRAFT' });
  const pending = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'Pendiente', status: 'PENDING' });
  const suspended = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'Suspendido', status: 'SUSPENDED' });
  const noEvent = await profile({ tenantId: tenant.id, ownerId: owner.id, name: 'SinEvento', withPublicEvent: false });
  const dataImg = await profile({
    tenantId: tenant.id, ownerId: owner.id, name: 'ImagenData', lat: -41.15, lng: -71.33,
    bannerUrl: `data:image/png;base64,${'A'.repeat(64)}`,
  });
  const foreign = await profile({ tenantId: other.id, ownerId: otherOwner.id, name: 'Ajeno', lat: -34.6, lng: -58.4, city: 'Buenos Aires' });

  // Taxonomy lives on the public event (G2): `visible` has 2 subcategories + 1 active tag + 1 inactive tag.
  await prisma.eventSubcategory.createMany({
    data: [
      { eventId: visible.eventId!, subcategoryId: parrilla.id, isPrimary: true },
      { eventId: visible.eventId!, subcategoryId: cafe.id, isPrimary: false },
      { eventId: visible.eventId!, subcategoryId: inactive.id, isPrimary: false },
      { eventId: twin.eventId!, subcategoryId: cafe.id, isPrimary: true },
    ],
  });
  await prisma.eventTag.createMany({
    data: [
      { eventId: visible.eventId!, tagId: terraza.id },
      { eventId: visible.eventId!, tagId: oculta.id },
    ],
  });

  const discount = (profileId: string, eventId: string, tenantId: string, over: Record<string, unknown> = {}) =>
    prisma.gastroDiscount.create({
      data: {
        tenantId,
        eventId,
        gastroProfileId: profileId,
        code: `GM-${hex(4)}`,
        type: 'PERCENT',
        value: 15,
        displayTitle: 'Promo mapa',
        status: 'ACTIVE',
        visibility: 'PUBLIC',
        validFrom: new Date('2026-01-01T03:00:00.000Z'),
        validTo: new Date('2099-12-31T23:59:59.000Z'),
        createdByOrigin: 'ADMIN',
        createdByUserId: owner.id,
        ...over,
      } as never,
    });
  await discount(visible.id, visible.eventId!, tenant.id);
  // Never counted: courtesy-only, expired status, archived, wrong tenant for the same profile id.
  await discount(visible.id, visible.eventId!, tenant.id, { visibility: 'COURTESY_ONLY', value: 0 });
  await discount(visible.id, visible.eventId!, tenant.id, { status: 'EXPIRED' });
  await discount(visible.id, visible.eventId!, tenant.id, { archivedAt: new Date('2026-02-01T00:00:00.000Z') });
  await discount(foreign.id, foreign.eventId!, other.id);

  return {
    tenantId: tenant.id,
    otherTenantId: other.id,
    ownerId: owner.id,
    subParrilla: parrilla.id,
    subCafe: cafe.id,
    subInactive: inactive.id,
    tagTerraza: terraza.id,
    tagInactive: oculta.id,
    visible: visible.id,
    visibleTwin: twin.id,
    noCoordinates: noCoords.id,
    nullIsland: nullIsland.id,
    draft: draft.id,
    pending: pending.id,
    suspended: suspended.id,
    noPublicEvent: noEvent.id,
    dataImage: dataImg.id,
    otherTenant: foreign.id,
  };
}

export async function cleanupGastroMapSeed(prisma: PrismaService, seed: GastroMapSeed | null) {
  if (!seed) return;
  for (const tenantId of [seed.tenantId, seed.otherTenantId]) {
    await prisma.gastroDiscount.deleteMany({ where: { tenantId } });
    await prisma.userGastroMembership.deleteMany({ where: { tenantId } });
    await prisma.gastroProfile.deleteMany({ where: { tenantId } });
    await prisma.event.deleteMany({ where: { tenantId } });
    await prisma.contentTag.deleteMany({ where: { tenantId } });
    await prisma.contentSubcategory.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { tenantId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  }
}

export async function withGastroMapDb(
  run: (prisma: PrismaService, seed: GastroMapSeed) => Promise<void>,
): Promise<'PASS' | 'NOT_RUN'> {
  const prisma = new PrismaService();
  try {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    console.log('\nDB integration: NOT RUN — PostgreSQL no disponible');
    return 'NOT_RUN';
  }
  let seed: GastroMapSeed | null = null;
  try {
    seed = await seedGastroMapTenant(prisma);
    await run(prisma, seed);
    return 'PASS';
  } finally {
    await cleanupGastroMapSeed(prisma, seed).catch((e) => console.error('cleanup failed', e));
    await prisma.$disconnect();
  }
}