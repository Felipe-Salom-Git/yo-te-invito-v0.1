-- M1-S3: MarketingStaffAccount (1:1 with User) + audit actions for password set and deletion.
-- Additive only, no backfill, independent from 20261202120000_marketing_role (not edited).
-- Cuenta de staff MARKETING (1:1 con User) y acciones de auditoría. Solo aditiva, sin backfill.
-- Rollback = forward-fix (enum values are not dropped / los valores de enum no se eliminan).

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_PASSWORD_SET';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_USER_DELETED';

-- CreateTable
CREATE TABLE "MarketingStaffAccount" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "adminEnabledAt" TIMESTAMP(3) NOT NULL,
    "adminEnabledByUserId" TEXT,
    "accessRevokedAt" TIMESTAMP(3),
    "accessRevokedByUserId" TEXT,
    "accessRevokedReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingStaffAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MarketingStaffAccount_userId_key" ON "MarketingStaffAccount"("userId");

-- CreateIndex
CREATE INDEX "MarketingStaffAccount_tenantId_idx" ON "MarketingStaffAccount"("tenantId");

-- AddForeignKey
ALTER TABLE "MarketingStaffAccount" ADD CONSTRAINT "MarketingStaffAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingStaffAccount" ADD CONSTRAINT "MarketingStaffAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingStaffAccount" ADD CONSTRAINT "MarketingStaffAccount_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingStaffAccount" ADD CONSTRAINT "MarketingStaffAccount_adminEnabledByUserId_fkey" FOREIGN KEY ("adminEnabledByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingStaffAccount" ADD CONSTRAINT "MarketingStaffAccount_accessRevokedByUserId_fkey" FOREIGN KEY ("accessRevokedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

