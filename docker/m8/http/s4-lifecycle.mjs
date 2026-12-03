// M8-S4 — cancelación, detención por ADMIN, modos de fallo del relé (auth-fail), reenvío manual, presupuesto diario y jobs heredados.
import { http, login, check, finish, q1, sql, lit, sleep, mp, superviseApi } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';
import { createRequire } from 'node:module';

const tag = Date.now().toString(36);
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const adminA = (await login('admin.a@m8-test.invalid')).token;
const proxy = async (p) => (await fetch('http://127.0.0.1:51027' + p, { method: 'POST' })).json();
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const cnt = (t, w = '') => Number(q1(`SELECT count(*) FROM "${t}" ${w}`));
async function newCampaign(label, n, prefix = 'ok-') {
  seedConsentedExternals(tag + label, [{ prefix, n }]);
  const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}${label}`, population: 'EXTERNAL', eligibleEmail: true } };
  const c = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `${label} ${tag}`, subject: `${label} ${tag}`, senderId, audience, blocks: [{ type: 'paragraph', text: 'ciclo de vida' }] } });
  const det = await http('GET', `/marketing/campaigns/${c.json.id}`, { token: sA });
  return { id: c.json.id, updatedAt: det.json.updatedAt, subject: `${label} ${tag}`, tagFull: tag + label };
}
const confirm = (c, body) => http('POST', `/marketing/campaigns/${c.id}/confirm`, { token: sA, body: { expectedUpdatedAt: c.updatedAt, acknowledge: true, ...body } });
const stat = (c) => sql(`SELECT status::text||'='||count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c.id)} GROUP BY status ORDER BY 1`).replace(/\n/g, ' ');
const mailsOf = async (subject) => (await mp.list()).filter((m) => m.Subject === subject).length;
await mp.clear(); await proxy('/reset');

// ---- 1. Programada: cancelar antes de la hora => nada se envia
const c1 = await newCampaign('Cancel', 5);
const cf1 = await confirm(c1, { mode: 'AT', scheduledAt: new Date(Date.now() + 20 * 60000).toISOString() });
check('LIFE-1.1', 'programar una campaña a +20 min', cf1.status < 300, `status ${cf1.status} ${JSON.stringify(cf1.json).slice(0, 100)}`);
const cancel = await http('POST', `/marketing/campaigns/${c1.id}/cancel`, { token: sA, body: { reason: 'CHANGED_MIND' } });
check('LIFE-1.2', 'cancelar la campaña programada => 2xx', cancel.status < 300, `status ${cancel.status}`);
await sleep(35000);
check('LIFE-1.3', 'cancelada: no se envía ningún correo ni quedan envíos pendientes', (await mailsOf(c1.subject)) === 0 && !/PENDING|SENDING/.test(stat(c1)), stat(c1));
const st1 = q1(`SELECT status::text FROM "MarketingCampaign" WHERE id=${lit(c1.id)}`);
check('LIFE-1.4', 'estado final CANCELLED', st1 === 'CANCELLED', st1);

// ---- 2. ADMIN detiene una programada; otro MARKETING no puede cancelarla
const c2 = await newCampaign('Stop', 5);
await confirm(c2, { mode: 'AT', scheduledAt: new Date(Date.now() + 20 * 60000).toISOString() });
const sA2 = (await login('m8.crm2', 'M8-Staff-Passw0rd!')).token;
const otherCancel = await http('POST', `/marketing/campaigns/${c2.id}/cancel`, { token: sA2, body: { reason: 'OTHER' } });
check('LIFE-2.1', 'otro MARKETING no puede cancelar la campaña ajena (403)', otherCancel.status === 403, `status ${otherCancel.status}`);
const stop = await http('POST', `/marketing/campaigns/${c2.id}/stop`, { token: adminA, body: {} });
check('LIFE-2.2', 'ADMIN detiene la campaña (2xx) y no se envía nada', stop.status < 300 && (await mailsOf(c2.subject)) === 0, `status ${stop.status} ${JSON.stringify(stop.json).slice(0, 80)}`);
const stopM = await http('POST', `/marketing/campaigns/${c1.id}/stop`, { token: sA, body: {} });
check('LIFE-2.3', 'MARKETING no puede usar «detener» (reservado a ADMIN)', stopM.status === 403, `status ${stopM.status}`);

// ---- 3. Rele con fallo de autenticacion (configuracion): no suprime a nadie
await proxy('/mode/auth-fail');
const c3 = await newCampaign('AuthFail', 3);
await confirm(c3, { mode: 'NOW' });
await sleep(45000);
const suppAuth = cnt('CommercialConsentEvent', `e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='SUPPRESSED' AND i."valueNormalized" LIKE ${lit(('ok-' + c3.tagFull + '-%').toLowerCase())}`);
console.log('  AuthFail estado:', stat(c3), 'supresiones:', suppAuth);
check('LIFE-3.1', 'error de autenticación SMTP (configuración) NO crea supresiones ni HARD_BOUNCE', suppAuth === 0, stat(c3));
check('LIFE-3.2', 'con el relé en auth-fail no sale ningún correo', (await mailsOf(c3.subject)) === 0);
await proxy('/mode/normal');

// ---- 4. Reenvio manual de fallidos (1 solo intento por destinatario)
await superviseApi('restart MARKETING_EMAIL_MAX_ATTEMPTS=1');
await proxy('/reset');
const c4 = await newCampaign('Resend', 3, 'temp-');
await confirm(c4, { mode: 'NOW' });
let s4 = ''; for (let i = 0; i < 20; i++) { await sleep(2500); s4 = stat(c4); if (/FAILED=3/.test(s4)) break; }
check('LIFE-4.0', 'con 1 intento, los 3 destinatarios con fallo temporal (451) quedan FAILED', /FAILED=3/.test(s4), s4);
const ids = sql(`SELECT id FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c4.id)}`).split('\n');
const rkey = 'm8-resend-' + tag + '-aaaaaaaa';
const body = { recipientIds: ids, requestKey: rkey, acknowledgeDuplicates: true };
const noAck = await http('POST', `/marketing/campaigns/${c4.id}/resend`, { token: sA, body: { ...body, acknowledgeDuplicates: false } });
check('LIFE-4.1', 'reenvío sin aceptar la advertencia de duplicados => 400', noAck.status === 400, `status ${noAck.status}`);
const admR = await http('POST', `/marketing/campaigns/${c4.id}/resend`, { token: adminA, body });
check('LIFE-4.2', 'ADMIN no reenvía (403)', admR.status === 403, `status ${admR.status}`);
const r1 = await http('POST', `/marketing/campaigns/${c4.id}/resend`, { token: sA, body });
check('LIFE-4.3', 'reenvío manual aceptado (2xx)', r1.status < 300, `status ${r1.status} ${JSON.stringify(r1.json).slice(0, 120)}`);
const r1b = await http('POST', `/marketing/campaigns/${c4.id}/resend`, { token: sA, body });
const rc = Number(q1(`SELECT sum("resendCount") FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c4.id)}`));
check('LIFE-4.4', 'idempotencia: repetir la misma requestKey no cuenta otro reenvío', r1b.status < 400 && rc === 3, `status ${r1b.status} resendCount total ${rc}`);
await sleep(25000);
console.log('  Resend estado tras 1.er reenvío:', stat(c4));
const r2 = await http('POST', `/marketing/campaigns/${c4.id}/resend`, { token: sA, body: { ...body, requestKey: rkey.replace('aaaaaaaa', 'bbbbbbbb') } });
await sleep(25000);
const s4b = stat(c4);
console.log('  Resend estado tras 2.º reenvío:', s4b, '| 2.º status', r2.status);
check('LIFE-4.5', 'tras el 2.º reenvío (el relé acepta a la 3.ª vez) los 3 quedan SENT con un correo cada uno', /SENT=3/.test(s4b) && (await mailsOf(c4.subject)) === 3, `${s4b} correos ${await mailsOf(c4.subject)}`);
const r3 = await http('POST', `/marketing/campaigns/${c4.id}/resend`, { token: sA, body: { ...body, requestKey: rkey.replace('aaaaaaaa', 'cccccccc') } });
check('LIFE-4.6', 'un destinatario ya aceptado no se reenvía (rechazo o sin correos nuevos)', r3.status >= 400 || (await mailsOf(c4.subject)) === 3, `status ${r3.status}`);

// ---- 5. Presupuesto diario: 10 intentos => no mas de 10 salen
await superviseApi('restart MARKETING_EMAIL_DAILY_BUDGET=10');
await proxy('/reset');
const c5 = await newCampaign('Budget', 25);
const cf5 = await confirm(c5, { mode: 'NOW' });
console.log('  Budget confirm:', cf5.status, JSON.stringify(cf5.json).slice(0, 140));
await sleep(40000);
const b = await mailsOf(c5.subject);
console.log('  Budget estado:', stat(c5), 'correos:', b);
check('LIFE-5.1', 'presupuesto diario 10: no salen más de 10 correos aunque la campaña tenga 25 destinatarios', b <= 10, `correos ${b}`);
await superviseApi('restart');

// ---- 6. Jobs heredados (motor de ADMIN retirado): quedan SKIPPED y no producen correo
const require = createRequire(new URL('../../../apps/api/package.json', import.meta.url));
const { Queue } = require('bullmq');
const del = sql(`SELECT id||'|'||"tenantId"||'|'||"campaignId" FROM "AdminCampaignDelivery" LIMIT 1`).split('|');
if (del.length === 3) {
  const q = new Queue('campaign-emails', { connection: { url: 'redis://:m8-test-only-not-a-secret@127.0.0.1:56379' } });
  const mailsBefore = (await mp.list()).length;
  await q.add('send', { deliveryId: del[0], tenantId: del[1], campaignId: del[2] });
  await sleep(8000);
  const row = sql(`SELECT status::text||'/'||coalesce("skipReason"::text,'-') FROM "AdminCampaignDelivery" WHERE id=${lit(del[0])}`);
  check('LIFE-6.1', 'job heredado en Redis => la entrega queda SKIPPED y no sale correo', /SKIPPED/.test(row) && (await mp.list()).length === mailsBefore, row);
  await q.close();
} else check('LIFE-6.1', 'hay una entrega heredada para probar', false, 'sin AdminCampaignDelivery');
process.exitCode = finish('S4-lifecycle', process.env.M8_OUT) ? 1 : 0;
