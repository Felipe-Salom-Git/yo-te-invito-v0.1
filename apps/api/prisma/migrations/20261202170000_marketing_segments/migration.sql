-- M4-S2 (D-MKT-33, D-MKT-35, D-MKT-38): segmentos guardados compartidos y dinámicos de Marketing + acciones de auditoría.
-- Aditiva: 1 enum, 1 tabla, 6 valores de AuditAction, índices, FK, CHECK y 1 trigger. No toca tablas ni datos existentes; sin backfill.
-- Additive only: 1 enum, 1 table, 6 AuditAction values, indexes, FKs, CHECKs and 1 trigger. No existing table or row is modified.
-- Reversión = forward-fix: DROP TRIGGER/FUNCTION, DROP TABLE "MarketingSegment", DROP TYPE "MarketingSegmentVisibility".
-- Los valores añadidos a "AuditAction" no se pueden quitar de un enum de PostgreSQL (los usa el código; no se revierten).
-- Generada con `prisma migrate diff` (datamodel -> datamodel, sin base de datos); la sección CHECK/TRIGGER se añadió a mano.
-- NO ejecutada contra ninguna base de datos: verificar con docs/audits/M4_QA_STAGING_CHECKLIST.md.

-- CreateEnum
CREATE TYPE "MarketingSegmentVisibility" AS ENUM ('TENANT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CONTACT_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CONTACT_HISTORY_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_RECIPIENTS_VIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_SEGMENT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_SEGMENT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_SEGMENT_DELETED';

-- CreateTable
CREATE TABLE "MarketingSegment" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "activeNameKey" VARCHAR(120),
    "description" VARCHAR(500),
    "filtersVersion" INTEGER NOT NULL DEFAULT 1,
    "filters" JSONB NOT NULL,
    "visibility" "MarketingSegmentVisibility" NOT NULL DEFAULT 'TENANT',
    "createdByUserId" TEXT,
    "createdByRole" VARCHAR(20) NOT NULL,
    "createdByName" VARCHAR(120),
    "updatedByUserId" TEXT,
    "deletedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MarketingSegment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketingSegment_tenantId_deletedAt_updatedAt_idx" ON "MarketingSegment"("tenantId", "deletedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "MarketingSegment_createdByUserId_idx" ON "MarketingSegment"("createdByUserId");

-- CreateIndex
CREATE INDEX "MarketingSegment_updatedByUserId_idx" ON "MarketingSegment"("updatedByUserId");

-- CreateIndex
CREATE INDEX "MarketingSegment_deletedByUserId_idx" ON "MarketingSegment"("deletedByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingSegment_tenantId_activeNameKey_key" ON "MarketingSegment"("tenantId", "activeNameKey");

-- AddForeignKey
ALTER TABLE "MarketingSegment" ADD CONSTRAINT "MarketingSegment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingSegment" ADD CONSTRAINT "MarketingSegment_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingSegment" ADD CONSTRAINT "MarketingSegment_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingSegment" ADD CONSTRAINT "MarketingSegment_deletedByUserId_fkey" FOREIGN KEY ("deletedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Reglas que Prisma no expresa. El nombre activo se guarda normalizado y se libera (NULL) al eliminar el segmento; los valores
-- NULL no colisionan en el índice único (tenantId, activeNameKey).
ALTER TABLE "MarketingSegment" ADD CONSTRAINT "MarketingSegment_rules_check" CHECK (
  char_length(btrim("name")) BETWEEN 1 AND 120
  AND "filtersVersion" >= 1
  AND jsonb_typeof("filters") = 'object'
  AND "createdByRole" IN ('ADMIN', 'MARKETING')
  AND ("description" IS NULL OR char_length("description") <= 500)
  AND (
    ("deletedAt" IS NULL AND "activeNameKey" IS NOT NULL AND char_length("activeNameKey") >= 1)
    OR ("deletedAt" IS NOT NULL AND "activeNameKey" IS NULL)
  )
  AND ("deletedByUserId" IS NULL OR "deletedAt" IS NOT NULL)
);

-- El tenant de los usuarios referenciados debe coincidir con el del segmento (sin FK compuesta hacia User para no bloquear su
-- borrado físico: ON DELETE SET NULL, como en M2/M2.1). El tenant del segmento no puede cambiar.
CREATE FUNCTION "marketing_segment_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."tenantId" <> OLD."tenantId" THEN
    RAISE EXCEPTION 'MarketingSegment.tenantId is immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."createdByUserId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."createdByUserId" AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'MarketingSegment.createdByUserId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."updatedByUserId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."updatedByUserId" AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'MarketingSegment.updatedByUserId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."deletedByUserId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."deletedByUserId" AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'MarketingSegment.deletedByUserId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "MarketingSegment_guard_trg"
  BEFORE INSERT OR UPDATE ON "MarketingSegment"
  FOR EACH ROW EXECUTE FUNCTION "marketing_segment_guard"();
