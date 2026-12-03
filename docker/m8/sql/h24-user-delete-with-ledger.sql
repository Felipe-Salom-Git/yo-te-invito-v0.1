\set ON_ERROR_STOP off
BEGIN;
INSERT INTO "User"(id,"tenantId","firstName","lastName",role,status,"updatedAt") VALUES ('m8uDel','m8_Tenant_0','Borrar','Ficticio','USER','ACTIVE',now());
INSERT INTO "Contact"(id,"tenantId","updatedAt") VALUES ('m8cDel','m8_Tenant_0',now());
INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","primaryKey","isPrimary","updatedAt") VALUES ('m8iDel','m8_Tenant_0','m8cDel','EMAIL','del@m8-test.invalid','del@m8-test.invalid','EMAIL',true,now());
INSERT INTO "ConsentTextVersion"(id,"tenantId",channel,purpose,version,text,"contentHash") VALUES ('m8tDel','m8_Tenant_0','EMAIL','MARKETING_EMAIL',1,'T',encode(sha256(convert_to('T','UTF8')),'hex'));
INSERT INTO "CommercialConsentEvent"(id,"tenantId","contactId","identityId","identityType",channel,purpose,action,"actorType","actorUserId","userId","subjectProof","sourceChannel","textVersionId","requestKey","payloadHash","streamSeq") VALUES ('m8eDel','m8_Tenant_0','m8cDel','m8iDel','EMAIL','EMAIL','MARKETING_EMAIL','GRANTED','SUBJECT','m8uDel','m8uDel','ACCOUNT_SESSION','M8_TEST','m8tDel','m8-del-ev-1',repeat('b',64),1);
UPDATE "CommercialConsentEvent" SET "anonymizedAt"=now(),"userId"=NULL,"actorUserId"=NULL WHERE "tenantId"=$$m8_Tenant_0$$ AND "anonymizedAt" IS NULL AND ("userId"=$$m8uDel$$ OR "actorUserId"=$$m8uDel$$);
DELETE FROM "User" WHERE id=$$m8uDel$$;
SELECT $$post-borrado$$, count(*) FROM "User" WHERE id=$$m8uDel$$; SELECT $$evento conservado, anonimizado$$, "anonymizedAt" IS NOT NULL, "userId" IS NULL FROM "CommercialConsentEvent" WHERE id=$$m8eDel$$;
ROLLBACK;
