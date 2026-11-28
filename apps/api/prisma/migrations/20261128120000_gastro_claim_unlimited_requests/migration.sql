-- V3.4-E1: public gastro claims are no longer capped to one per (discountId, email).
-- Relaxing change, no backfill. Existing rows keep requestKey = NULL (NULLs are distinct in the
-- new unique index, so historical rows and keyless requests never collide).

-- DropIndex
DROP INDEX "GastroDiscountClaim_discountId_email_key";

-- AlterTable
ALTER TABLE "GastroDiscountClaim" ADD COLUMN "requestKey" TEXT;

-- CreateIndex
CREATE INDEX "GastroDiscountClaim_discountId_email_idx" ON "GastroDiscountClaim"("discountId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "GastroDiscountClaim_discountId_email_requestKey_key" ON "GastroDiscountClaim"("discountId", "email", "requestKey");
