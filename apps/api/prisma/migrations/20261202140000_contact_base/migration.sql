-- M2-S2: base centralizada de contactos (Contact, ContactIdentity, ContactInteraction). D-MKT-13..18.
-- Additive only: 3 enums + 3 tables + indexes + FKs + CHECK constraints. No existing table or row is modified, no backfill.
-- Solo aditiva: 3 enums, 3 tablas, índices, FK y CHECK. No toca tablas ni datos existentes y no hace backfill.
-- Rollback = forward-fix: DROP TABLE "ContactInteraction", "ContactIdentity", "Contact"; DROP TYPE de los 3 enums (nada depende de ellos).
-- Generated with `prisma migrate diff` (datamodel -> datamodel, no database); the CHECK section below was added by hand.
-- NOT executed against any database yet: verify with the M2 integration QA checklist (docs/audits/M2_QA_STAGING_CHECKLIST.md).

-- CreateEnum
CREATE TYPE "ContactDataTrust" AS ENUM ('CAPTURED', 'ACCOUNT');

-- CreateEnum
CREATE TYPE "ContactIdentityType" AS ENUM ('EMAIL', 'PHONE');

-- CreateEnum
CREATE TYPE "ContactVerificationMethod" AS ENUM ('ACCOUNT_EMAIL');

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "fullName" TEXT,
    "city" TEXT,
    "birthDate" DATE,
    "fullNameTrust" "ContactDataTrust",
    "cityTrust" "ContactDataTrust",
    "birthDateTrust" "ContactDataTrust",
    "linkedUserId" TEXT,
    "linkedAt" TIMESTAMP(3),
    "linkMethod" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "anonymizedAt" TIMESTAMP(3),

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactIdentity" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "type" "ContactIdentityType" NOT NULL,
    "valueNormalized" TEXT NOT NULL,
    "emailUniqueKey" TEXT,
    "primaryKey" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "verifiedAt" TIMESTAMP(3),
    "verifiedVia" "ContactVerificationMethod",
    "retiredAt" TIMESTAMP(3),
    "anonymizedAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactInteraction" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceChannel" TEXT NOT NULL,
    "sourceEntityType" TEXT,
    "sourceEntityId" TEXT,
    "outcome" TEXT NOT NULL,
    "appliedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "ignoredFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requestKey" TEXT NOT NULL,
    "payloadHash" TEXT,
    "actorUserId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactInteraction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Contact_linkedUserId_key" ON "Contact"("linkedUserId");

-- CreateIndex
CREATE INDEX "Contact_tenantId_createdAt_idx" ON "Contact"("tenantId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_id_tenantId_key" ON "Contact"("id", "tenantId");

-- CreateIndex
CREATE INDEX "ContactIdentity_tenantId_type_valueNormalized_idx" ON "ContactIdentity"("tenantId", "type", "valueNormalized");

-- CreateIndex
CREATE INDEX "ContactIdentity_contactId_idx" ON "ContactIdentity"("contactId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactIdentity_tenantId_emailUniqueKey_key" ON "ContactIdentity"("tenantId", "emailUniqueKey");

-- CreateIndex
CREATE UNIQUE INDEX "ContactIdentity_contactId_primaryKey_key" ON "ContactIdentity"("contactId", "primaryKey");

-- CreateIndex
CREATE UNIQUE INDEX "ContactIdentity_contactId_type_valueNormalized_key" ON "ContactIdentity"("contactId", "type", "valueNormalized");

-- CreateIndex
CREATE INDEX "ContactInteraction_contactId_occurredAt_idx" ON "ContactInteraction"("contactId", "occurredAt");

-- CreateIndex
CREATE INDEX "ContactInteraction_tenantId_occurredAt_idx" ON "ContactInteraction"("tenantId", "occurredAt");

-- CreateIndex
CREATE INDEX "ContactInteraction_actorUserId_idx" ON "ContactInteraction"("actorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactInteraction_tenantId_sourceChannel_requestKey_key" ON "ContactInteraction"("tenantId", "sourceChannel", "requestKey");

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_linkedUserId_fkey" FOREIGN KEY ("linkedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactIdentity" ADD CONSTRAINT "ContactIdentity_contactId_tenantId_fkey" FOREIGN KEY ("contactId", "tenantId") REFERENCES "Contact"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactInteraction" ADD CONSTRAINT "ContactInteraction_contactId_tenantId_fkey" FOREIGN KEY ("contactId", "tenantId") REFERENCES "Contact"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactInteraction" ADD CONSTRAINT "ContactInteraction_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written CHECK constraints (Prisma does not model them) / Restricciones CHECK escritas a mano
-- ---------------------------------------------------------------------------

-- Contact: personal data, trust pairing, link coherence, anonymization.
-- `linkedAt`/`linkMethod` may survive `linkedUserId` = NULL (ON DELETE SET NULL of the user): they then mean "was linked".
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_birthDate_min_check"
  CHECK ("birthDate" IS NULL OR "birthDate" >= DATE '1900-01-01');
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_text_check"
  CHECK (
    ("fullName" IS NULL OR (btrim("fullName") <> '' AND char_length("fullName") <= 200))
    AND ("city" IS NULL OR (btrim("city") <> '' AND char_length("city") <= 120))
  );
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_trust_pairs_check"
  CHECK (
    ("fullName" IS NULL) = ("fullNameTrust" IS NULL)
    AND ("city" IS NULL) = ("cityTrust" IS NULL)
    AND ("birthDate" IS NULL) = ("birthDateTrust" IS NULL)
  );
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_link_evidence_check"
  CHECK ("linkedUserId" IS NULL OR ("linkedAt" IS NOT NULL AND "linkMethod" IS NOT NULL));
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_anonymized_check"
  CHECK (
    "anonymizedAt" IS NULL
    OR ("fullName" IS NULL AND "city" IS NULL AND "birthDate" IS NULL AND "linkedUserId" IS NULL)
  );

-- ContactIdentity: the nullable helper keys cannot be used to dodge deduplication:
--   emailUniqueKey is set EXACTLY for active (not retired) EMAIL identities and always equals the value;
--   primaryKey is set EXACTLY for active primary identities and always equals the type (one primary per type and contact).
ALTER TABLE "ContactIdentity" ADD CONSTRAINT "ContactIdentity_email_key_check"
  CHECK (
    (("type" = 'EMAIL' AND "retiredAt" IS NULL) = ("emailUniqueKey" IS NOT NULL))
    AND ("emailUniqueKey" IS NULL OR "emailUniqueKey" = "valueNormalized")
  );
ALTER TABLE "ContactIdentity" ADD CONSTRAINT "ContactIdentity_primary_key_check"
  CHECK (
    (("isPrimary" AND "retiredAt" IS NULL) = ("primaryKey" IS NOT NULL))
    AND ("primaryKey" IS NULL OR "primaryKey" = "type"::text)
    AND NOT ("isPrimary" AND "retiredAt" IS NOT NULL)
  );
-- Verified and unverified identities stay distinguishable: both columns together; only emails can be verified (ACCOUNT_EMAIL).
ALTER TABLE "ContactIdentity" ADD CONSTRAINT "ContactIdentity_verification_check"
  CHECK (
    (("verifiedAt" IS NULL) = ("verifiedVia" IS NULL))
    AND ("verifiedVia" IS NULL OR "type" = 'EMAIL')
  );
-- Format: lowercase trimmed email, E.164 phone. Anonymized identities (future erasure) are exempt but must be retired.
ALTER TABLE "ContactIdentity" ADD CONSTRAINT "ContactIdentity_value_format_check"
  CHECK (
    "anonymizedAt" IS NOT NULL
    OR (
      "type" = 'EMAIL'
      AND "valueNormalized" = lower(btrim("valueNormalized"))
      AND "valueNormalized" ~ '^[^[:space:]@]+@[^[:space:]@]+$'
      AND char_length("valueNormalized") <= 254
    )
    OR ("type" = 'PHONE' AND "valueNormalized" ~ '^\+[1-9][0-9]{6,14}$')
  );
ALTER TABLE "ContactIdentity" ADD CONSTRAINT "ContactIdentity_anonymized_check"
  CHECK ("anonymizedAt" IS NULL OR "retiredAt" IS NOT NULL);

-- ContactInteraction: structured, bounded data only (no free text).
ALTER TABLE "ContactInteraction" ADD CONSTRAINT "ContactInteraction_structured_check"
  CHECK (
    char_length("requestKey") BETWEEN 8 AND 128
    AND "kind" ~ '^[A-Z][A-Z0-9_]{1,63}$'
    AND "sourceChannel" ~ '^[A-Z][A-Z0-9_]{1,63}$'
    AND "outcome" ~ '^[A-Z][A-Z0-9_]{1,63}$'
    AND ("sourceEntityType" IS NULL OR char_length("sourceEntityType") <= 64)
    AND ("sourceEntityId" IS NULL OR char_length("sourceEntityId") <= 128)
    AND cardinality("appliedFields") <= 16
    AND cardinality("ignoredFields") <= 16
  );
