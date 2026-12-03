-- M8-DB-3: borrar un User referenciado por Contact/ContactInteraction/libro (compatibilidad con admin-deep-delete). Se revierte.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO "User"(id,"tenantId","firstName","lastName",role,status,"updatedAt") VALUES ('m8uDel','m8_Tenant_0','Borrar','Ficticio','USER','ACTIVE',now());
INSERT INTO "Contact"(id,"tenantId","linkedUserId","linkedAt","linkMethod","updatedAt") VALUES ('m8cDel','m8_Tenant_0','m8uDel',now(),'ACCOUNT_EMAIL',now());
INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","primaryKey","isPrimary","verifiedAt","verifiedVia","updatedAt")
 VALUES ('m8iDel','m8_Tenant_0','m8cDel','EMAIL','del@m8-test.invalid','del@m8-test.invalid','EMAIL',true,now(),'ACCOUNT_EMAIL',now());
INSERT INTO "ContactInteraction"(id,"tenantId","contactId",kind,"sourceChannel",outcome,"requestKey","actorUserId") VALUES ('m8xDel','m8_Tenant_0','m8cDel','CAPTURE','WEB','CREATED','m8-del-req','m8uDel');
INSERT INTO "ConsentTextVersion"(id,"tenantId",channel,purpose,version,text,"contentHash") VALUES ('m8tDel','m8_Tenant_0','EMAIL','MARKETING_EMAIL',1,'T',encode(sha256(convert_to('T','UTF8')),'hex'));
DELETE FROM "User" WHERE id='m8uDel';
SELECT 'contacto.linkedUserId', coalesce("linkedUserId",'NULL'), "linkMethod" IS NOT NULL AS "linkMethod_conservado" FROM "Contact" WHERE id='m8cDel';
SELECT 'interaccion.actorUserId', coalesce("actorUserId",'NULL') FROM "ContactInteraction" WHERE id='m8xDel';
ROLLBACK;
