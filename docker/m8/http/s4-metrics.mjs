// M8-S4 — auditoría de exactitud de las métricas M7 contra SQL independiente (PostgreSQL real), zona horaria, privacidad y límites.
import { http, login, check, finish, q1, sql, lit } from './lib.mjs';

const T = 'tenant-demo';
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const adminB = (await login('admin.b@m8-test.invalid')).token;
const get = (cat, qs = 'preset=30d', token = sA) => http('GET', `/marketing/analytics/${cat}?${qs}`, { token, raw: true });
const j = (r) => JSON.parse(r.text);
const n = (q) => Number(q1(q));
const BA = `AT TIME ZONE 'America/Argentina/Buenos_Aires'`;

// ---- datos de frontera: un contacto creado a las 23:30 del 1-dic en Buenos Aires (= 02:30 UTC del 2-dic)
sql(`INSERT INTO "Contact"(id,"tenantId","fullName","fullNameTrust","createdAt","updatedAt") VALUES ('m8met_tz','${T}','Frontera horaria','CAPTURED','2026-12-02 02:30:00','2026-12-02 02:30:00') ON CONFLICT DO NOTHING`);
const r12 = await get('contacts', 'from=2026-11-25&to=2026-12-03');
const ser = j(r12).data.events.newContactsSeries.value;
const bucket = (d) => ser.find((x) => x.bucket === d)?.count ?? 0;
const sqlDay = (d) => n(`SELECT count(*) FROM "Contact" WHERE "tenantId"='${T}' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL AND ("createdAt" AT TIME ZONE 'UTC' ${BA})::date = '${d}'`);
check('MET-3.tz', 'zona horaria: el contacto de las 23:30 BA cae en el 1-dic (no en el 2-dic UTC) y la serie coincide con SQL día a día', ser.every((x) => x.count === sqlDay(x.bucket)) && bucket('2026-12-01') >= 1, `serie ${ser.map((x) => x.bucket.slice(5) + ':' + x.count).join(' ')}`);
const incl = j(await get('contacts', 'from=2026-12-01&to=2026-12-01')).data.events.newContacts.current;
check('MET-3.inclusivo', 'rango de un solo día (límites inclusivos) = SQL', incl === sqlDay('2026-12-01'), `api ${incl} sql ${sqlDay('2026-12-01')}`);

// ---- contactos
const c = j(await get('contacts', 'preset=12m')).data;
check('MET-1.total', 'contactos: total = SQL (vivos del tenant)', c.stock.total === n(`SELECT count(*) FROM "Contact" WHERE "tenantId"='${T}' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL`), `api ${c.stock.total}`);
check('MET-1.cuenta', 'con cuenta vinculada = SQL', c.stock.registered === n(`SELECT count(*) FROM "Contact" WHERE "tenantId"='${T}' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL AND "linkedUserId" IS NOT NULL`), `api ${c.stock.registered}`);
check('MET-1.externos', 'externos = SQL (sin cuenta con captura externa)', c.stock.external.value === n(`SELECT count(*) FROM "Contact" c WHERE c."tenantId"='${T}' AND c."deletedAt" IS NULL AND c."anonymizedAt" IS NULL AND c."linkedUserId" IS NULL AND EXISTS (SELECT 1 FROM "ContactInteraction" i WHERE i."contactId"=c.id AND i."sourceChannel" IN ('MARKETING_MANUAL','MARKETING_IMPORT','PUBLIC_SIGNUP'))`), `api ${c.stock.external.value}`);
check('MET-1.nocalculable', 'con > 5.000 contactos «por fuente» es NO CALCULABLE (nunca una cifra parcial ni cero)', c.stock.bySource.status === 'NOT_COMPUTABLE' && c.stock.bySource.reason === 'CANDIDATE_LIMIT_EXCEEDED', JSON.stringify(c.stock.bySource).slice(0, 100));
check('MET-1.nuevos', 'contactos nuevos del período (12 m) = SQL', c.events.newContacts.current === n(`SELECT count(*) FROM "Contact" WHERE "tenantId"='${T}' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL AND ("createdAt" ${BA})::date >= (now() ${BA})::date - 364`), `api ${c.events.newContacts.current}`);

// ---- demografía
const d = j(await get('demographics', 'preset=12m')).data;
const sum = d.ageRanges.value.buckets.reduce((a, b) => a + b.count, 0) + d.ageRanges.value.smallGroups + d.ageRanges.value.unknown;
check('MET-2.suma', 'demografía: rangos visibles + grupos pequeños + sin dato = total', sum === d.total, `suma ${sum} total ${d.total}`);
check('MET-2.k', 'ningún grupo visible tiene menos de 5 personas (k=5)', d.ageRanges.value.buckets.filter((b) => b.count > 0).every((b) => b.count >= 5) && d.cities.value.buckets.every((b) => b.count >= 5), JSON.stringify(d.cities.value.buckets));
const rosario = n(`SELECT count(*) FROM "Contact" WHERE "tenantId"='${T}' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL AND lower(btrim(city))='rosario'`);
check('MET-2.ciudad', 'ciudad normalizada (Rosario/rosario/ROSARIO) = SQL', (d.cities.value.buckets.find((b) => b.key === 'rosario')?.count ?? 0) === rosario || rosario < 5, `api ${JSON.stringify(d.cities.value.buckets)} sql ${rosario}`);
const edad = n(`SELECT count(*) FROM "Contact" WHERE "tenantId"='${T}' AND "deletedAt" IS NULL AND "anonymizedAt" IS NULL AND "birthDate" IS NOT NULL AND "birthDate" <= current_date - interval '18 years'`);
check('MET-2.edades', 'contactos con fecha de nacimiento y 18+ = suma de rangos visibles + grupos pequeños', d.ageRanges.value.buckets.reduce((a, b) => a + b.count, 0) + d.ageRanges.value.smallGroups === edad, `api ${d.ageRanges.value.buckets.reduce((a, b) => a + b.count, 0) + d.ageRanges.value.smallGroups} sql ${edad}`);

// ---- consentimientos (estado = último evento del flujo EMAIL por contacto)
const cons = j(await get('consents', 'preset=12m')).data;
const last = `SELECT DISTINCT ON ("contactId") "contactId", action::text a FROM "CommercialConsentEvent" WHERE "tenantId"='${T}' AND channel='EMAIL' ORDER BY "contactId", "streamSeq" DESC`;
const stk = (a) => n(`SELECT count(*) FROM (${last}) l JOIN "Contact" c ON c.id=l."contactId" AND c."deletedAt" IS NULL AND c."anonymizedAt" IS NULL WHERE l.a='${a}'`);
check('MET-4.granted', 'consentimientos vigentes (último evento GRANTED) = SQL', cons.stock.granted.value === stk('GRANTED'), `api ${cons.stock.granted.value} sql ${stk('GRANTED')}`);
check('MET-4.revoked', 'revocados = SQL', cons.stock.revoked.value === stk('REVOKED'), `api ${cons.stock.revoked.value} sql ${stk('REVOKED')}`);
const ev = (a) => n(`SELECT count(*) FROM "CommercialConsentEvent" WHERE "tenantId"='${T}' AND channel='EMAIL' AND action::text='${a}' AND ("occurredAt" ${BA})::date >= (now() ${BA})::date - 364`);
check('MET-4.eventos', 'eventos del período (otorgamientos, revocaciones, supresiones, solicitudes) = libro', cons.events.value.granted.current === ev('GRANTED') && cons.events.value.revoked.current === ev('REVOKED') && cons.events.value.suppressed.current === ev('SUPPRESSED') && cons.events.value.requested.current === ev('REQUESTED'), `api G${cons.events.value.granted.current}/R${cons.events.value.revoked.current}/S${cons.events.value.suppressed.current}/Q${cons.events.value.requested.current}`);
const doi = n(`SELECT count(*) FROM "CommercialConsentEvent" WHERE "tenantId"='${T}' AND channel='EMAIL' AND action::text='GRANTED' AND "sourceChannel"='DOI_CONFIRM' AND ("occurredAt" ${BA})::date >= (now() ${BA})::date - 364`);
check('MET-4.doi', 'doble opt-in confirmado = otorgamientos con origen DOI_CONFIRM', cons.events.value.doubleOptInConfirmed.current === doi, `api ${cons.events.value.doubleOptInConfirmed.current} sql ${doi}`);

// ---- campañas (cohorte por fecha de creación) y diferencia destinatarios vs intentos
const cm = j(await get('campaigns', 'preset=12m')).data;
const ct = n(`SELECT count(*) FROM "MarketingCampaign" WHERE "tenantId"='${T}' AND ("createdAt" ${BA})::date >= (now() ${BA})::date - 364`);
check('MET-5.total', 'campañas creadas en el período = SQL', cm.campaigns.value.total.current === ct, `api ${cm.campaigns.value.total.current} sql ${ct}`);
const bigId = q1(`SELECT id FROM "MarketingCampaign" WHERE "tenantId"='${T}' AND name LIKE 'S4 %' ORDER BY "createdAt" LIMIT 1`);
if (bigId) {
  const mt = (await http('GET', `/marketing/campaigns/${bigId}/metrics`, { token: sA })).json;
  const rec = n(`SELECT count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"='${bigId}'`);
  const retries = n(`SELECT coalesce(sum(greatest(attempts-1,0)),0) FROM "MarketingCampaignRecipient" WHERE "campaignId"='${bigId}'`);
  const sent = n(`SELECT count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"='${bigId}' AND status::text='SENT'`);
  const att = n(`SELECT coalesce(sum(attempts),0) FROM "MarketingCampaignRecipient" WHERE "campaignId"='${bigId}'`);
  check('MET-5.destinatarios', `métricas de campaña = SQL: destinatarios ${rec}, aceptados SMTP ${sent}, reintentos ${retries}; los reintentos NO inflan los destinatarios (intentos ${att} > destinatarios)`, mt.expected === rec && mt.smtpAccepted === sent && mt.retries === retries && att > rec, JSON.stringify(mt).slice(0, 200));
}
const camps = cm.campaigns.value;
check('MET-5.estados', 'suma por estado = total de campañas', camps.byStatus.reduce((a, b) => a + b.count, 0) === camps.total.current, '');

// ---- actividad (datos sembrados por SQL con el tenant)
sql(`INSERT INTO "UserFavorite"(id,"tenantId","userId","entityType","entityId",category,"providerType","providerId","createdAt","updatedAt") VALUES ('m8fav1','${T}','m8u_userA','event','x1','MUSIC','producer','p1',now() - interval '2 days',now()),('m8fav2','${T}','m8u_userA','event','x2','MUSIC','producer','p1',now() - interval '40 days',now()),('m8fav3','m8-tenant-b','m8u_userB','event','x3','MUSIC','producer','p1',now() - interval '2 days',now()) ON CONFLICT DO NOTHING`);
const act = j(await get('activity', 'preset=30d')).data;
const favSql = n(`SELECT count(*) FROM "UserFavorite" WHERE "tenantId"='${T}' AND ("createdAt" ${BA})::date >= (now() ${BA})::date - 29`);
check('MET-6.favoritos', 'favoritos del período = SQL y no incluye al otro tenant', act.favorites.value.total.current === favSql && favSql >= 1, `api ${act.favorites.value.total.current} sql ${favSql}`);

// ---- privacidad, cabeceras, validaciones y límites
for (const cat of ['contacts', 'demographics', 'captation', 'consents', 'campaigns', 'activity']) {
  const r = await get(cat, 'preset=12m');
  const t = r.text;
  check(`MET-7.priv.${cat}`, `${cat}: sin emails, teléfonos, nombres de contactos ni importes; cabecera private/no-store`, r.status === 200 && !/@[a-z0-9-]+\.(invalid|com)/i.test(t) && !/\+54\d{8,}/.test(t) && !/"(amount|total_amount|price|importe)"/i.test(t) && /private/.test(r.headers.get('cache-control') ?? '') && /no-store/.test(r.headers.get('cache-control') ?? ''), `status ${r.status}`);
}
check('MET-8.rango', 'rango inverso, futuro, > 366 días y fecha inexistente ⇒ 400', (await Promise.all(['from=2026-12-03&to=2026-11-01', 'from=2026-12-01&to=2027-06-01', 'from=2025-01-01&to=2026-12-03', 'from=2026-02-30&to=2026-03-01'].map((q) => get('contacts', q)))).every((r) => r.status === 400), '');
check('MET-8.otro', 'el ADMIN del otro tenant no ve cifras del tenant demo (sus totales difieren)', (await get('contacts', 'preset=12m', adminB)).status === 200 && j(await get('contacts', 'preset=12m', adminB)).data.stock.total !== c.stock.total, '');
const codes = []; for (let i = 0; i < 70; i++) codes.push((await get('contacts', 'preset=7d')).status);
check('MET-8.limite', 'límite ANALYTICS_READ (60/min): se alcanza el 429 al excederlo', codes.includes(429) && codes.filter((x) => x === 200).length <= 62, `200=${codes.filter((x) => x === 200).length} 429=${codes.filter((x) => x === 429).length}`);
void lit;
process.exitCode = finish('S4-metrics', process.env.M8_OUT) ? 1 : 0;
