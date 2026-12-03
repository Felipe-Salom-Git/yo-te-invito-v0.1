// M8-S4 — reinicio de la API (worker) a mitad de un envío: sin pérdidas y midiendo duplicados.
import { http, login, check, finish, q1, sql, lit, sleep, mp, superviseApi } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';
const tag = Date.now().toString(36); const N = 120;
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
await mp.clear(); await fetch('http://127.0.0.1:51027/reset', { method: 'POST' });
seedConsentedExternals(tag, [{ prefix: 'ok-', n: N }]);
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}`, population: 'EXTERNAL', eligibleEmail: true } };
const c = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `Restart ${tag}`, subject: `Restart ${tag}`, senderId, audience, blocks: [{ type: 'paragraph', text: 'Prueba de reinicio' }] } });
const cid = c.json.id; const det = await http('GET', `/marketing/campaigns/${cid}`, { token: sA });
// ritmo lento para tener tiempo de reiniciar a mitad (2/s ⇒ ~60 s)
await superviseApi('restart MARKETING_EMAIL_RATE_PER_SECOND=2');
const cf = await http('POST', `/marketing/campaigns/${cid}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json.updatedAt, acknowledge: true } });
check('RST-0', 'confirmar el envío de 120 destinatarios', cf.status < 300, `status ${cf.status}`);
const st = () => sql(`SELECT status::text||'='||count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(cid)} GROUP BY status ORDER BY 1`).replace(/\n/g, ' ');
let s = ''; for (let i = 0; i < 40; i++) { await sleep(2000); s = st(); const sent = Number((s.match(/SENT=(\d+)/) ?? [])[1] ?? 0); if (sent >= 25) break; }
console.log('  antes del reinicio:', s);
const sentBefore = Number((s.match(/SENT=(\d+)/) ?? [])[1] ?? 0);
check('RST-1', 'el envío estaba a medias al reiniciar (0 < enviados < 120)', sentBefore > 0 && sentBefore < N, s);
await superviseApi('restart MARKETING_EMAIL_RATE_PER_SECOND=20');
let last = ''; const t0 = Date.now();
for (let i = 0; i < 90; i++) { await sleep(3000); last = st(); if (!/PENDING|SENDING|UNCERTAIN/.test(last) && last) break; }
console.log(`  t+${Math.round((Date.now() - t0) / 1000)}s tras el reinicio:`, last);
const mails = (await mp.list()).filter((m) => m.Subject === `Restart ${tag}`);
const per = {}; for (const m of mails) { const to = m.To[0].Address; per[to] = (per[to] ?? 0) + 1; }
const dups = Object.values(per).filter((n) => n > 1).length;
check('RST-2', 'tras el reinicio todos los destinatarios terminan SENT (sin pérdidas)', /SENT=120$/.test(last) || last.trim() === `SENT=${N}`, last);
check('RST-3', `ningún correo se pierde: ${Object.keys(per).length}/${N} destinatarios recibieron al menos uno`, Object.keys(per).length === N, `únicos ${Object.keys(per).length}`);
console.log(`  duplicados por reinicio a mitad de envío: ${dups} destinatarios con más de un correo (riesgo aceptado D-MKT-42 si > 0)`);
check('RST-4', 'duplicados acotados a los reclamos en vuelo (≤ 4 por la concurrencia 2 del worker)', dups <= 4, `duplicados ${dups}`);
await superviseApi('restart');
process.exitCode = finish('S4-restart', process.env.M8_OUT) ? 1 : 0;
