import type { Prisma } from '@prisma/client';
import { COMMERCIAL_PROMOTIONS_PURPOSE, CONSENT_INTENT_TTL_DAYS } from '@yo-te-invito/shared';

/**
 * M3-S2 — Commercial consent INTENTS (D-MKT-26). Plain helpers over a transaction client so that the registration and the
 * unsubscribe/revoke paths can run them INSIDE their own transaction. An intent is never a consent.
 * Una intención nunca es un consentimiento: solo se confirma desde una sesión autenticada con email verificado.
 */
type Tx = Prisma.TransactionClient;

export const INTENT_CHANNEL = 'EMAIL' as const;
export const INTENT_RESOLUTION = {
  CONFIRMED: 'CONFIRMED',
  EXPIRED: 'EXPIRED',
  SUPERSEDED: 'SUPERSEDED',
  OPT_OUT: 'OPT_OUT',
  REVOKED: 'REVOKED',
  SUPPRESSED: 'SUPPRESSED',
  TEXT_SUPERSEDED: 'TEXT_SUPERSEDED',
  BAJA_AFTER_INTENT: 'BAJA_AFTER_INTENT',
} as const;
export type IntentResolution = (typeof INTENT_RESOLUTION)[keyof typeof INTENT_RESOLUTION];

export const intentActiveKey = (userId: string) => `${userId}:${INTENT_CHANNEL}:${COMMERCIAL_PROMOTIONS_PURPOSE}`;

/** Latest published text of the tenant for the commercial e-mail consent (the only one that can be accepted). */
export async function findCurrentEmailText(tx: Pick<Tx, 'consentTextVersion'>, tenantId: string) {
  const rows = await tx.consentTextVersion.findMany({
    where: { tenantId, channel: INTENT_CHANNEL, purpose: COMMERCIAL_PROMOTIONS_PURPOSE },
    select: { id: true, version: true, text: true, contentHash: true, createdAt: true, activeFrom: true },
  });
  return rows.reduce<(typeof rows)[number] | null>((best, r) => (!best || r.version > best.version ? r : best), null);
}

/** Resolves (PENDING → terminal) every open intent of the user. Returns how many were resolved. */
export async function resolveOpenIntents(
  tx: Pick<Tx, 'pendingConsentIntent'>,
  where: { tenantId: string; userId: string },
  resolutionCode: IntentResolution,
  now: Date,
  status: 'INVALIDATED' | 'EXPIRED' = 'INVALIDATED',
): Promise<number> {
  const open = await tx.pendingConsentIntent.findMany({ where: { ...where, status: 'PENDING' } });
  let resolved = 0;
  for (const intent of open) {
    const result = await tx.pendingConsentIntent.updateMany({
      where: { id: intent.id, status: 'PENDING' },
      data: { status, resolutionCode, resolvedAt: now, activeKey: null },
    });
    resolved += result.count;
  }
  return resolved;
}

/**
 * Records the intent expressed at sign-up. NOT_RECORDED (never an error: the consent is optional and must not condition the
 * account) when the text shown is not the current one or no text is published.
 */
export async function recordRegistrationIntent(
  tx: Pick<Tx, 'consentTextVersion' | 'pendingConsentIntent'>,
  input: { tenantId: string; userId: string; textVersionId: string; sourceChannel: 'REGISTER_PASSWORD' | 'REGISTER_GOOGLE'; now: Date },
): Promise<'RECORDED' | 'NOT_RECORDED'> {
  const current = await findCurrentEmailText(tx, input.tenantId);
  if (!current || current.id !== input.textVersionId) return 'NOT_RECORDED';
  await resolveOpenIntents(tx, { tenantId: input.tenantId, userId: input.userId }, INTENT_RESOLUTION.SUPERSEDED, input.now);
  await tx.pendingConsentIntent.create({
    data: {
      tenantId: input.tenantId,
      userId: input.userId,
      channel: INTENT_CHANNEL,
      purpose: COMMERCIAL_PROMOTIONS_PURPOSE,
      textVersionId: current.id,
      sourceChannel: input.sourceChannel,
      status: 'PENDING',
      activeKey: intentActiveKey(input.userId),
      createdAt: input.now,
      expiresAt: new Date(input.now.getTime() + CONSENT_INTENT_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return 'RECORDED';
}
