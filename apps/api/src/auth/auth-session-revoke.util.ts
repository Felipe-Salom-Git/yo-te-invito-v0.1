import type { Prisma } from '@prisma/client';
import type { AuthSessionRevokeReason } from '@yo-te-invito/shared';

type SessionRevokeDbClient = Pick<Prisma.TransactionClient, 'user' | 'authSession'>;

/**
 * V3.4-E3.2 — Atomically stamps `User.sessionsRevokedAt` and revokes all active `AuthSession`
 * rows for `userId` (works with both `PrismaService`/`PrismaClient` and `Prisma.TransactionClient`).
 * Revoca atómicamente todas las sesiones activas y tokens legacy sin `sid` de un usuario.
 */
export async function revokeAllUserSessionsInDb(
  client: SessionRevokeDbClient,
  userId: string,
  reason: AuthSessionRevokeReason,
  now: Date = new Date(),
): Promise<void> {
  await client.user.updateMany({
    where: { id: userId },
    data: { sessionsRevokedAt: now },
  });
  await client.authSession.updateMany({
    where: { userId, revokedAt: null },
    data: {
      revokedAt: now,
      revokeReason: reason,
    },
  });
}
