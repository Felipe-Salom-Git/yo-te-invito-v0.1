-- CreateEnum
CREATE TYPE "MarketingCampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PREPARING', 'SENDING', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED', 'SCHEDULE_MISSED');

-- CreateEnum
CREATE TYPE "MarketingRecipientStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'SKIPPED', 'FAILED', 'UNCERTAIN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MarketingTemplateStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MarketingSenderStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_DUPLICATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_CONFIRMATION_INVALIDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_CANCELLED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_STOPPED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_STARTED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CAMPAIGN_RESEND_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_TEMPLATE_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_TEMPLATE_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_TEMPLATE_ARCHIVED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_SENDER_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_SENDER_UPDATED';

-- CreateTable
CREATE TABLE "MarketingEmailTemplate" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "activeNameKey" VARCHAR(120),
    "status" "MarketingTemplateStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdByName" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),

    CONSTRAINT "MarketingEmailTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingEmailTemplateVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "defaultSubject" VARCHAR(200) NOT NULL,
    "blocks" JSONB NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "contentHash" VARCHAR(64) NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketingEmailTemplateVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingSender" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "fromName" VARCHAR(120) NOT NULL,
    "fromAddress" VARCHAR(254) NOT NULL,
    "replyTo" VARCHAR(254),
    "status" "MarketingSenderStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingSender_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingCampaign" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "status" "MarketingCampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "createdByUserId" TEXT,
    "createdByName" VARCHAR(120),
    "senderId" TEXT,
    "subject" VARCHAR(200) NOT NULL DEFAULT '',
    "preheader" VARCHAR(200),
    "blocks" JSONB NOT NULL,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "templateId" TEXT,
    "templateVersion" INTEGER,
    "segmentId" TEXT,
    "filters" JSONB NOT NULL,
    "filtersVersion" INTEGER NOT NULL DEFAULT 1,
    "timezone" VARCHAR(64) NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
    "scheduledAt" TIMESTAMP(3),
    "confirmedAt" TIMESTAMP(3),
    "confirmedByUserId" TEXT,
    "confirmedByName" VARCHAR(120),
    "frozenContent" JSONB,
    "contentHash" VARCHAR(64),
    "frozenFilters" JSONB,
    "filtersHash" VARCHAR(64),
    "segmentRef" JSONB,
    "senderSnapshot" JSONB,
    "confirmationSummary" JSONB,
    "startedAt" TIMESTAMP(3),
    "preparedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "cancelRequestedAt" TIMESTAMP(3),
    "cancelRequestedByUserId" TEXT,
    "cancelRequestedByRole" VARCHAR(20),
    "blockedReason" VARCHAR(60),
    "leaseOwner" VARCHAR(80),
    "leaseUntil" TIMESTAMP(3),
    "matchingCount" INTEGER,
    "eligibleCount" INTEGER,
    "excludedCount" INTEGER,
    "excludedReasons" JSONB,
    "duplicatedFromId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketingCampaignRecipient" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "identityId" TEXT NOT NULL,
    "identityType" "ContactIdentityType" NOT NULL DEFAULT 'EMAIL',
    "identityFingerprint" VARCHAR(64) NOT NULL,
    "targetHint" VARCHAR(120) NOT NULL,
    "status" "MarketingRecipientStatus" NOT NULL DEFAULT 'PENDING',
    "skipReason" VARCHAR(60),
    "failureCode" VARCHAR(60),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3),
    "lastResult" VARCHAR(40),
    "providerMessageId" VARCHAR(255),
    "messageKey" VARCHAR(64) NOT NULL,
    "claimedUntil" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "unsubscribeTokenHash" VARCHAR(64) NOT NULL,
    "unsubscribedAt" TIMESTAMP(3),
    "resendCount" INTEGER NOT NULL DEFAULT 0,
    "lastResendRequestKey" VARCHAR(64),
    "lastResendAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketingCampaignRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketingEmailTemplate_tenantId_status_idx" ON "MarketingEmailTemplate"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingEmailTemplate_id_tenantId_key" ON "MarketingEmailTemplate"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingEmailTemplate_tenantId_activeNameKey_key" ON "MarketingEmailTemplate"("tenantId", "activeNameKey");

-- CreateIndex
CREATE INDEX "MarketingEmailTemplateVersion_tenantId_templateId_idx" ON "MarketingEmailTemplateVersion"("tenantId", "templateId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingEmailTemplateVersion_templateId_version_key" ON "MarketingEmailTemplateVersion"("templateId", "version");

-- CreateIndex
CREATE INDEX "MarketingSender_tenantId_status_idx" ON "MarketingSender"("tenantId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingSender_id_tenantId_key" ON "MarketingSender"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingSender_tenantId_fromAddress_key" ON "MarketingSender"("tenantId", "fromAddress");

-- CreateIndex
CREATE INDEX "MarketingCampaign_tenantId_status_idx" ON "MarketingCampaign"("tenantId", "status");

-- CreateIndex
CREATE INDEX "MarketingCampaign_tenantId_createdAt_idx" ON "MarketingCampaign"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "MarketingCampaign_status_scheduledAt_idx" ON "MarketingCampaign"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "MarketingCampaign_tenantId_scheduledAt_idx" ON "MarketingCampaign"("tenantId", "scheduledAt");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCampaign_id_tenantId_key" ON "MarketingCampaign"("id", "tenantId");

-- CreateIndex
CREATE INDEX "MarketingCampaignRecipient_tenantId_campaignId_status_idx" ON "MarketingCampaignRecipient"("tenantId", "campaignId", "status");

-- CreateIndex
CREATE INDEX "MarketingCampaignRecipient_status_nextAttemptAt_idx" ON "MarketingCampaignRecipient"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "MarketingCampaignRecipient_contactId_idx" ON "MarketingCampaignRecipient"("contactId");

-- CreateIndex
CREATE INDEX "MarketingCampaignRecipient_identityId_idx" ON "MarketingCampaignRecipient"("identityId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCampaignRecipient_campaignId_contactId_key" ON "MarketingCampaignRecipient"("campaignId", "contactId");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCampaignRecipient_messageKey_key" ON "MarketingCampaignRecipient"("messageKey");

-- CreateIndex
CREATE UNIQUE INDEX "MarketingCampaignRecipient_unsubscribeTokenHash_key" ON "MarketingCampaignRecipient"("unsubscribeTokenHash");

-- AddForeignKey
ALTER TABLE "MarketingEmailTemplate" ADD CONSTRAINT "MarketingEmailTemplate_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingEmailTemplateVersion" ADD CONSTRAINT "MarketingEmailTemplateVersion_templateId_tenantId_fkey" FOREIGN KEY ("templateId", "tenantId") REFERENCES "MarketingEmailTemplate"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingSender" ADD CONSTRAINT "MarketingSender_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_senderId_tenantId_fkey" FOREIGN KEY ("senderId", "tenantId") REFERENCES "MarketingSender"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_templateId_tenantId_fkey" FOREIGN KEY ("templateId", "tenantId") REFERENCES "MarketingEmailTemplate"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaignRecipient" ADD CONSTRAINT "MarketingCampaignRecipient_campaignId_tenantId_fkey" FOREIGN KEY ("campaignId", "tenantId") REFERENCES "MarketingCampaign"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaignRecipient" ADD CONSTRAINT "MarketingCampaignRecipient_contactId_tenantId_fkey" FOREIGN KEY ("contactId", "tenantId") REFERENCES "Contact"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketingCampaignRecipient" ADD CONSTRAINT "MarketingCampaignRecipient_identityId_contactId_tenantId_i_fkey" FOREIGN KEY ("identityId", "contactId", "tenantId", "identityType") REFERENCES "ContactIdentity"("id", "contactId", "tenantId", "type") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------------------------------------------------------------------
-- Reglas que Prisma no expresa (M5, D-MKT-39..47). Escritas a mano; revisadas con `prisma validate` pero NUNCA ejecutadas
-- contra PostgreSQL en este desarrollo (QA de integración: docs/audits/M5_QA_STAGING_CHECKLIST.md).
-- ---------------------------------------------------------------------------------------------------------------------------

-- Plantillas: nombre activo normalizado (NULL al archivar; los NULL no colisionan en el índice único).
ALTER TABLE "MarketingEmailTemplate" ADD CONSTRAINT "MarketingEmailTemplate_rules_check" CHECK (
  char_length(btrim("name")) BETWEEN 1 AND 120
  AND "currentVersion" >= 1
  AND (
    ("status" = 'ACTIVE' AND "archivedAt" IS NULL AND "activeNameKey" IS NOT NULL AND char_length("activeNameKey") >= 1)
    OR ("status" = 'ARCHIVED' AND "archivedAt" IS NOT NULL AND "activeNameKey" IS NULL)
  )
);

ALTER TABLE "MarketingEmailTemplateVersion" ADD CONSTRAINT "MarketingEmailTemplateVersion_rules_check" CHECK (
  "version" >= 1
  AND "schemaVersion" >= 1
  AND jsonb_typeof("blocks") = 'array'
  AND "contentHash" ~ '^[0-9a-f]{64}$'
  AND char_length("defaultSubject") <= 200
);

ALTER TABLE "MarketingSender" ADD CONSTRAINT "MarketingSender_rules_check" CHECK (
  char_length(btrim("name")) BETWEEN 1 AND 120
  AND char_length(btrim("fromName")) BETWEEN 1 AND 120
  AND "fromAddress" = lower("fromAddress")
  AND "fromAddress" ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
  AND ("replyTo" IS NULL OR "replyTo" ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
);

-- Campañas: coherencia del estado con la confirmación explícita y con el contenido congelado.
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_rules_check" CHECK (
  char_length(btrim("name")) BETWEEN 1 AND 120
  AND char_length("subject") <= 200
  AND ("preheader" IS NULL OR char_length("preheader") <= 200)
  AND "schemaVersion" >= 1
  AND "filtersVersion" >= 1
  AND jsonb_typeof("blocks") = 'array'
  AND jsonb_typeof("filters") = 'object'
  AND ("contentHash" IS NULL OR "contentHash" ~ '^[0-9a-f]{64}$')
  AND ("filtersHash" IS NULL OR "filtersHash" ~ '^[0-9a-f]{64}$')
  AND ("matchingCount" IS NULL OR "matchingCount" >= 0)
  AND ("eligibleCount" IS NULL OR "eligibleCount" >= 0)
  AND ("excludedCount" IS NULL OR "excludedCount" >= 0)
  -- toda campaña que no es borrador ni fue cancelada antes de confirmarse tiene confirmación completa y contenido congelado
  AND (
    "status" IN ('DRAFT', 'CANCELLED')
    OR (
      "confirmedAt" IS NOT NULL AND "confirmedByUserId" IS NOT NULL AND "scheduledAt" IS NOT NULL AND "senderId" IS NOT NULL
      AND "frozenContent" IS NOT NULL AND "contentHash" IS NOT NULL AND "frozenFilters" IS NOT NULL AND "filtersHash" IS NOT NULL
      AND "senderSnapshot" IS NOT NULL
    )
  )
  -- un borrador no conserva una confirmación (editar invalida la confirmación)
  AND ("status" <> 'DRAFT' OR ("confirmedAt" IS NULL AND "frozenContent" IS NULL AND "contentHash" IS NULL AND "frozenFilters" IS NULL AND "filtersHash" IS NULL))
);

-- Destinatarios: huella e hash de baja bien formados, contadores no negativos, límites de reenvío.
ALTER TABLE "MarketingCampaignRecipient" ADD CONSTRAINT "MarketingCampaignRecipient_rules_check" CHECK (
  "identityType" = 'EMAIL'
  AND "identityFingerprint" ~ '^[0-9a-f]{64}$'
  AND "unsubscribeTokenHash" ~ '^[0-9a-f]{64}$'
  AND "attempts" >= 0
  AND "resendCount" >= 0 AND "resendCount" <= 5
  AND ("status" <> 'SENT' OR "sentAt" IS NOT NULL)
  AND ("status" <> 'SENDING' OR "claimedUntil" IS NOT NULL)
);

-- Inmutabilidad de versiones de plantilla (D-MKT-44): solo se crean; no se modifican ni se borran.
CREATE FUNCTION "marketing_template_version_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'MarketingEmailTemplateVersion is immutable' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER "MarketingEmailTemplateVersion_immutable_trg"
  BEFORE UPDATE OR DELETE ON "MarketingEmailTemplateVersion"
  FOR EACH ROW EXECUTE FUNCTION "marketing_template_version_immutable"();

-- Contenido y filtros congelados (D-MKT-40): solo cambian al confirmar (DRAFT -> otro estado) o al invalidar (otro estado -> DRAFT).
-- Un tenant no cambia nunca. Un destinatario no cambia de campaña, contacto, identidad ni token de baja.
CREATE FUNCTION "marketing_campaign_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."tenantId" <> OLD."tenantId" THEN
      RAISE EXCEPTION 'MarketingCampaign.tenantId is immutable' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD."status" <> 'DRAFT' AND NEW."status" <> 'DRAFT' AND (
      NEW."frozenContent" IS DISTINCT FROM OLD."frozenContent"
      OR NEW."contentHash" IS DISTINCT FROM OLD."contentHash"
      OR NEW."frozenFilters" IS DISTINCT FROM OLD."frozenFilters"
      OR NEW."filtersHash" IS DISTINCT FROM OLD."filtersHash"
      OR NEW."senderSnapshot" IS DISTINCT FROM OLD."senderSnapshot"
      OR NEW."segmentRef" IS DISTINCT FROM OLD."segmentRef"
      OR NEW."confirmedAt" IS DISTINCT FROM OLD."confirmedAt"
      OR NEW."confirmedByUserId" IS DISTINCT FROM OLD."confirmedByUserId"
    ) THEN
      RAISE EXCEPTION 'MarketingCampaign frozen content is immutable once confirmed' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    -- una campaña ya iniciada no vuelve a borrador (editar solo es posible antes de preparar destinatarios)
    IF NEW."status" = 'DRAFT' AND OLD."startedAt" IS NOT NULL THEN
      RAISE EXCEPTION 'MarketingCampaign cannot return to DRAFT after it started' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "MarketingCampaign_guard_trg"
  BEFORE UPDATE ON "MarketingCampaign"
  FOR EACH ROW EXECUTE FUNCTION "marketing_campaign_guard"();

CREATE FUNCTION "marketing_recipient_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."campaignId" <> OLD."campaignId" OR NEW."contactId" <> OLD."contactId" OR NEW."identityId" <> OLD."identityId"
     OR NEW."tenantId" <> OLD."tenantId" OR NEW."unsubscribeTokenHash" <> OLD."unsubscribeTokenHash"
     OR NEW."identityFingerprint" <> OLD."identityFingerprint" OR NEW."messageKey" <> OLD."messageKey" THEN
    RAISE EXCEPTION 'MarketingCampaignRecipient identity and keys are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  -- lo aceptado por el proveedor no vuelve atrás: SENT es terminal
  IF OLD."status" = 'SENT' AND NEW."status" <> 'SENT' THEN
    RAISE EXCEPTION 'A recipient accepted by the provider cannot change status' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "MarketingCampaignRecipient_guard_trg"
  BEFORE UPDATE ON "MarketingCampaignRecipient"
  FOR EACH ROW EXECUTE FUNCTION "marketing_recipient_guard"();
