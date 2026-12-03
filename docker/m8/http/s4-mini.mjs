// Campaña mínima (n destinatarios ok-) tras reiniciar Redis: ¿el motor se recupera sin reiniciar la API?
import { http, login, check, finish, q1, sql, lit, sleep, mp } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';
const tag = Date.now().toString(36); const n = Number(process.env.N ?? 3);
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
await mp.clear();
seedConsentedExternals(tag, [{ prefix: 'ok-', n }]);
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}`, population: 'EXTERNAL', eligibleEmail: true } };
const c = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `Mini ${tag}`, subject: `Mini ${tag}`, senderId, audience, blocks: [{ type: 'paragraph', text: 'Prueba mínima {{firstName}}' }] } });
const det = await http('GET', `/marketing/campaigns/${c.json.id}`, { token: sA });
const cf = await http('POST', `/marketing/campaigns/${c.json.id}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json.updatedAt, acknowledge: true } });
check('MINI.confirm', 'confirmar', cf.status < 300, `status ${cf.status} ${JSON.stringify(cf.json).slice(0, 120)}`);
let sent = 0; for (let i = 0; i < Number(process.env.WAIT ?? 24); i++) { await sleep(2500); sent = Number(q1(`SELECT count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c.json.id)} AND status::text='SENT'`)); if (sent === n) break; }
const mails = (await mp.list()).filter((m) => m.Subject === `Mini ${tag}`).length;
check('MINI.sent', `los ${n} destinatarios se envían y llegan ${n} correos (sin duplicados)`, sent === n && mails === n, `SENT ${sent}, correos ${mails}`);
console.log('CID', c.json.id, 'TAG', tag);
process.exitCode = finish('S4-mini', process.env.M8_OUT) ? 1 : 0;
