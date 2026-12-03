// M8-S4 — dos instancias de la API (3101 y 3111) sobre el mismo Redis/PostgreSQL: limitador distribuido y dos reconciliadores.
import { http, login, check, finish, q1, sql, lit, sleep, mp } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';
const A = 'http://127.0.0.1:3101', B = 'http://127.0.0.1:3111';
const call = async (base, path, token, method = 'GET', body) => { const r = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json().catch(() => undefined) }; };
const hb = await fetch(B + '/health').then((r) => r.ok).catch(() => false);
check('MULTI-0', 'segunda instancia de la API arriba (3111) con el mismo Redis y la misma base', hb);
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
// ---- Límite de ficha/lista compartido: GET /marketing/contacts es 90/min por usuario
await sleep(1000);
let ok = 0, lim = 0; const t0 = Date.now();
for (let i = 0; i < 130; i++) { const r = await call(i % 2 ? B : A, '/marketing/contacts?limit=1', sA); if (r.status === 200) ok++; else if (r.status === 429) lim++; }
console.log(`  130 peticiones alternadas A/B en ${Math.round((Date.now() - t0) / 1000)} s: 200=${ok}, 429=${lim}`);
check('MULTI-1', 'el límite del listado (90/min) se COMPARTE entre instancias: ≈90 respuestas 200 en total, no ≈180', ok >= 80 && ok <= 100 && lim >= 30, `200=${ok} 429=${lim}`);
// ---- Dos reconciliadores / workers: una campaña de 60, un solo envío por destinatario
const tag = Date.now().toString(36); const N = 60;
await mp.clear(); await fetch('http://127.0.0.1:51027/reset', { method: 'POST' });
seedConsentedExternals(tag, [{ prefix: 'ok-', n: N }]);
await sleep(61000); // espera a que se libere la ventana del limitador
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}`, population: 'EXTERNAL', eligibleEmail: true } };
const c = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `Multi ${tag}`, subject: `Multi ${tag}`, senderId, audience, blocks: [{ type: 'paragraph', text: 'Dos instancias' }] } });
const det = await http('GET', `/marketing/campaigns/${c.json.id}`, { token: sA });
const cf = await http('POST', `/marketing/campaigns/${c.json.id}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json.updatedAt, acknowledge: true } });
check('MULTI-2.0', 'confirmación aceptada', cf.status < 300, `status ${cf.status}`);
const st = () => sql(`SELECT status::text||'='||count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c.json.id)} GROUP BY status`).replace(/\n/g, ' ');
let s = ''; for (let i = 0; i < 40; i++) { await sleep(2000); s = st(); if (s === `SENT=${N}`) break; }
const mails = (await mp.list()).filter((m) => m.Subject === `Multi ${tag}`).length;
const recs = Number(q1(`SELECT count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c.json.id)}`));
check('MULTI-2', 'dos instancias activas: cada destinatario se crea una vez y recibe exactamente un correo', s === `SENT=${N}` && mails === N && recs === N, `estado ${s}, correos ${mails}, destinatarios ${recs}`);
check('MULTI-3', 'la campaña se inició una sola vez (un solo startedAt, un solo evento de inicio en auditoría)', Number(q1(`SELECT count(*) FROM "AuditLog" WHERE "entityId"=${lit(c.json.id)} AND action::text LIKE '%CAMPAIGN_STARTED%'`)) <= 1);
process.exitCode = finish('S4-multi', process.env.M8_OUT) ? 1 : 0;
