-- M8-S2: batería de restricciones sobre PostgreSQL REAL (CHECK, triggers, FK, append-only, H-12).
-- Se ejecuta SOLO en bases yti_m8_test_* ya migradas; todo ocurre en una transacción que se REVIERTE al final
-- (cada caso corre en una subtransacción que también se revierte). Salida: una fila por caso con PASS/FAIL.
-- Requiere las filas ficticias del sembrador (tenants m8_Tenant_0/1; usuarios m8_User_0 ADMIN T0, m8_User_18 USER T0,
-- m8_User_15 SCANNER T0, m8_User_16 ADMIN T1).
\set ON_ERROR_STOP on
BEGIN;
CREATE TEMP TABLE res (n serial, id text, label text, expected text, got text, ok boolean);

CREATE FUNCTION pg_temp.t(p_id text, p_label text, p_sql text, p_expect text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_got text; v_ok boolean;
BEGIN
  BEGIN
    EXECUTE p_sql;
    RAISE EXCEPTION 'm8 revertir' USING ERRCODE = 'M8001';
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = 'M8001' THEN v_got := 'PASS'; ELSE v_got := 'FAIL[' || SQLSTATE || '] ' || left(replace(SQLERRM, E'\n', ' '), 90); END IF;
  END;
  v_ok := (p_expect = 'PASS' AND v_got = 'PASS') OR (p_expect = 'FAIL' AND v_got LIKE 'FAIL%');
  INSERT INTO res (id, label, expected, got, ok) VALUES (p_id, p_label, p_expect, v_got, v_ok);
END $f$;

-- INSERT de un evento del libro con parámetros explícitos (NULL = ausente).
CREATE FUNCTION pg_temp.ev(p_action text, p_actor text, p_actoruser text, p_user text, p_proof text, p_reason text,
  p_text text, p_seq int, p_channel text DEFAULT 'EMAIL', p_idtype text DEFAULT 'EMAIL', p_contact text DEFAULT 'm8c1',
  p_ident text DEFAULT 'm8i1', p_tenant text DEFAULT 'm8_Tenant_0', p_rk text DEFAULT NULL, p_hash text DEFAULT NULL,
  p_src text DEFAULT 'M8_TEST') RETURNS text LANGUAGE sql AS $f$
SELECT format($i$INSERT INTO "CommercialConsentEvent"(id,"tenantId","contactId","identityId","identityType",channel,purpose,action,"actorType","actorUserId","userId","subjectProof","reasonCode","sourceChannel","textVersionId","requestKey","payloadHash","streamSeq")
 VALUES (%L,%L,%L,%L,%L::"ContactIdentityType",%L::"ConsentChannel",'MARKETING_EMAIL',%L::"ConsentAction",%L::"ConsentActorType",%L,%L,%L,%L,%L,%L,%L,%L,%s);$i$,
 'm8ev' || p_seq || clock_timestamp()::text, p_tenant, p_contact, p_ident, p_idtype, p_channel, p_action, p_actor, p_actoruser, p_user, p_proof,
 p_reason, p_src, p_text, coalesce(p_rk, 'm8-req-' || p_seq || '-' || clock_timestamp()::text), coalesce(p_hash, repeat('a', 64)), p_seq);
$f$;

-- ===== Fixtures (deben existir; si fallan, el script aborta) =====
INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust","updatedAt") VALUES ('m8c1','m8_Tenant_0','Ana Ficticia','CAPTURED',now());
INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","primaryKey","isPrimary","updatedAt")
 VALUES ('m8i1','m8_Tenant_0','m8c1','EMAIL','ana@m8-test.invalid','ana@m8-test.invalid','EMAIL',true,now());
INSERT INTO "ConsentTextVersion"(id,"tenantId",channel,purpose,version,text,"contentHash")
 VALUES ('m8t1','m8_Tenant_0','EMAIL','MARKETING_EMAIL',1,'Texto M8',encode(sha256(convert_to('Texto M8','UTF8')),'hex'));

-- ===== Contact / ContactIdentity / ContactInteraction (M2) =====
SELECT pg_temp.t('DB-1.01','email activo sin emailUniqueKey',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','EMAIL','b@m8-test.invalid',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.02','emailUniqueKey distinto de valueNormalized',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','EMAIL','b@m8-test.invalid','otro@m8-test.invalid',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.03','emailUniqueKey en un teléfono',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','PHONE','+5491112345678','+5491112345678',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.04','dos identidades primarias activas del mismo tipo',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","primaryKey","isPrimary","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','EMAIL','c@m8-test.invalid','c@m8-test.invalid','EMAIL',true,now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.05','verifiedAt sin verifiedVia',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","verifiedAt","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','EMAIL','d@m8-test.invalid','d@m8-test.invalid',now(),now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.06','verifiedVia en un teléfono',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","verifiedAt","verifiedVia","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','PHONE','+5491112345678',now(),'ACCOUNT_EMAIL',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.07','teléfono sin +',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','PHONE','5491112345678',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.08','email con mayúsculas',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","updatedAt") VALUES ('x1','m8_Tenant_0','m8c1','EMAIL','Mayus@m8-test.invalid','Mayus@m8-test.invalid',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.09','birthDate anterior a 1900',$q$INSERT INTO "Contact"(id,"tenantId","birthDate","birthDateTrust","updatedAt") VALUES ('x1','m8_Tenant_0','1899-12-31','CAPTURED',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.10','fullName vacío',$q$INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust","updatedAt") VALUES ('x1','m8_Tenant_0','  ','CAPTURED',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.11','fullName de 201 caracteres',$q$INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust","updatedAt") VALUES ('x1','m8_Tenant_0',repeat('a',201),'CAPTURED',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.12','dato sin nivel de confianza',$q$INSERT INTO "Contact"(id,"tenantId",city,"updatedAt") VALUES ('x1','m8_Tenant_0','Rosario',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.13','linkedUserId sin linkedAt/linkMethod',$q$INSERT INTO "Contact"(id,"tenantId","linkedUserId","updatedAt") VALUES ('x1','m8_Tenant_0','m8_User_18',now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.14','contacto anonimizado con datos',$q$INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust","anonymizedAt","updatedAt") VALUES ('x1','m8_Tenant_0','Ana','CAPTURED',now(),now())$q$,'FAIL');
SELECT pg_temp.t('DB-1.15','requestKey de 7 caracteres',$q$INSERT INTO "ContactInteraction"(id,"tenantId","contactId",kind,"sourceChannel",outcome,"requestKey") VALUES ('x1','m8_Tenant_0','m8c1','CAPTURE','WEB','CREATED','1234567')$q$,'FAIL');
SELECT pg_temp.t('DB-1.16','kind en minúsculas',$q$INSERT INTO "ContactInteraction"(id,"tenantId","contactId",kind,"sourceChannel",outcome,"requestKey") VALUES ('x1','m8_Tenant_0','m8c1','capture','WEB','CREATED','12345678')$q$,'FAIL');
SELECT pg_temp.t('DB-1.17','interacción válida',$q$INSERT INTO "ContactInteraction"(id,"tenantId","contactId",kind,"sourceChannel",outcome,"requestKey") VALUES ('x1','m8_Tenant_0','m8c1','CAPTURE','WEB','CREATED','12345678')$q$,'PASS');
SELECT pg_temp.t('DB-1.18','mismo teléfono en dos contactos del mismo tenant',$q$INSERT INTO "Contact"(id,"tenantId","updatedAt") VALUES ('y1','m8_Tenant_0',now()),('y2','m8_Tenant_0',now()); INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","updatedAt") VALUES ('p1','m8_Tenant_0','y1','PHONE','+5491112345678',now()),('p2','m8_Tenant_0','y2','PHONE','+5491112345678',now())$q$,'PASS');
SELECT pg_temp.t('DB-1.19','mismo email en dos tenants',$q$INSERT INTO "Contact"(id,"tenantId","updatedAt") VALUES ('y1','m8_Tenant_1',now()); INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","updatedAt") VALUES ('p1','m8_Tenant_1','y1','EMAIL','ana@m8-test.invalid','ana@m8-test.invalid',now())$q$,'PASS');
SELECT pg_temp.t('DB-1.20','mismo email activo en el mismo tenant (único)',$q$INSERT INTO "Contact"(id,"tenantId","updatedAt") VALUES ('y1','m8_Tenant_0',now()); INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","updatedAt") VALUES ('p1','m8_Tenant_0','y1','EMAIL','ana@m8-test.invalid','ana@m8-test.invalid',now())$q$,'FAIL');
SELECT pg_temp.t('DB-2.01','FK compuesta: identidad con tenant distinto del contacto',$q$INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","updatedAt") VALUES ('x1','m8_Tenant_1','m8c1','PHONE','+5491199999999',now())$q$,'FAIL');
SELECT pg_temp.t('DB-2.02','Restrict: borrar contacto con identidades',$q$DELETE FROM "Contact" WHERE id='m8c1'$q$,'FAIL');

-- ===== Libro de consentimientos (M2.1) =====
SELECT pg_temp.t('DB-4.01','GRANTED con actor ADMIN',pg_temp.ev('GRANTED','ADMIN','m8_User_0',NULL,'DOUBLE_OPT_IN',NULL,'m8t1',1),'FAIL');
SELECT pg_temp.t('DB-4.02','GRANTED sin prueba del titular',pg_temp.ev('GRANTED','SUBJECT',NULL,NULL,NULL,NULL,'m8t1',1),'FAIL');
SELECT pg_temp.t('DB-4.03','prueba en un evento que no es GRANTED',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,'DOUBLE_OPT_IN',NULL,NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.04','canal EMAIL con identidad de teléfono',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1,'EMAIL','PHONE'),'FAIL');
SELECT pg_temp.t('DB-4.05','REQUESTED sin versión de texto',pg_temp.ev('REQUESTED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.06','REVOKED con versión de texto',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,'m8t1',1),'FAIL');
SELECT pg_temp.t('DB-4.07','SUPPRESSED sin motivo',pg_temp.ev('SUPPRESSED','ADMIN','m8_User_0',NULL,NULL,NULL,NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.08','SUPPRESSION_LIFTED por el titular',pg_temp.ev('SUPPRESSION_LIFTED','SUBJECT',NULL,NULL,NULL,'X_REASON',NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.09','REVOKED por SYSTEM',pg_temp.ev('REVOKED','SYSTEM',NULL,NULL,NULL,NULL,NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.10','SYSTEM con actorUserId',pg_temp.ev('SUPPRESSED','SYSTEM','m8_User_0',NULL,NULL,'BOUNCE',NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.11','requestKey de 7 caracteres',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1,p_rk=>'1234567'),'FAIL');
SELECT pg_temp.t('DB-4.12','payloadHash no hexadecimal de 64',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1,p_hash=>'zz'),'FAIL');
SELECT pg_temp.t('DB-4.13','streamSeq = 0',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,0),'FAIL');
SELECT pg_temp.t('DB-4.14','actor ADMIN que no es ADMIN del tenant (USER)',pg_temp.ev('SUPPRESSED','ADMIN','m8_User_18',NULL,NULL,'ABUSE',NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.15','userId de otro tenant',pg_temp.ev('REVOKED','SUBJECT',NULL,'m8_User_16',NULL,NULL,NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.16','ACCOUNT_SESSION con cuenta SCANNER',pg_temp.ev('GRANTED','SUBJECT','m8_User_15','m8_User_15','ACCOUNT_SESSION',NULL,'m8t1',1),'FAIL');
SELECT pg_temp.t('DB-4.17','ACCOUNT_SESSION con userId distinto de actorUserId',pg_temp.ev('GRANTED','SUBJECT','m8_User_18','m8_User_0','ACCOUNT_SESSION',NULL,'m8t1',1),'FAIL');
SELECT pg_temp.t('DB-4.18','GRANTED válido (titular, doble opt-in, sin usuario)',pg_temp.ev('GRANTED','SUBJECT',NULL,NULL,'DOUBLE_OPT_IN',NULL,'m8t1',1),'PASS');
SELECT pg_temp.t('DB-4.19','GRANTED válido con cuenta (ACCOUNT_SESSION)',pg_temp.ev('GRANTED','SUBJECT','m8_User_18','m8_User_18','ACCOUNT_SESSION',NULL,'m8t1',1),'PASS');
SELECT pg_temp.t('DB-4.20','streamSeq repetido en el mismo flujo',pg_temp.ev('GRANTED','SUBJECT',NULL,NULL,'DOUBLE_OPT_IN',NULL,'m8t1',1)||pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1),'FAIL');
SELECT pg_temp.t('DB-4.21','GRANTED con supresión en vigor',pg_temp.ev('SUPPRESSED','ADMIN','m8_User_0',NULL,NULL,'ABUSE',NULL,1)||pg_temp.ev('GRANTED','SUBJECT',NULL,NULL,'DOUBLE_OPT_IN',NULL,'m8t1',2),'FAIL');
SELECT pg_temp.t('DB-4.22','GRANTED tras SUPPRESSION_LIFTED',pg_temp.ev('SUPPRESSED','ADMIN','m8_User_0',NULL,NULL,'ABUSE',NULL,1)||pg_temp.ev('SUPPRESSION_LIFTED','ADMIN','m8_User_0',NULL,NULL,'REVIEWED',NULL,2)||pg_temp.ev('GRANTED','SUBJECT',NULL,NULL,'DOUBLE_OPT_IN',NULL,'m8t1',3),'PASS');
SELECT pg_temp.t('DB-10.01','H-12: REVOKED del titular SIN usuario (SUBJECT, UNSUBSCRIBE_TOKEN) aceptado por CHECK y trigger',pg_temp.ev('GRANTED','SUBJECT',NULL,NULL,'DOUBLE_OPT_IN',NULL,'m8t1',1)||pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,2,p_src=>'UNSUBSCRIBE_TOKEN'),'PASS');
SELECT pg_temp.t('DB-4.23','append-only: UPDATE del libro',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1)||$q$UPDATE "CommercialConsentEvent" SET "reasonCode"='CAMBIADO' WHERE "contactId"='m8c1'$q$,'FAIL');
SELECT pg_temp.t('DB-4.24','append-only: DELETE del libro',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1)||$q$DELETE FROM "CommercialConsentEvent" WHERE "contactId"='m8c1'$q$,'FAIL');
SELECT pg_temp.t('DB-4.25','anonimización permitida (anonymizedAt + userId/actorUserId a NULL)',pg_temp.ev('GRANTED','SUBJECT','m8_User_18','m8_User_18','ACCOUNT_SESSION',NULL,'m8t1',1)||$q$UPDATE "CommercialConsentEvent" SET "anonymizedAt"=now(),"userId"=NULL,"actorUserId"=NULL WHERE "contactId"='m8c1'$q$,'PASS');
SELECT pg_temp.t('DB-4.26','anonimización irreversible',pg_temp.ev('GRANTED','SUBJECT','m8_User_18','m8_User_18','ACCOUNT_SESSION',NULL,'m8t1',1)||$q$UPDATE "CommercialConsentEvent" SET "anonymizedAt"=now(),"userId"=NULL,"actorUserId"=NULL WHERE "contactId"='m8c1'; UPDATE "CommercialConsentEvent" SET "anonymizedAt"=NULL WHERE "contactId"='m8c1'$q$,'FAIL');
SELECT pg_temp.t('DB-4.27','FK: evento con tenant distinto del contacto',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1,p_tenant=>'m8_Tenant_1'),'FAIL');
SELECT pg_temp.t('DB-4.28','Restrict: borrar identidad con eventos',pg_temp.ev('REVOKED','SUBJECT',NULL,NULL,NULL,NULL,NULL,1)||$q$DELETE FROM "ContactIdentity" WHERE "contactId"='m8c1'$q$,'FAIL');
SELECT pg_temp.t('DB-5.01','ConsentTextVersion inmutable: UPDATE',$q$UPDATE "ConsentTextVersion" SET text='otro' WHERE id='m8t1'$q$,'FAIL');
SELECT pg_temp.t('DB-5.02','ConsentTextVersion inmutable: DELETE',$q$DELETE FROM "ConsentTextVersion" WHERE id='m8t1'$q$,'FAIL');
SELECT pg_temp.t('DB-5.03','ConsentTextVersion con hash incorrecto',$q$INSERT INTO "ConsentTextVersion"(id,"tenantId",channel,purpose,version,text,"contentHash") VALUES ('m8t9','m8_Tenant_0','EMAIL','MARKETING_EMAIL',9,'Texto','00')$q$,'FAIL');

-- ===== Segmentos (M4) =====
SELECT pg_temp.t('DB-7.01','segmento con nombre vacío',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0',' ','x','{}','ADMIN',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.02','filtersVersion = 0',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey","filtersVersion",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','a',0,'{}','ADMIN',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.03','filters que no es un objeto JSON',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','a','[]','ADMIN',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.04','createdByRole fuera de ADMIN/MARKETING',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','a','{}','USER',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.05','activo sin activeNameKey',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','{}','ADMIN',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.06','nombre activo duplicado en el tenant',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','a','{}','ADMIN',now()),('s2','m8_Tenant_0','A','a','{}','ADMIN',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.07','mismo nombre en otro tenant',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','a','{}','ADMIN',now()),('s2','m8_Tenant_1','A','a','{}','ADMIN',now())$q$,'PASS');
SELECT pg_temp.t('DB-7.08','creador de otro tenant (trigger)',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","createdByUserId","updatedAt") VALUES ('s1','m8_Tenant_0','A','a','{}','ADMIN','m8_User_16',now())$q$,'FAIL');
SELECT pg_temp.t('DB-7.09','tenantId inmutable',$q$INSERT INTO "MarketingSegment"(id,"tenantId",name,"activeNameKey",filters,"createdByRole","updatedAt") VALUES ('s1','m8_Tenant_0','A','a','{}','ADMIN',now()); UPDATE "MarketingSegment" SET "tenantId"='m8_Tenant_1' WHERE id='s1'$q$,'FAIL');

-- ===== Resultado =====
SELECT id, ok, expected, got, label FROM res ORDER BY n;
SELECT 'TOTAL', count(*) AS casos, count(*) FILTER (WHERE ok) AS pass, count(*) FILTER (WHERE NOT ok) AS fail FROM res;
ROLLBACK;
