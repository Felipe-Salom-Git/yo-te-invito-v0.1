-- M5.2-S2 (D-MKT-55…63): captación y contactos externos. Importaciones sin archivos ni valores personales, solicitudes de confirmación
-- (doble opt-in) con token solo en hash, procedencia por evento y objetivo comercial de campañas.
-- Aditiva: 9 enums, 8 valores de "AuditAction", 1 valor de "ContactDataTrust", 3 columnas nullable en "ContactInteraction", 1 columna nullable
-- en "MarketingCampaign", 2 tablas, índices, FK, CHECK y 2 triggers. No modifica filas existentes; sin backfill. Generada sin base de datos
-- (`prisma migrate diff` datamodel→datamodel); los CHECK y los triggers están escritos a mano y NUNCA se ejecutaron contra PostgreSQL.
-- Additive only. No existing row is modified. Generated without a database; CHECKs and triggers are hand-written and were never executed.
-- Reversión = forward-fix: DROP TRIGGER/FUNCTION, DROP TABLE "ContactConfirmationRequest", "ContactImport", DROP COLUMN de las columnas nuevas,
-- DROP TYPE de los enums nuevos. Los valores añadidos a "AuditAction" y "ContactDataTrust" no se pueden quitar de un enum de PostgreSQL.
-- Los valores nuevos de enums EXISTENTES no se usan en esta migración (PostgreSQL no permite usarlos en la misma transacción).

-- CreateEnum
CREATE TYPE "ContactAcquisitionSource" AS ENUM ('WEB_FORM', 'EVENT_REGISTRATION', 'IN_PERSON', 'PARTNER_REFERRAL', 'PREVIOUS_CUSTOMER', 'SOCIAL_MEDIA', 'PUBLIC_SIGNUP', 'OTHER');

-- CreateEnum
CREATE TYPE "ContactCaptureBasis" AS ENUM ('SUBJECT_REQUEST', 'PRIOR_REQUEST_EVIDENCED', 'NO_COMMUNICATION_BASIS');

-- CreateEnum
CREATE TYPE "ContactEvidenceKind" AS ENUM ('SIGNUP_FORM_RECORD', 'EVENT_REGISTRATION_RECORD', 'WRITTEN_REQUEST_RECORD', 'IN_PERSON_REQUEST_RECORD');

-- CreateEnum
CREATE TYPE "ContactImportFormat" AS ENUM ('CSV', 'XLSX');

-- CreateEnum
CREATE TYPE "ContactImportStatus" AS ENUM ('PROCESSING', 'COMPLETED', 'PARTIAL', 'FAILED');

-- CreateEnum
CREATE TYPE "ContactEvidenceReviewStatus" AS ENUM ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ConfirmationRequestStatus" AS ENUM ('PENDING', 'CONFIRMED', 'EXPIRED', 'INVALIDATED');

-- CreateEnum
CREATE TYPE "ConfirmationRequestOrigin" AS ENUM ('PUBLIC_SIGNUP', 'APPROVED_IMPORT');

-- CreateEnum
CREATE TYPE "MarketingCampaignObjective" AS ENUM ('CAPTACION', 'FIDELIZACION', 'REACTIVACION', 'PROMOCION', 'INSTITUCIONAL', 'PERSONALIZADA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CONTACT_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CONTACT_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CONTACT_IDENTITY_CHANGED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_IMPORT_VALIDATED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_IMPORT_COMPLETED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_IMPORT_EVIDENCE_REVIEWED';
ALTER TYPE "AuditAction" ADD VALUE 'MARKETING_CONFIRMATION_REQUESTED';
ALTER TYPE "AuditAction" ADD VALUE 'CONSENT_DOUBLE_OPT_IN_CONFIRMED';

-- AlterEnum
ALTER TYPE "ContactDataTrust" ADD VALUE 'SUBJECT_DECLARED';

-- AlterTable
ALTER TABLE "ContactInteraction" ADD COLUMN     "captureBasis" "ContactCaptureBasis",
ADD COLUMN     "declaredSource" "ContactAcquisitionSource",
ADD COLUMN     "evidenceKind" "ContactEvidenceKind";

-- AlterTable
ALTER TABLE "MarketingCampaign" ADD COLUMN     "objective" "MarketingCampaignObjective";

-- CreateTable
CREATE TABLE "ContactImport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdByRole" VARCHAR(20) NOT NULL,
    "createdByName" VARCHAR(120),
    "format" "ContactImportFormat" NOT NULL,
    "formatVersion" INTEGER NOT NULL DEFAULT 1,
    "fileSha256" VARCHAR(64) NOT NULL,
    "confirmKey" VARCHAR(64) NOT NULL,
    "columnMapping" JSONB NOT NULL,
    "declaredSource" "ContactAcquisitionSource" NOT NULL,
    "captureBasis" "ContactCaptureBasis" NOT NULL,
    "evidenceKind" "ContactEvidenceKind",
    "evidenceRef" VARCHAR(64),
    "evidenceDate" DATE,
    "evidenceReviewStatus" "ContactEvidenceReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
    "reviewedByUserId" TEXT,
    "reviewedByRole" VARCHAR(20),
    "reviewedAt" TIMESTAMP(3),
    "reviewReasonCode" VARCHAR(40),
    "status" "ContactImportStatus" NOT NULL DEFAULT 'PROCESSING',
    "totalRows" INTEGER NOT NULL,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "matchedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateInFileCount" INTEGER NOT NULL DEFAULT 0,
    "invalidCount" INTEGER NOT NULL DEFAULT 0,
    "conflictCount" INTEGER NOT NULL DEFAULT 0,
    "suppressedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "issues" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastProgressAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactConfirmationRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "identityId" TEXT NOT NULL,
    "identityType" "ContactIdentityType" NOT NULL DEFAULT 'EMAIL',
    "channel" "ConsentChannel" NOT NULL DEFAULT 'EMAIL',
    "purpose" VARCHAR(64) NOT NULL,
    "textVersionId" TEXT NOT NULL,
    "origin" "ConfirmationRequestOrigin" NOT NULL,
    "importId" TEXT,
    "requestedByUserId" TEXT,
    "requestedByRole" VARCHAR(20),
    "status" "ConfirmationRequestStatus" NOT NULL DEFAULT 'PENDING',
    "tokenHash" VARCHAR(64) NOT NULL,
    "activeKey" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "emailQueuedAt" TIMESTAMP(3),
    "consentEventId" TEXT,
    "resolutionCode" VARCHAR(40),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "ContactConfirmationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContactImport_tenantId_createdAt_idx" ON "ContactImport"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "ContactImport_tenantId_createdByUserId_idx" ON "ContactImport"("tenantId", "createdByUserId");

-- CreateIndex
CREATE INDEX "ContactImport_tenantId_evidenceReviewStatus_idx" ON "ContactImport"("tenantId", "evidenceReviewStatus");

-- CreateIndex
CREATE UNIQUE INDEX "ContactImport_id_tenantId_key" ON "ContactImport"("id", "tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactImport_tenantId_confirmKey_key" ON "ContactImport"("tenantId", "confirmKey");

-- CreateIndex
CREATE INDEX "ContactConfirmationRequest_tenantId_contactId_idx" ON "ContactConfirmationRequest"("tenantId", "contactId");

-- CreateIndex
CREATE INDEX "ContactConfirmationRequest_status_expiresAt_idx" ON "ContactConfirmationRequest"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "ContactConfirmationRequest_identityId_createdAt_idx" ON "ContactConfirmationRequest"("identityId", "createdAt");

-- CreateIndex
CREATE INDEX "ContactConfirmationRequest_tenantId_importId_idx" ON "ContactConfirmationRequest"("tenantId", "importId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactConfirmationRequest_tokenHash_key" ON "ContactConfirmationRequest"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "ContactConfirmationRequest_activeKey_key" ON "ContactConfirmationRequest"("activeKey");

-- CreateIndex
CREATE INDEX "MarketingCampaign_tenantId_objective_idx" ON "MarketingCampaign"("tenantId", "objective");

-- AddForeignKey
ALTER TABLE "ContactImport" ADD CONSTRAINT "ContactImport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConfirmationRequest" ADD CONSTRAINT "ContactConfirmationRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConfirmationRequest" ADD CONSTRAINT "ContactConfirmationRequest_contactId_tenantId_fkey" FOREIGN KEY ("contactId", "tenantId") REFERENCES "Contact"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConfirmationRequest" ADD CONSTRAINT "ContactConfirmationRequest_identityId_contactId_tenantId_i_fkey" FOREIGN KEY ("identityId", "contactId", "tenantId", "identityType") REFERENCES "ContactIdentity"("id", "contactId", "tenantId", "type") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConfirmationRequest" ADD CONSTRAINT "ContactConfirmationRequest_textVersionId_tenantId_channel__fkey" FOREIGN KEY ("textVersionId", "tenantId", "channel", "purpose") REFERENCES "ConsentTextVersion"("id", "tenantId", "channel", "purpose") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactConfirmationRequest" ADD CONSTRAINT "ContactConfirmationRequest_importId_tenantId_fkey" FOREIGN KEY ("importId", "tenantId") REFERENCES "ContactImport"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- CHECK (escritos a mano)
-- ---------------------------------------------------------------------------
ALTER TABLE "ContactImport" ADD CONSTRAINT "ContactImport_rules_check" CHECK (
  "fileSha256" ~ '^[0-9a-f]{64}$'
  AND "confirmKey" ~ '^[0-9a-f]{64}$'
  AND "formatVersion" >= 1
  AND "totalRows" >= 0 AND "totalRows" <= 10000
  AND "createdCount" >= 0 AND "matchedCount" >= 0 AND "duplicateInFileCount" >= 0 AND "invalidCount" >= 0
  AND "conflictCount" >= 0 AND "suppressedCount" >= 0 AND "skippedCount" >= 0
  AND "processedRows" >= 0 AND "processedRows" <= "totalRows"
  AND ("createdCount" + "matchedCount" + "duplicateInFileCount" + "invalidCount" + "conflictCount" + "suppressedCount" + "skippedCount") <= "totalRows"
  AND (("status" = 'PROCESSING') = ("finishedAt" IS NULL))
  AND jsonb_typeof("issues") = 'array' AND jsonb_array_length("issues") <= 500
  AND jsonb_typeof("columnMapping") = 'object'
  AND ("evidenceRef" IS NULL OR "evidenceRef" ~ '^[A-Za-z0-9._:-]{1,64}$')
);

-- Una importación nunca puede afirmar «solicitud del titular»: eso solo lo establece la página pública (D-MKT-58).
-- La evidencia es obligatoria con PRIOR_REQUEST_EVIDENCED (y su revisión nace pendiente); sin ella no hay evidencia ni revisión.
ALTER TABLE "ContactImport" ADD CONSTRAINT "ContactImport_evidence_check" CHECK (
  "captureBasis" <> 'SUBJECT_REQUEST'
  AND (
    ("captureBasis" = 'PRIOR_REQUEST_EVIDENCED'
      AND "evidenceKind" IS NOT NULL AND "evidenceRef" IS NOT NULL AND "evidenceDate" IS NOT NULL
      AND "evidenceReviewStatus" <> 'NOT_REQUIRED')
    OR
    ("captureBasis" = 'NO_COMMUNICATION_BASIS'
      AND "evidenceKind" IS NULL AND "evidenceRef" IS NULL AND "evidenceDate" IS NULL
      AND "evidenceReviewStatus" = 'NOT_REQUIRED')
  )
);

-- Revisión resuelta ⇒ quién (ADMIN) y cuándo; pendiente o no requerida ⇒ sin datos de revisión.
ALTER TABLE "ContactImport" ADD CONSTRAINT "ContactImport_review_check" CHECK (
  ("evidenceReviewStatus" IN ('APPROVED', 'REJECTED')) = ("reviewedAt" IS NOT NULL AND "reviewedByRole" = 'ADMIN' AND "reviewedByUserId" IS NOT NULL)
  AND ("evidenceReviewStatus" = 'REJECTED' OR "reviewReasonCode" IS NULL)
  AND ("reviewReasonCode" IS NULL OR "reviewReasonCode" ~ '^[A-Z][A-Z0-9_]{1,39}$')
);

ALTER TABLE "ContactConfirmationRequest" ADD CONSTRAINT "ContactConfirmationRequest_rules_check" CHECK (
  "tokenHash" ~ '^[0-9a-f]{64}$'
  AND "identityType" = 'EMAIL' AND "channel" = 'EMAIL'
  AND "expiresAt" > "createdAt" AND "expiresAt" <= "createdAt" + interval '48 hours'
  AND (("status" = 'PENDING') = ("resolvedAt" IS NULL))
  AND (("status" = 'PENDING') = ("resolutionCode" IS NULL))
  AND (("status" = 'PENDING') = ("activeKey" IS NOT NULL))
  AND ("activeKey" IS NULL OR "activeKey" = "contactId" || ':' || "identityId" || ':' || "channel"::text || ':' || "purpose")
  AND (("status" = 'CONFIRMED') = ("consentEventId" IS NOT NULL))
  AND ("origin" <> 'APPROVED_IMPORT' OR "importId" IS NOT NULL)
  AND ("origin" <> 'PUBLIC_SIGNUP' OR ("importId" IS NULL AND "requestedByUserId" IS NULL))
);

-- ---------------------------------------------------------------------------
-- Trigger 1: ContactImport — procedencia y evidencia inmutables, revisión de una sola vía, estados terminales y sin borrado.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "contact_import_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ContactImport cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."createdByUserId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."createdByUserId" AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'ContactImport.createdByUserId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."reviewedByUserId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."reviewedByUserId" AND u."tenantId" = NEW."tenantId" AND u."role" = 'ADMIN'
  ) THEN
    RAISE EXCEPTION 'ContactImport.reviewedByUserId must be an ADMIN of the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."tenantId" <> OLD."tenantId" OR NEW."createdByUserId" IS DISTINCT FROM OLD."createdByUserId"
       OR NEW."createdByRole" <> OLD."createdByRole" OR NEW."format" <> OLD."format" OR NEW."formatVersion" <> OLD."formatVersion"
       OR NEW."fileSha256" <> OLD."fileSha256" OR NEW."confirmKey" <> OLD."confirmKey" OR NEW."columnMapping" <> OLD."columnMapping"
       OR NEW."declaredSource" <> OLD."declaredSource" OR NEW."captureBasis" <> OLD."captureBasis"
       OR NEW."evidenceKind" IS DISTINCT FROM OLD."evidenceKind" OR NEW."evidenceRef" IS DISTINCT FROM OLD."evidenceRef"
       OR NEW."evidenceDate" IS DISTINCT FROM OLD."evidenceDate" OR NEW."totalRows" <> OLD."totalRows"
       OR NEW."startedAt" <> OLD."startedAt" OR NEW."createdAt" <> OLD."createdAt" THEN
      RAISE EXCEPTION 'ContactImport provenance, evidence and file digest are immutable' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD."evidenceReviewStatus" IN ('APPROVED', 'REJECTED') AND (
         NEW."evidenceReviewStatus" <> OLD."evidenceReviewStatus" OR NEW."reviewedAt" IS DISTINCT FROM OLD."reviewedAt"
         OR NEW."reviewedByUserId" IS DISTINCT FROM OLD."reviewedByUserId" OR NEW."reviewReasonCode" IS DISTINCT FROM OLD."reviewReasonCode") THEN
      RAISE EXCEPTION 'ContactImport evidence review is final' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD."evidenceReviewStatus" = 'NOT_REQUIRED' AND NEW."evidenceReviewStatus" <> 'NOT_REQUIRED' THEN
      RAISE EXCEPTION 'ContactImport without evidence cannot enter a review' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF OLD."status" IN ('COMPLETED', 'PARTIAL') AND (
         NEW."status" <> OLD."status" OR NEW."processedRows" <> OLD."processedRows" OR NEW."createdCount" <> OLD."createdCount"
         OR NEW."matchedCount" <> OLD."matchedCount" OR NEW."duplicateInFileCount" <> OLD."duplicateInFileCount"
         OR NEW."invalidCount" <> OLD."invalidCount" OR NEW."conflictCount" <> OLD."conflictCount"
         OR NEW."suppressedCount" <> OLD."suppressedCount" OR NEW."skippedCount" <> OLD."skippedCount" OR NEW."issues" <> OLD."issues") THEN
      RAISE EXCEPTION 'A finished ContactImport is immutable' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW."processedRows" < OLD."processedRows" AND OLD."status" = 'PROCESSING' AND NEW."status" = 'PROCESSING' THEN
      RAISE EXCEPTION 'ContactImport progress cannot go backwards' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ContactImport_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "ContactImport"
  FOR EACH ROW EXECUTE FUNCTION "contact_import_guard"();

-- ---------------------------------------------------------------------------
-- Trigger 2: ContactConfirmationRequest — nace PENDING, el solicitante es del tenant, una solicitud de importación exige evidencia
-- APROBADA, claves inmutables, estados terminales inmutables y sin borrado.
-- ---------------------------------------------------------------------------
CREATE FUNCTION "contact_confirmation_request_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ContactConfirmationRequest cannot be deleted' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDING' THEN
      RAISE EXCEPTION 'ContactConfirmationRequest must be created PENDING' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW."requestedByUserId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "User" u WHERE u."id" = NEW."requestedByUserId" AND u."tenantId" = NEW."tenantId"
    ) THEN
      RAISE EXCEPTION 'ContactConfirmationRequest.requestedByUserId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    IF NEW."origin" = 'APPROVED_IMPORT' AND NOT EXISTS (
      SELECT 1 FROM "ContactImport" i
      WHERE i."id" = NEW."importId" AND i."tenantId" = NEW."tenantId" AND i."evidenceReviewStatus" = 'APPROVED'
    ) THEN
      RAISE EXCEPTION 'A confirmation request from an import needs an APPROVED evidence review' USING ERRCODE = 'integrity_constraint_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" <> 'PENDING' THEN
    RAISE EXCEPTION 'ContactConfirmationRequest is already resolved (immutable)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."tenantId" <> OLD."tenantId" OR NEW."contactId" <> OLD."contactId" OR NEW."identityId" <> OLD."identityId"
     OR NEW."identityType" <> OLD."identityType" OR NEW."channel" <> OLD."channel" OR NEW."purpose" <> OLD."purpose"
     OR NEW."textVersionId" <> OLD."textVersionId" OR NEW."origin" <> OLD."origin" OR NEW."importId" IS DISTINCT FROM OLD."importId"
     OR NEW."requestedByUserId" IS DISTINCT FROM OLD."requestedByUserId" OR NEW."tokenHash" <> OLD."tokenHash"
     OR NEW."expiresAt" <> OLD."expiresAt" OR NEW."createdAt" <> OLD."createdAt" THEN
    RAISE EXCEPTION 'ContactConfirmationRequest keys, token hash and expiry are immutable' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ContactConfirmationRequest_guard"
  BEFORE INSERT OR UPDATE OR DELETE ON "ContactConfirmationRequest"
  FOR EACH ROW EXECUTE FUNCTION "contact_confirmation_request_guard"();
