-- M3-S2 (D-MKT-26/27): intenciones de consentimiento del registro y tickets de onboarding Google. ADITIVA: solo CREATE,
-- ADD VALUE y ADD CONSTRAINT/TRIGGER; sin DML ni cambios de tablas existentes. SIN APLICAR (solo `migrate deploy`, por el operador).
-- Las sentencias CREATE/ALTER salen de `prisma migrate diff` (sin base de datos); los CHECK y los triggers están escritos a mano
-- (Prisma no los representa), como en `20261202150000_commercial_consent_ledger`.
-- Reversión: DROP TRIGGER/FUNCTION, DROP TABLE "PendingConsentIntent", "GoogleOnboardingTicket", DROP TYPE "ConsentIntentStatus".
-- Los valores nuevos de "AuditAction" no se eliminan (corrección hacia adelante, como en M1).

-- CreateEnum
CREATE TYPE "ConsentIntentStatus" AS ENUM ('PENDING', 'CONFIRMED', 'EXPIRED', 'INVALIDATED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'CONSENT_TEXT_PUBLISHED';
ALTER TYPE "AuditAction" ADD VALUE 'CONSENT_SUPPRESSED';
ALTER TYPE "AuditAction" ADD VALUE 'CONSENT_SUPPRESSION_LIFTED';
ALTER TYPE "AuditAction" ADD VALUE 'CONSENT_REVOCATION_RECORDED';

-- CreateTable
CREATE TABLE "PendingConsentIntent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" "ConsentChannel" NOT NULL,
    "purpose" TEXT NOT NULL,
    "textVersionId" TEXT NOT NULL,
    "sourceChannel" TEXT NOT NULL,
    "status" "ConsentIntentStatus" NOT NULL DEFAULT 'PENDING',
    "resolutionCode" TEXT,
    "activeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "PendingConsentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GoogleOnboardingTicket" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "activeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),

    CONSTRAINT "GoogleOnboardingTicket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PendingConsentIntent_activeKey_key" ON "PendingConsentIntent"("activeKey");

-- CreateIndex
CREATE INDEX "PendingConsentIntent_tenantId_userId_idx" ON "PendingConsentIntent"("tenantId", "userId");

-- CreateIndex
CREATE INDEX "PendingConsentIntent_status_expiresAt_idx" ON "PendingConsentIntent"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "GoogleOnboardingTicket_tokenHash_key" ON "GoogleOnboardingTicket"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "GoogleOnboardingTicket_activeKey_key" ON "GoogleOnboardingTicket"("activeKey");

-- CreateIndex
CREATE INDEX "GoogleOnboardingTicket_expiresAt_idx" ON "GoogleOnboardingTicket"("expiresAt");

-- AddForeignKey
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_textVersionId_tenantId_channel_purpos_fkey" FOREIGN KEY ("textVersionId", "tenantId", "channel", "purpose") REFERENCES "ConsentTextVersion"("id", "tenantId", "channel", "purpose") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GoogleOnboardingTicket" ADD CONSTRAINT "GoogleOnboardingTicket_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------------
-- PendingConsentIntent: ventana, canal, coherencia estado/resolución y clave activa.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_channel_check" CHECK ("channel" = 'EMAIL');
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_source_check" CHECK ("sourceChannel" IN ('REGISTER_PASSWORD', 'REGISTER_GOOGLE'));
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_window_check" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '30 days');
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_state_check" CHECK (
  ("status" = 'PENDING' AND "resolvedAt" IS NULL AND "resolutionCode" IS NULL AND "activeKey" IS NOT NULL)
  OR ("status" <> 'PENDING' AND "resolvedAt" IS NOT NULL AND "resolutionCode" IS NOT NULL AND "activeKey" IS NULL)
);
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_resolution_check" CHECK ("resolutionCode" IS NULL OR "resolutionCode" ~ '^[A-Z][A-Z0-9_]{1,63}$');
ALTER TABLE "PendingConsentIntent" ADD CONSTRAINT "PendingConsentIntent_activeKey_check" CHECK ("activeKey" IS NULL OR "activeKey" = "userId" || ':' || "channel"::text || ':' || "purpose");

-- Inserción: nace PENDING y el usuario pertenece al mismo tenant. Actualización: solo PENDING → estado terminal y solo esas columnas.
CREATE FUNCTION "pending_consent_intent_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  user_tenant TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'PendingConsentIntent must be created PENDING' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    SELECT "tenantId" INTO user_tenant FROM "User" WHERE "id" = NEW."userId";
    IF user_tenant IS NULL OR user_tenant <> NEW."tenantId" THEN
      RAISE EXCEPTION 'PendingConsentIntent user does not belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'PendingConsentIntent is already resolved (immutable)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."tenantId" <> OLD."tenantId" OR NEW."userId" <> OLD."userId" OR NEW."channel" <> OLD."channel"
     OR NEW."purpose" <> OLD."purpose" OR NEW."textVersionId" <> OLD."textVersionId" OR NEW."sourceChannel" <> OLD."sourceChannel"
     OR NEW."createdAt" <> OLD."createdAt" OR NEW."expiresAt" <> OLD."expiresAt" THEN
    RAISE EXCEPTION 'PendingConsentIntent: only the resolution may change' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "PendingConsentIntent_guard_trg"
  BEFORE INSERT OR UPDATE ON "PendingConsentIntent"
  FOR EACH ROW EXECUTE FUNCTION "pending_consent_intent_guard"();

-- ---------------------------------------------------------------------------------------------------------------
-- GoogleOnboardingTicket: hash, email normalizado, vigencia máxima de 15 minutos y clave abierta.
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "GoogleOnboardingTicket" ADD CONSTRAINT "GoogleOnboardingTicket_hash_check" CHECK ("tokenHash" ~ '^[0-9a-f]{64}$');
ALTER TABLE "GoogleOnboardingTicket" ADD CONSTRAINT "GoogleOnboardingTicket_email_check" CHECK ("email" = lower(btrim("email")) AND position('@' IN "email") > 1);
ALTER TABLE "GoogleOnboardingTicket" ADD CONSTRAINT "GoogleOnboardingTicket_window_check" CHECK ("expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + INTERVAL '15 minutes');
ALTER TABLE "GoogleOnboardingTicket" ADD CONSTRAINT "GoogleOnboardingTicket_open_check" CHECK (("consumedAt" IS NULL) = ("activeKey" IS NOT NULL));
ALTER TABLE "GoogleOnboardingTicket" ADD CONSTRAINT "GoogleOnboardingTicket_activeKey_check" CHECK ("activeKey" IS NULL OR "activeKey" = "tenantId" || ':' || "email");

-- Un ticket solo se consume (consumedAt y activeKey a NULL); uno ya consumido no cambia.
CREATE FUNCTION "google_onboarding_ticket_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."consumedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'GoogleOnboardingTicket is already consumed (immutable)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."id" <> OLD."id" OR NEW."tenantId" <> OLD."tenantId" OR NEW."email" <> OLD."email" OR NEW."tokenHash" <> OLD."tokenHash"
     OR NEW."createdAt" <> OLD."createdAt" OR NEW."expiresAt" <> OLD."expiresAt" THEN
    RAISE EXCEPTION 'GoogleOnboardingTicket: only consumption may change' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "GoogleOnboardingTicket_guard_trg"
  BEFORE UPDATE ON "GoogleOnboardingTicket"
  FOR EACH ROW EXECUTE FUNCTION "google_onboarding_ticket_guard"();
