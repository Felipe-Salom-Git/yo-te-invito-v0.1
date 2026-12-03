-- M8-S4 — volumen FICTICIO para H-17/H-18 en la base yti_m8_test_perf (migrada con las 124 migraciones, vacía).
-- Se siembra con session_replication_role=replica (sin FK ni triggers de usuario; los CHECK siguen vigentes) SOLO para medir planes de conteos por fecha.
-- Tenants: perf-a (80 %) y perf-b (20 %). Fechas repartidas en los últimos ~400 días.
\set ON_ERROR_STOP on
SET session_replication_role = replica;
\timing on
INSERT INTO "Tenant"(id,name,"updatedAt") VALUES ('perf-a','Perf A',now()),('perf-b','Perf B',now()) ON CONFLICT DO NOTHING;
INSERT INTO "ConsentTextVersion"(id,"tenantId",channel,purpose,version,text,"contentHash")
SELECT 'perf-text-'||t,t,'EMAIL','COMMERCIAL_PROMOTIONS',1,'Texto perf',encode(sha256(convert_to('Texto perf','UTF8')),'hex') FROM (VALUES ('perf-a'),('perf-b')) v(t) ON CONFLICT DO NOTHING;

-- 20.000 contactos + identidad de email + interacción de captura
INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust",city,"cityTrust","birthDate","birthDateTrust","createdAt","updatedAt")
SELECT 'pc'||g, CASE WHEN g%5=0 THEN 'perf-b' ELSE 'perf-a' END, 'Perf Contacto '||g, 'CAPTURED',
  (ARRAY['Rosario','Córdoba','Mendoza','Salta','Buenos Aires','Tucumán'])[1+g%6], 'CAPTURED',
  date '1960-01-01' + (g*37 % 17000), 'SUBJECT_DECLARED', now() - ((g::bigint*7919 % 400)||' days')::interval - ((g%86400)||' seconds')::interval, now()
FROM generate_series(1,20000) g;
INSERT INTO "ContactIdentity"(id,"tenantId","contactId",type,"valueNormalized","emailUniqueKey","primaryKey","isPrimary","updatedAt")
SELECT 'pi'||g, c."tenantId", c.id, 'EMAIL', 'perf'||g||'@m8-test.invalid','perf'||g||'@m8-test.invalid','EMAIL',true,now() FROM generate_series(1,20000) g JOIN "Contact" c ON c.id='pc'||g;
INSERT INTO "ContactInteraction"(id,"tenantId","contactId",kind,"sourceChannel",outcome,"requestKey","declaredSource","occurredAt")
SELECT 'px'||g, c."tenantId", c.id, 'MARKETING_IMPORT_CAPTURE','MARKETING_IMPORT','CREATED','perfreq-'||g,'IN_PERSON', c."createdAt" FROM generate_series(1,20000) g JOIN "Contact" c ON c.id='pc'||g;

-- Libro: GRANTED para todos (seq 1) y REVOKED para el 15 % (seq 2), fechas repartidas
INSERT INTO "CommercialConsentEvent"(id,"tenantId","contactId","identityId","identityType",channel,purpose,action,"actorType","subjectProof","sourceChannel","textVersionId","requestKey","payloadHash","streamSeq","occurredAt")
SELECT 'pe1_'||g, c."tenantId", c.id, 'pi'||g, 'EMAIL','EMAIL','COMMERCIAL_PROMOTIONS','GRANTED','SUBJECT','DOUBLE_OPT_IN','DOI_CONFIRM','perf-text-'||c."tenantId",'perfev1-'||g,repeat('d',64),1, c."createdAt"+interval '1 hour'
FROM generate_series(1,20000) g JOIN "Contact" c ON c.id='pc'||g;
INSERT INTO "CommercialConsentEvent"(id,"tenantId","contactId","identityId","identityType",channel,purpose,action,"actorType","sourceChannel","requestKey","payloadHash","streamSeq","occurredAt")
SELECT 'pe2_'||g, c."tenantId", c.id, 'pi'||g, 'EMAIL','EMAIL','COMMERCIAL_PROMOTIONS','REVOKED','SUBJECT','UNSUBSCRIBE_TOKEN','perfev2-'||g,repeat('e',64),2, c."createdAt"+interval '2 days'
FROM generate_series(1,20000) g JOIN "Contact" c ON c.id='pc'||g WHERE g%7=0;
-- más eventos históricos de volumen (re-solicitudes) para llegar a ~100.000 filas del libro
INSERT INTO "CommercialConsentEvent"(id,"tenantId","contactId","identityId","identityType",channel,purpose,action,"actorType","sourceChannel","textVersionId","requestKey","payloadHash","streamSeq","occurredAt")
SELECT 'pe3_'||g||'_'||k, c."tenantId", c.id, 'pi'||g, 'EMAIL','EMAIL','COMMERCIAL_PROMOTIONS','REQUESTED','SUBJECT','DOI_REQUEST','perf-text-'||c."tenantId",'perfev3-'||g||'-'||k,repeat('f',64),2+k, c."createdAt"-(k||' hours')::interval
FROM generate_series(1,20000) g JOIN "Contact" c ON c.id='pc'||g CROSS JOIN generate_series(1,3) k WHERE g%7<>0;

-- Tablas de actividad (H-18): 100k favoritos, 100k reclamos de descuento, 50k de cupón, 100k eventos esperados, 50k valoraciones
INSERT INTO "UserFavorite"(id,"tenantId","userId","entityType","entityId",category,"providerType","providerId","createdAt","updatedAt")
SELECT 'pf'||g, CASE WHEN g%5=0 THEN 'perf-b' ELSE 'perf-a' END, 'pu'||(g%20000), 'event','pev'||g,'MUSIC','producer','ppr'||(g%50), now()-((g::bigint*104729 % 400)||' days')::interval - ((g%86400)||' seconds')::interval, now() FROM generate_series(1,100000) g;
INSERT INTO "GastroDiscountClaim"(id,"tenantId","discountId","userId",email,"qrToken","accessToken","shortCode","createdAt")
SELECT 'pg'||g, CASE WHEN g%5=0 THEN 'perf-b' ELSE 'perf-a' END, 'pd'||(g%200), 'pu'||(g%20000),'c'||g||'@m8-test.invalid','pqr'||g,'pat'||g,'psc'||g, now()-((g::bigint*130363 % 400)||' days')::interval FROM generate_series(1,100000) g;
INSERT INTO "ActivityCouponClaim"(id,"tenantId","couponId","userId",email,"qrToken","accessToken","shortCode","createdAt")
SELECT 'pa'||g, CASE WHEN g%5=0 THEN 'perf-b' ELSE 'perf-a' END, 'pcp'||(g%100), 'pu'||(g%20000),'a'||g||'@m8-test.invalid','paqr'||g,'paat'||g,'pasc'||g, now()-((g::bigint*15731 % 400)||' days')::interval FROM generate_series(1,50000) g;
INSERT INTO "UserExpectedEvent"(id,"tenantId","userId","eventId","createdAt","updatedAt")
SELECT 'ps'||g, CASE WHEN g%5=0 THEN 'perf-b' ELSE 'perf-a' END, 'pu'||(g%20000),'pev'||g, now()-((g::bigint*7001 % 400)||' days')::interval, now() FROM generate_series(1,100000) g;
INSERT INTO "Review"(id,"tenantId","eventId","userId",score,"createdAt")
SELECT 'pr'||g, CASE WHEN g%5=0 THEN 'perf-b' ELSE 'perf-a' END, 'pev'||g,'pu'||(g%20000),1+g%5, now()-((g::bigint*9931 % 400)||' days')::interval FROM generate_series(1,50000) g;
ANALYZE;
SELECT 'Contact',count(*) FROM "Contact" UNION ALL SELECT 'CommercialConsentEvent',count(*) FROM "CommercialConsentEvent" UNION ALL SELECT 'UserFavorite',count(*) FROM "UserFavorite" UNION ALL SELECT 'GastroDiscountClaim',count(*) FROM "GastroDiscountClaim" UNION ALL SELECT 'ActivityCouponClaim',count(*) FROM "ActivityCouponClaim" UNION ALL SELECT 'UserExpectedEvent',count(*) FROM "UserExpectedEvent" UNION ALL SELECT 'Review',count(*) FROM "Review";
