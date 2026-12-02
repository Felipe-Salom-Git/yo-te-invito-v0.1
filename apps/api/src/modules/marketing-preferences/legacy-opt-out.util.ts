import type { Prisma } from '@prisma/client';

/**
 * M3 (D-MKT-28) — Legacy side of an e-mail opt-out: `UserMarketingPreference.emailOptIn = false`. It runs inside the transaction
 * of the opt-out. It is the ONLY thing the new consent code writes into the legacy table, and only in the opt-out direction:
 * nothing in M3 ever sets `emailOptIn = true` as a consequence of the ledger.
 */
export async function applyLegacyEmailOptOut(
  tx: Pick<Prisma.TransactionClient, 'userMarketingPreference'>,
  input: { tenantId: string; userId: string; now: Date; source: 'ACCOUNT' | 'UNSUBSCRIBE' },
): Promise<boolean> {
  const row = await tx.userMarketingPreference.findFirst({ where: { tenantId: input.tenantId, userId: input.userId } });
  if (!row || !row.emailOptIn) return false;
  await tx.userMarketingPreference.update({
    where: { id: row.id },
    data: { emailOptIn: false, emailOptOutAt: input.now, source: input.source },
  });
  return true;
}
