-- M2.1-S2 (D-MKT-21): libro centralizado de consentimientos comerciales. Aditiva: solo CREATE y ADD CONSTRAINT/TRIGGER.
-- Parte 1 generada con `prisma migrate diff` sin base de datos; parte 2 escrita a mano. NO APLICADA.
-- Reversión: DROP TRIGGER/FUNCTION, DROP TABLE "CommercialConsentEvent", "ConsentTextVersion", DROP INDEX "ContactIdentity_id_contactId_tenantId_type_key", DROP TYPE de los 3 enums.

-- CreateEnum
CREATE TYPE "ConsentChannel" AS ENUM ('EMAIL', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "ConsentAction" AS ENUM ('REQUESTED', 'GRANTED', 'REVOKED', 'SUPPRESSED', 'SUPPRESSION_LIFTED', 'REQUEST_INVALIDATED');

-- CreateEnum
CREATE TYPE "ConsentActorType" AS ENUM ('SUBJECT', 'ADMIN', 'SYSTEM');

-- CreateTable
CREATE TABLE "ConsentTextVersion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "channel" "ConsentChannel" NOT NULL,
    "purpose" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "activeFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ConsentTextVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommercialConsentEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "identityId" TEXT NOT NULL,
    "identityType" "ContactIdentityType" NOT NULL,
    "channel" "ConsentChannel" NOT NULL,
    "purpose" TEXT NOT NULL,
    "action" "ConsentAction" NOT NULL,
    "actorType" "ConsentActorType" NOT NULL,
    "actorUserId" TEXT,
    "userId" TEXT,
    "subjectProof" TEXT,
    "reasonCode" TEXT,
    "sourceChannel" TEXT NOT NULL,
    "sourceEntityType" TEXT,
    "sourceEntityId" TEXT,
    "textVersionId" TEXT,
    "requestKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "streamSeq" INTEGER NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anonymizedAt" TIMESTAMP(3),

    CONSTRAINT "CommercialConsentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConsentTextVersion_tenantId_channel_purpose_version_key" ON "ConsentTextVersion"("tenantId", "channel", "purpose", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ConsentTextVersion_id_tenantId_channel_purpose_key" ON "ConsentTextVersion"("id", "tenantId", "channel", "purpose");

-- CreateIndex
CREATE INDEX "CommercialConsentEvent_tenantId_contactId_channel_identityI_idx" ON "CommercialConsentEvent"("tenantId", "contactId", "channel", "identityId");

-- CreateIndex
CREATE INDEX "CommercialConsentEvent_identityId_idx" ON "CommercialConsentEvent"("identityId");

-- CreateIndex
CREATE INDEX "CommercialConsentEvent_userId_idx" ON "CommercialConsentEvent"("userId");

-- CreateIndex
CREATE INDEX "CommercialConsentEvent_actorUserId_idx" ON "CommercialConsentEvent"("actorUserId");

-- CreateIndex
CREATE UNIQUE INDEX "CommercialConsentEvent_tenantId_sourceChannel_requestKey_key" ON "CommercialConsentEvent"("tenantId", "sourceChannel", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "CommercialConsentEvent_tenantId_contactId_channel_streamSeq_key" ON "CommercialConsentEvent"("tenantId", "contactId", "channel", "streamSeq");

-- CreateIndex
CREATE UNIQUE INDEX "ContactIdentity_id_contactId_tenantId_type_key" ON "ContactIdentity"("id", "contactId", "tenantId", "type");

-- AddForeignKey
ALTER TABLE "ConsentTextVersion" ADD CONSTRAINT "ConsentTextVersion_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_contactId_tenantId_fkey" FOREIGN KEY ("contactId", "tenantId") REFERENCES "Contact"("id", "tenantId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_identityId_contactId_tenantId_ident_fkey" FOREIGN KEY ("identityId", "contactId", "tenantId", "identityType") REFERENCES "ContactIdentity"("id", "contactId", "tenantId", "type") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_textVersionId_tenantId_channel_purp_fkey" FOREIGN KEY ("textVersionId", "tenantId", "channel", "purpose") REFERENCES "ConsentTextVersion"("id", "tenantId", "channel", "purpose") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ===========================================================================
-- Restricciones y triggers escritos a mano (Prisma no los modela). M2.1-S2, D-MKT-21.
-- Sin DML: la migración no inserta, actualiza ni borra datos existentes (sin backfill).
-- ===========================================================================

-- ConsentTextVersion: texto no vacío, hash sha-256 verificado por la base, versiones positivas.
ALTER TABLE "ConsentTextVersion" ADD CONSTRAINT "ConsentTextVersion_content_check" CHECK (
  "version" >= 1
  AND btrim("text") <> ''
  AND char_length("text") <= 4000
  AND "purpose" ~ '^[A-Z][A-Z0-9_]{1,63}$'
  AND "contentHash" = encode(sha256(convert_to("text", 'UTF8')), 'hex')
);

-- CommercialConsentEvent: datos estructurados y coherencia canal <-> tipo de identidad.
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_structured_check" CHECK (
  "purpose" ~ '^[A-Z][A-Z0-9_]{1,63}$'
  AND "sourceChannel" ~ '^[A-Z][A-Z0-9_]{1,63}$'
  AND ("reasonCode" IS NULL OR "reasonCode" ~ '^[A-Z][A-Z0-9_]{1,63}$')
  AND ("subjectProof" IS NULL OR "subjectProof" IN ('ACCOUNT_SESSION', 'DOUBLE_OPT_IN'))
  AND ("sourceEntityType" IS NULL OR char_length("sourceEntityType") <= 64)
  AND ("sourceEntityId" IS NULL OR char_length("sourceEntityId") <= 128)
  AND char_length("requestKey") BETWEEN 8 AND 128
  AND "payloadHash" ~ '^[0-9a-f]{64}$'
  AND "streamSeq" >= 1
);

ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_channel_identity_check" CHECK (
  ("channel" = 'EMAIL' AND "identityType" = 'EMAIL')
  OR ("channel" = 'WHATSAPP' AND "identityType" = 'PHONE')
);

-- Reglas de actor y de evidencia. Las columnas userId/actorUserId pueden quedar NULL por ON DELETE SET NULL o por
-- anonimización autorizada: por eso los CHECK las toleran y su obligatoriedad al insertar se impone en el trigger.
ALTER TABLE "CommercialConsentEvent" ADD CONSTRAINT "CommercialConsentEvent_actor_rules_check" CHECK (
  -- Solo el titular solicita u otorga; el otorgamiento exige prueba y la prueba solo existe en GRANTED.
  ("action" NOT IN ('REQUESTED', 'GRANTED') OR "actorType" = 'SUBJECT')
  AND (("action" = 'GRANTED') = ("subjectProof" IS NOT NULL))
  AND ("subjectProof" IS DISTINCT FROM 'ACCOUNT_SESSION' OR "userId" IS NOT DISTINCT FROM "actorUserId")
  -- Revocar: titular o ADMIN. Levantar una supresión: solo ADMIN. SYSTEM nunca lleva usuario.
  AND ("action" <> 'REVOKED' OR "actorType" IN ('SUBJECT', 'ADMIN'))
  AND ("action" <> 'SUPPRESSION_LIFTED' OR "actorType" = 'ADMIN')
  AND ("actorType" <> 'SYSTEM' OR "actorUserId" IS NULL)
  -- Texto aceptado: obligatorio en solicitud y otorgamiento, ausente en el resto.
  AND (("action" IN ('REQUESTED', 'GRANTED')) = ("textVersionId" IS NOT NULL))
  -- Supresión y levantamiento llevan un motivo estructurado.
  AND ("action" NOT IN ('SUPPRESSED', 'SUPPRESSION_LIFTED') OR "reasonCode" IS NOT NULL)
  -- Anonimizado: sin referencias a personas.
  AND ("anonymizedAt" IS NULL OR ("userId" IS NULL AND "actorUserId" IS NULL))
);

-- Texto inmutable: ninguna modificación ni borrado, nunca.
CREATE FUNCTION "consent_text_version_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ConsentTextVersion is immutable (% not allowed)', TG_OP USING ERRCODE = 'integrity_constraint_violation';
END;
$$;

CREATE TRIGGER "ConsentTextVersion_immutable_trg"
  BEFORE UPDATE OR DELETE ON "ConsentTextVersion"
  FOR EACH ROW EXECUTE FUNCTION "consent_text_version_immutable"();

-- Libro append-only. Única modificación admitida: anonimización autorizada (poner anonymizedAt y anular userId/actorUserId,
-- que también es lo que hace ON DELETE SET NULL al borrar un usuario). Nada más cambia, nada se borra.
CREATE FUNCTION "commercial_consent_event_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'CommercialConsentEvent is append-only (DELETE not allowed)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF (to_jsonb(NEW) - 'anonymizedAt' - 'userId' - 'actorUserId') IS DISTINCT FROM (to_jsonb(OLD) - 'anonymizedAt' - 'userId' - 'actorUserId')
     OR (OLD."anonymizedAt" IS NOT NULL AND NEW."anonymizedAt" IS DISTINCT FROM OLD."anonymizedAt")
     OR (NEW."userId" IS NOT NULL AND NEW."userId" IS DISTINCT FROM OLD."userId")
     OR (NEW."actorUserId" IS NOT NULL AND NEW."actorUserId" IS DISTINCT FROM OLD."actorUserId") THEN
    RAISE EXCEPTION 'CommercialConsentEvent is append-only (only anonymization is allowed)' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "CommercialConsentEvent_guard_trg"
  BEFORE UPDATE OR DELETE ON "CommercialConsentEvent"
  FOR EACH ROW EXECUTE FUNCTION "commercial_consent_event_guard"();

-- Validaciones de inserción que dependen de otras tablas (tenant de los usuarios, rol del actor, orden del flujo,
-- supresión vigente). No hay FK compuesta hacia User para no bloquear su borrado físico (como en M2).
CREATE FUNCTION "commercial_consent_event_before_insert"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  last_seq integer;
BEGIN
  IF NEW."userId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."userId" AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'CommercialConsentEvent.userId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."actorUserId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."actorUserId" AND u."tenantId" = NEW."tenantId"
  ) THEN
    RAISE EXCEPTION 'CommercialConsentEvent.actorUserId must belong to the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."actorType" = 'ADMIN' AND (NEW."actorUserId" IS NULL OR NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."actorUserId" AND u."tenantId" = NEW."tenantId" AND u."role" = 'ADMIN'
  )) THEN
    RAISE EXCEPTION 'An ADMIN actor must be an ADMIN user of the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF NEW."subjectProof" = 'ACCOUNT_SESSION' AND (NEW."userId" IS NULL OR NEW."actorUserId" IS NULL OR NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u."id" = NEW."userId" AND u."tenantId" = NEW."tenantId" AND u."role" NOT IN ('MARKETING', 'SCANNER')
  )) THEN
    RAISE EXCEPTION 'ACCOUNT_SESSION proof needs a consumer account of the tenant' USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  -- Orden determinista: el flujo (tenant, contacto, canal) solo crece.
  SELECT MAX(e."streamSeq") INTO last_seq FROM "CommercialConsentEvent" e
    WHERE e."tenantId" = NEW."tenantId" AND e."contactId" = NEW."contactId" AND e."channel" = NEW."channel";
  IF last_seq IS NOT NULL AND NEW."streamSeq" <= last_seq THEN
    RAISE EXCEPTION 'CommercialConsentEvent.streamSeq must be greater than the last one of the stream' USING ERRCODE = 'integrity_constraint_violation';
  END IF;

  -- Un otorgamiento nunca puede insertarse con una supresión vigente (SUPPRESSED sin SUPPRESSION_LIFTED posterior).
  IF NEW."action" = 'GRANTED' AND EXISTS (
    SELECT 1 FROM "CommercialConsentEvent" s
    WHERE s."tenantId" = NEW."tenantId" AND s."contactId" = NEW."contactId" AND s."channel" = NEW."channel"
      AND s."action" = 'SUPPRESSED'
      AND NOT EXISTS (
        SELECT 1 FROM "CommercialConsentEvent" l
        WHERE l."tenantId" = s."tenantId" AND l."contactId" = s."contactId" AND l."channel" = s."channel"
          AND l."action" = 'SUPPRESSION_LIFTED' AND l."streamSeq" > s."streamSeq"
      )
  ) THEN
    RAISE EXCEPTION 'GRANTED cannot be recorded while a suppression is in force' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "CommercialConsentEvent_before_insert_trg"
  BEFORE INSERT ON "CommercialConsentEvent"
  FOR EACH ROW EXECUTE FUNCTION "commercial_consent_event_before_insert"();
