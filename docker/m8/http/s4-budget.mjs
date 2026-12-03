// M8-S4 — presupuesto diario limpio (10) y reanudación de los diferidos al ampliarlo (H-35).
import { http, login, check, finish, q1, sql, lit, sleep, mp, superviseApi } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';
import { execFileSync } from 'node:child_process';
const tag = Date.now().toString(36); const N = 25;
execFileSync('bash', ['../clear-limits.sh']);
await superviseApi('restart MARKETING_EMAIL_DAILY_BUDGET=10');
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
await mp.clear();
seedConsentedExternals(tag, [{ prefix: 'ok-', n: N }]);
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}`, population: 'EXTERNAL', eligibleEmail: true } };
const c = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `Presupuesto ${tag}`, subject: `Presupuesto ${tag}`, senderId, audience, blocks: [{ type: 'paragraph', text: 'presupuesto' }] } });
const det = await http('GET', `/marketing/campaigns/${c.json.id}`, { token: sA });
await http('POST', `/marketing/campaigns/${c.json.id}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json.updatedAt, acknowledge: true } });
await sleep(45000);
const mails = async () => (await mp.list()).filter((m) => m.Subject === `Presupuesto ${tag}`).length;
const st = () => sql(`SELECT status::text||'='||count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(c.json.id)} GROUP BY status ORDER BY 1`).replace(/\n/g, ' ');
const m1 = await mails();
console.log('  con presupuesto 10:', st(), 'correos', m1);
check('BUD-1', 'presupuesto diario 10: salen EXACTAMENTE 10 de 25', m1 === 10, `correos ${m1}`);
// ampliar el presupuesto: los 15 diferidos deben reanudarse (antes de H-35 quedaban atascados)
execFileSync('bash', ['../clear-limits.sh']);
await superviseApi('restart');
let s = ''; for (let i = 0; i < 40; i++) { await sleep(3000); s = st(); if (s === `SENT=${N}`) break; }
const m2 = await mails();
console.log('  tras ampliar el presupuesto:', s, 'correos', m2);
check('BUD-2', 'al ampliar el presupuesto los diferidos se reanudan solos y terminan SENT (H-35)', s === `SENT=${N}` && m2 === N, `${s} correos ${m2}`);
process.exitCode = finish('S4-budget', process.env.M8_OUT) ? 1 : 0;
