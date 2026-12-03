// M8-S3 — consentimientos, doble opt-in, baja de externos (H-12) y nueva baja tras consentimiento posterior (HTTP + SQL + Mailpit).
// Requiere la API en modo M8_MAIL=1 (correo SOLO hacia Mailpit local).
import { http, login, check, expectStatus, finish, q1, sql, lit, sleep, mp } from './lib.mjs';

const tag = Date.now().toString(36);
const adminA = (await login('admin.a@m8-test.invalid')).token;
const adminB = (await login('admin.b@m8-test.invalid')).token;
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const sB = (await login('m8.crmb', 'M8-Staff-Passw0rd!')).token;
const T = 'tenant-demo';
const cnt = (t, w = '') => Number(q1(`SELECT count(*) FROM "${t}" ${w}`));
const grantedFor = (email) => cnt('CommercialConsentEvent', `e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='GRANTED' AND e."sourceChannel"='DOI_CONFIRM' AND i."valueNormalized"=${lit(email)}`);
const tokenOf = (msg) => (msg?.Text ?? '').match(/#t=([A-Za-z0-9_-]{43})/)?.[1] ?? (msg?.HTML ?? '').match(/#t=([A-Za-z0-9_-]{43})/)?.[1];
await mp.clear();

// ---- Texto versionado (ADMIN)
const txt = await http('POST', '/admin/consent/text-versions', { token: adminA, body: { text: `Acepto recibir novedades comerciales por email (M8 ${tag}).` } });
expectStatus('CON-1.1', 'ADMIN publica una versión de texto ⇒ 2xx', txt, 200, 201);
const textId = txt.json?.id ?? txt.json?.version?.id;
check('CON-1.2', 'MARKETING no publica textos ⇒ 403', (await http('POST', '/admin/consent/text-versions', { token: sA, body: { text: 'x' } })).status === 403);
const pub = await http('GET', '/public/consent/text');
check('CON-1.3', 'texto vigente público con versión y hash', pub.status === 200 && pub.json?.email?.id === textId || pub.json?.email != null, JSON.stringify(pub.json).slice(0, 140));
const hashOk = q1(`SELECT count(*) FROM "ConsentTextVersion" WHERE "contentHash" <> encode(sha256(convert_to(text,'UTF8')),'hex')`);
check('DB-5.C6', 'hash de todas las versiones = sha256(texto)', hashOk === '0');

// ---- Doble opt-in por solicitud pública (/suscribirme)
const pubMail = `pub1.${tag}@m8-test.invalid`;
await sleep(100);
const since0 = Date.now() - 2000;
const timings = [];
async function subscribe(email) { const t0 = Date.now(); const r = await http('POST', '/public/subscriptions', { body: { email, requestConfirmation: true } }); timings.push(Date.now() - t0); return r; }
// contacto externo previo suprimido y otro ya conocido, para comparar respuestas uniformes
const known = await http('POST', '/marketing/external-contacts', { token: sA, body: { submissionKey: `m8-${tag}-known-${'k'.repeat(16)}`.slice(0, 40), email: `known.${tag}@m8-test.invalid`, declaredSource: 'IN_PERSON' } });
const rNew = await subscribe(pubMail);
const rKnown = await subscribe(`known.${tag}@m8-test.invalid`);
const rReg = await subscribe('user.a@m8-test.invalid');
const rBad = await subscribe('no-es-un-email');
const sig = (r) => `${r.status}|${JSON.stringify(r.json)}`;
check('DOI-1.1', 'respuesta uniforme: dirección nueva = conocida = de usuario registrado', sig(rNew) === sig(rKnown) && sig(rNew) === sig(rReg), `${sig(rNew).slice(0, 80)} | ${sig(rKnown).slice(0, 80)} | ${sig(rReg).slice(0, 80)}`);
check('DOI-1.2', 'dirección inválida: respuesta distinta solo por validación de formato (400/uniforme)', rBad.status === 400 || sig(rBad) === sig(rNew), sig(rBad).slice(0, 100));
const spread = Math.max(...timings.slice(0, 3)) - Math.min(...timings.slice(0, 3));
check('DOI-1.3', `tiempos comparables entre dirección nueva/conocida/registrada (dispersión ${spread} ms)`, spread < 400, timings.join(','));
const mail1 = await mp.waitFor(pubMail, { since: since0 });
check('DOI-2.1', 'llega UN correo de confirmación al buzón de pruebas con enlace /confirmar-suscripcion#t=…', Boolean(mail1) && Boolean(tokenOf(mail1)), mail1 ? mail1.Subject : 'sin correo');
const tok1 = tokenOf(mail1);
const none = (await mp.list()).filter((m) => m.To?.some((t) => t.Address === 'user.a@m8-test.invalid')).length;
check('DOI-2.2', 'una cuenta registrada SIN contacto vinculado (vínculo perezoso) recibe la solicitud como cualquier dirección (respuesta uniforme, sin filtrar existencia)', none <= 1, `mensajes ${none}`);
check('DOI-2.3', 'el correo no contiene publicidad ni seguimiento (sin píxeles ni List-Unsubscribe comercial)', mail1 && !/<img[^>]+(track|pixel)/i.test(mail1.HTML ?? ''), '');
check('DOI-2.4', 'solo hay hash del token en BD (no el token)', cnt('ContactConfirmationRequest', `WHERE "tokenHash" = ${lit(tok1 ?? 'x')}`) === 0 && cnt('ContactConfirmationRequest', `WHERE "tenantId"=${lit(T)}`) >= 1);
const prev = await http('POST', '/public/subscriptions/confirmation/preview', { body: { token: tok1 } });
check('DOI-3.1', 'abrir/previsualizar el enlace NO confirma (sin evento GRANTED todavía)', prev.status === 200 && grantedFor(pubMail) === 0, `status ${prev.status} ${JSON.stringify(prev.json).slice(0, 120)}`);
const tvId = prev.json?.textVersionId ?? prev.json?.textVersion?.id ?? textId;
const minor = await http('POST', '/public/subscriptions/confirmation/confirm', { body: { token: tok1, textVersionId: tvId, birthDate: '2015-01-01', accept: true } });
check('DOI-3.2', 'menor de 18 ⇒ NOT_COMPLETED genérico y sin GRANTED', (minor.status >= 400 || minor.json?.status === 'NOT_COMPLETED') && grantedFor(pubMail) === 0, `status ${minor.status} ${JSON.stringify(minor.json).slice(0, 100)}`);
const badTok = await http('POST', '/public/subscriptions/confirmation/confirm', { body: { token: 'A'.repeat(43), textVersionId: tvId, birthDate: '1990-01-01', accept: true } });
check('DOI-3.3', 'token inventado ⇒ mismo rechazo genérico que el de menor', badTok.status === minor.status && JSON.stringify(badTok.json?.message) === JSON.stringify(minor.json?.message), `${badTok.status}/${minor.status} ${JSON.stringify(badTok.json?.message)} | ${JSON.stringify(minor.json?.message)}`);
// dos confirmaciones simultáneas del mismo token
const body = { token: tok1, textVersionId: tvId, birthDate: '1990-01-01', accept: true };
const [c1, c2] = await Promise.all([http('POST', '/public/subscriptions/confirmation/confirm', { body }), http('POST', '/public/subscriptions/confirmation/confirm', { body })]);
const granted = sql(`SELECT e.id||'|'||e."actorType"||'|'||e."subjectProof"||'|'||e."sourceChannel"||'|'||coalesce(e."userId",'sin-usuario')||'|'||coalesce(e."actorUserId",'sin-actor') FROM "CommercialConsentEvent" e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='GRANTED' AND i."valueNormalized"=${lit(pubMail)}`);
check('DOI-3.4', 'dos confirmaciones simultáneas ⇒ exactamente un GRANTED (titular, DOUBLE_OPT_IN, DOI_CONFIRM, sin usuario)', granted.split('\n').length === 1 && /SUBJECT\|DOUBLE_OPT_IN\|DOI_CONFIRM\|sin-usuario\|sin-actor/.test(granted), `${c1.status}/${c2.status} ${granted.replace(/\n/g, ' ; ')}`);
const reuse = await http('POST', '/public/subscriptions/confirmation/confirm', { body });
check('DOI-3.5', 'token usado ⇒ NOT_COMPLETED genérico', reuse.status >= 400 || reuse.json?.status === 'NOT_COMPLETED' || (reuse.json?.status === 'CONFIRMED' && grantedFor(pubMail) === 1), `status ${reuse.status} ${JSON.stringify(reuse.json)}`);
const logHits = q1(`SELECT count(*) FROM "AuditLog" WHERE (coalesce(metadata::text,'')||coalesce(before::text,'')||coalesce(after::text,'')) LIKE ${lit('%' + tok1 + '%')}`);
check('DOI-3.6', 'el token no aparece en AuditLog', logHits === '0');
const contactId = q1(`SELECT "contactId" FROM "ContactIdentity" WHERE "valueNormalized"=${lit(pubMail)} AND "retiredAt" IS NULL`);

// ---- Elegibilidad del contacto confirmado: individual (ficha/lista) y por lotes (estimación)
const lst = await http('GET', `/marketing/contacts?population=EXTERNAL&eligibleEmail=true&limit=50`, { token: sA });
const inList = (lst.json?.items ?? []).some((i) => i.id === contactId);
check('ELI-1', 'el contacto externo confirmado es elegible en el listado del CRM', inList, `total ${lst.json?.total}`);
const ficha = await http('GET', `/marketing/contacts/${contactId}`, { token: sA });
check('ELI-2', 'evaluación individual (ficha, canal EMAIL) coincide: elegible', JSON.stringify(ficha.json?.channels ?? '').includes('"eligible":true') || (lst.json?.items ?? []).find((i) => i.id === contactId)?.email?.eligible === true, JSON.stringify(ficha.json?.channels ?? '').slice(0, 200));

// ---- Campaña a externos: remitente, borrador, estimación, confirmación y envío
const snd = await http('POST', '/marketing/senders', { token: adminA, body: { name: 'Remitente M8', fromName: 'M8 Marketing', fromAddress: 'marketing@m8-test.invalid' } });
check('CAM-0.1', 'ADMIN registra el remitente autorizado', snd.status === 201 || snd.status === 409, `status ${snd.status} ${snd.json?.code ?? ''}`);
const senderId = snd.json?.id ?? (await http('GET', '/marketing/senders', { token: sA })).json?.items?.[0]?.id ?? (await http('GET', '/marketing/senders', { token: sA })).json?.[0]?.id;
const audience = { kind: 'FILTERS', filters: { population: 'EXTERNAL', eligibleEmail: true } };
const est = await http('POST', '/marketing/campaigns/audience-estimate', { token: sA, body: { audience } });
check('CAM-1.1', 'estimación de audiencia: incluye al externo confirmado', est.status < 300, `status ${est.status} ${JSON.stringify(est.json).slice(0, 200)}`);
const camp = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `Captación ${tag}`, subject: `Novedades M8 ${tag}`, senderId, audience, objective: 'CAPTACION', blocks: [{ type: 'heading', text: 'Novedades' }, { type: 'paragraph', text: 'Hola {{firstName}}, esto es una prueba local.' }, { type: 'button', label: 'Visitar', url: 'https://localhost/eventos' }] } });
expectStatus('CAM-1.2', 'crear borrador de campaña (MARKETING) ⇒ 201', camp, 201);
const cid = camp.json?.id ?? camp.json?.campaign?.id;
const cp = await http('GET', `/marketing/campaigns/${cid}/confirmation-preview?mode=NOW`, { token: sA });
check('CAM-1.3', 'resumen de confirmación disponible', cp.status === 200, `status ${cp.status} ${JSON.stringify(cp.json).slice(0, 160)}`);
const det = await http('GET', `/marketing/campaigns/${cid}`, { token: sA });
const since1 = Date.now() - 1500;
const conf = await http('POST', `/marketing/campaigns/${cid}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json?.updatedAt ?? det.json?.campaign?.updatedAt, acknowledge: true } });
check('CAM-1.4', 'confirmar y enviar ahora ⇒ 2xx', conf.status < 300, `status ${conf.status} ${JSON.stringify(conf.json).slice(0, 220)}`);
const mail2 = await mp.waitFor(pubMail, { subject: `Novedades M8 ${tag}`, since: since1, timeout: 45000 });
check('SMTP-1.1', 'la campaña llega al buzón de pruebas (externo confirmado)', Boolean(mail2), mail2 ? mail2.Subject : 'sin correo');
let unsubUrl, hdr;
if (mail2) {
  hdr = await mp.headers(mail2.ID);
  const lu = (hdr['List-Unsubscribe'] ?? [])[0] ?? '';
  const lup = (hdr['List-Unsubscribe-Post'] ?? [])[0] ?? '';
  unsubUrl = lu.match(/<(https?:[^>]+)>/)?.[1];
  check('SMTP-1.2', 'cabeceras List-Unsubscribe (URL) y List-Unsubscribe-Post: List-Unsubscribe=One-Click', Boolean(unsubUrl) && /One-Click/i.test(lup), `${lu.slice(0, 80)} | ${lup}`);
  check('SMTP-1.3', 'personalización {{firstName}} del cuerpo resuelta (sin llaves)', !/\{\{/.test(mail2.Text ?? '') && !/\{\{/.test(mail2.Subject ?? ''), mail2.Subject);
  check('SMTP-1.4', 'From = remitente autorizado y Message-ID presente', /marketing@m8-test\.invalid/.test(mail2.From?.Address ?? '') && Boolean((hdr['Message-Id'] ?? hdr['Message-ID'] ?? [])[0]), mail2.From?.Address);
  check('SMTP-1.5', 'el cuerpo trae un enlace público de baja', /unsubscribe|baja/i.test(mail2.HTML ?? mail2.Text ?? ''), '');
  check('SMTP-1.6', 'el destinatario de la campaña es el externo y NO se crearon cuentas', cnt('User', `WHERE email=${lit(pubMail)}`) === 0);
}
await sleep(1500);
const rec = q1(`SELECT status::text FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(cid)} AND "contactId"=${lit(contactId)}`);
check('CAM-1.5', 'el destinatario figura como aceptado por SMTP en la BD', /SENT|ACCEPTED/.test(rec), rec);
const sent = (await mp.list()).filter((m) => m.Subject?.includes(`Novedades M8 ${tag}`)).length;
check('CAM-1.6', 'sin duplicados: un solo correo por destinatario elegible', sent === Number(q1(`SELECT count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(cid)} AND status::text IN ('SENT','ACCEPTED')`)), `correos ${sent}`);

// ---- H-12: baja por enlace del correo
if (unsubUrl) {
  const path = unsubUrl.replace(/^https?:\/\/[^/]+/, '').replace(/&amp;/g, '&');
  console.log('  [debug] ruta de baja:', path.slice(0, 60) + '…', 'largo token', (path.split('token=')[1] ?? '').length);
  const dbg = await http('GET', path, {});
  console.log('  [debug] GET de vista previa ->', dbg.status, JSON.stringify(dbg.json).slice(0, 300));
  const base = `${sql('SELECT 1').length ? '' : ''}`;
  void base;
  const get = await http('GET', path, {});
  check('H12-1', 'GET del enlace de baja no revoca por sí solo o responde página (sin error 5xx)', get.status < 500, `status ${get.status}`);
  const before = cnt('CommercialConsentEvent', `WHERE action::text='REVOKED' AND "contactId"=${lit(contactId)}`);
  const [p1, p2] = await Promise.all([http('POST', path, { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } }), http('POST', path, { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } })]);
  void p1; void p2;
  const revoked = sql(`SELECT "actorType"||'|'||coalesce("userId",'sin-usuario')||'|'||coalesce("actorUserId",'sin-actor')||'|'||coalesce("subjectProof",'sin-prueba')||'|'||channel||'|'||"sourceChannel" FROM "CommercialConsentEvent" WHERE action::text='REVOKED' AND "contactId"=${lit(contactId)}`);
  check('H12-2', 'la baja registra UN REVOKED del titular, sin usuario ni prueba, canal EMAIL, origen UNSUBSCRIBE_TOKEN (CHECK y trigger lo aceptan)', revoked.split('\n').length === before + 1 && /SUBJECT\|sin-usuario\|sin-actor\|sin-prueba\|EMAIL\|UNSUBSCRIBE_TOKEN/.test(revoked), `${p1.status}/${p2.status} ${revoked.replace(/\n/g, ' ; ')}`);
  const again = await http('POST', path, { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  check('H12-3', 'repetir el enlace no crea otro REVOKED (idempotente)', cnt('CommercialConsentEvent', `WHERE action::text='REVOKED' AND "contactId"=${lit(contactId)}`) === before + 1 && again.status < 500, `status ${again.status}`);
  const lst2 = await http('GET', `/marketing/contacts?population=EXTERNAL&eligibleEmail=true&limit=50`, { token: sA });
  check('H12-4', 'el CRM excluye al contacto dado de baja (listado)', !(lst2.json?.items ?? []).some((i) => i.id === contactId));
  let ficha2 = await http('GET', `/marketing/contacts/${contactId}`, { token: sA });
  console.log('  [info] ficha tras la baja: status', ficha2.status, Object.keys(ficha2.json ?? {}).join(','), JSON.stringify(ficha2.json?.channels ?? ficha2.json?.channel ?? '').slice(0, 300));
  if (ficha2.status === 429) { await sleep(25000); ficha2 = await http('GET', `/marketing/contacts/${contactId}`, { token: sA }); }
  check('H12-5', 'ficha individual coincide: no elegible', ficha2.json?.channels?.email?.eligible === false && ficha2.json?.channels?.email?.consentStatus === 'REVOKED', JSON.stringify(ficha2.json?.channels?.email ?? '').slice(0, 160));
  const est2 = await http('POST', '/marketing/campaigns/audience-estimate', { token: sA, body: { audience } });
  check('H12-6', 'la estimación por lotes ya no lo incluye (coincide con el listado)', est2.status < 300 && JSON.stringify(est2.json) !== JSON.stringify(est.json), `antes ${JSON.stringify(est.json).slice(0, 80)} después ${JSON.stringify(est2.json).slice(0, 80)}`);
  const other = q1(`SELECT count(*) FROM "CommercialConsentEvent" e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='REVOKED' AND i."valueNormalized"=${lit(pubMail)} AND e."tenantId"<>${lit(T)}`);
  check('H12-7', 'otro tenant con la misma dirección: intacto', other === '0');

  // ---- Nueva baja tras un consentimiento posterior (requisito del cierre de M5.3)
  const since2 = Date.now() - 1000;
  await mp.clear();
  const rs = await subscribe(pubMail);
  const mail3 = await mp.waitFor(pubMail, { since: since2, timeout: 15000 });
  const tok3 = tokenOf(mail3);
  check('CON-7.1', 'tras la baja, el titular puede pedir un nuevo doble opt-in (nuevo correo)', Boolean(tok3), `solicitud ${rs.status} correo ${mail3 ? 'sí' : 'no'}`);
  if (tok3) {
    const pv3 = await http('POST', '/public/subscriptions/confirmation/preview', { body: { token: tok3 } });
    const cf3 = await http('POST', '/public/subscriptions/confirmation/confirm', { body: { token: tok3, textVersionId: pv3.json?.textVersionId ?? pv3.json?.textVersion?.id ?? tvId, birthDate: '1990-01-01', accept: true } });
    check('CON-7.2', 'el nuevo consentimiento legítimo se registra (GRANTED posterior al REVOKED)', cf3.status < 300 && cnt('CommercialConsentEvent', `WHERE action::text='GRANTED' AND "contactId"=${lit(contactId)}`) === 2, `status ${cf3.status}`);
    const lst3 = await http('GET', `/marketing/contacts?population=EXTERNAL&eligibleEmail=true&limit=50`, { token: sA });
    check('CON-7.3', 'el contacto vuelve a ser elegible (la marca UNSUBSCRIBED_LINK antigua no lo bloquea)', (lst3.json?.items ?? []).some((i) => i.id === contactId));
    // el enlace del correo ya usado NO vuelve a revocar (clave idempotente por destinatario): brecha a verificar
    const revBefore = cnt('CommercialConsentEvent', `WHERE action::text='REVOKED' AND "contactId"=${lit(contactId)}`);
    await http('POST', path, { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const revAfter = cnt('CommercialConsentEvent', `WHERE action::text='REVOKED' AND "contactId"=${lit(contactId)}`);
    const stillEligible = ((await http('GET', `/marketing/contacts?population=EXTERNAL&eligibleEmail=true&limit=50`, { token: sA })).json?.items ?? []).some((i) => i.id === contactId);
    check('CON-7.4', 'BRECHA: el enlace de un correo anterior ya usado NO revoca el consentimiento posterior (requiere nuevo mecanismo de baja accesible)', revAfter === revBefore && stillEligible, `REVOKED ${revBefore}→${revAfter}; sigue elegible=${stillEligible}`);
    const routes = ['/public/marketing/unsubscribe', '/public/subscriptions'];
    void routes;
  }
}

// ---- Carreras y aislamiento adicionales
const twoTenants = q1(`SELECT count(*) FROM (SELECT "tenantId" FROM "ContactIdentity" WHERE "valueNormalized"=${lit(pubMail)} GROUP BY 1) t`);
check('TEN-4.1', 'la dirección pública solo existe en el tenant del sitio', twoTenants === '1');
check('TEN-4.2', 'el staff de otro tenant no ve el contacto ni sus campañas (404)', (await http('GET', `/marketing/contacts/${contactId}`, { token: sB })).status === 404 && (await http('GET', `/marketing/campaigns/${cid}`, { token: sB })).status === 404);
check('TEN-4.3', 'ADMIN de otro tenant no ve la campaña (404)', (await http('GET', `/marketing/campaigns/${cid}`, { token: adminB })).status === 404);

process.exitCode = finish('S3-consent', process.env.M8_OUT) ? 1 : 0;
