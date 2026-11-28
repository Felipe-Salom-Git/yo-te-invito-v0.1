import { Role } from '@yo-te-invito/shared';
import type { PrismaService } from '../prisma/prisma.service';

type RoleLookupClient = Pick<
  PrismaService,
  | 'userProducerMembership'
  | 'userGastroMembership'
  | 'userHotelMembership'
  | 'userReferrerMembership'
>;

/**
 * V3.4-E3.2 — Resolves the user's effective portal/API role from live PostgreSQL state.
 * Resuelve el rol efectivo del usuario contra el estado actual en PostgreSQL (nunca solo del JWT).
 *
 * Legacy accounts created with `User.role = USER` plus an active commercial membership
 * upgrade to their active owner/referrer role; suspended/removed memberships drop back to `USER`.
 */
export async function resolveEffectiveUserRole(
  prisma: RoleLookupClient,
  tenantId: string,
  userId: string,
  storedRole: string,
): Promise<string> {
  if (storedRole !== Role.USER) {
    return storedRole;
  }

  const [producer, gastro, hotel, referrer] = await Promise.all([
    prisma.userProducerMembership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { id: true },
    }),
    prisma.userGastroMembership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { id: true },
    }),
    prisma.userHotelMembership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { id: true },
    }),
    prisma.userReferrerMembership.findFirst({
      where: {
        tenantId,
        userId,
        status: 'ACTIVE',
        profile: { status: 'ACTIVE' },
      },
      select: { id: true },
    }),
  ]);

  if (producer) return Role.PRODUCER_OWNER;
  if (gastro) return Role.GASTRO_OWNER;
  if (hotel) return Role.HOTEL_OWNER;
  if (referrer) return Role.REFERRER;
  return storedRole;
}
