// M8-S4 — campaña real con BullMQ + Redis + relé SMTP con fallos → Mailpit. Reintentos, fallos permanentes/temporales/inciertos, métricas, reenvío.
import { http, login, check, finish, q1, sql, lit, sleep, mp } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';

const tag = Date.now().toString(36);
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const adminA = (await login('admin.a@m8-test.invalid')).token;
const cnt = (t, w = '') => Number(q1(`SELECT count(*) FROM "${t}" ${w}`));
await fetch('http://127.0.0.1:51027/reset', { method: 'POST' });
await mp.clear();

const specs = [{ prefix: 'ok-', n: 40 }, { prefix: 'perm-', n: 3 }, { prefix: 'temp-', n: 3 }, { prefix: 'uncertain-', n: 2 }, { prefix: 'slow-', n: 1 }];
const total = specs.reduce((a, s) => a + s.n, 0);
check('CAM-S4.0', `siembra de ${total} externos consentidos`, seedConsentedExternals(tag, specs) === total);
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}`, population: 'EXTERNAL', eligibleEmail: true } };
const est = await http('POST', '/marketing/campaigns/audience-estimate', { token: sA, body: { audience } });
check('CAM-S4.1', `estimación = ${total} elegibles (lotes) y coincide con el listado del CRM`, est.json?.eligible === total, JSON.stringify(est.json).slice(0, 160));
const lst = await http('GET', `/marketing/contacts?name=S4RUN%20${tag}&eligibleEmail=true&limit=50`, { token: sA });
check('CAM-S4.1b', 'equivalencia individual vs lotes: el CRM cuenta lo mismo', lst.json?.total === total, `crm ${lst.json?.total}`);
const camp = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `S4 ${tag}`, subject: `S4 prueba ${tag}`, senderId, audience, objective: 'PROMOCION', blocks: [{ type: 'heading', text: 'Hola' }, { type: 'paragraph', text: 'Hola {{firstName}}, mensaje de prueba local M8.' }] } });
const cid = camp.json?.id;
const det = await http('GET', `/marketing/campaigns/${cid}`, { token: sA });
const t0 = Date.now();
const [c1, c2] = await Promise.all([1, 2].map(() => http('POST', `/marketing/campaigns/${cid}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json?.updatedAt, acknowledge: true } })));
check('CAM-S4.2', 'dos confirmaciones simultáneas: una gana y la otra es rechazada', [c1.status, c2.status].filter((s) => s < 300).length === 1, `${c1.status}/${c2.status} ${JSON.stringify(c2.json?.code ?? c1.json?.code ?? '')}`);
const st = () => sql(`SELECT status::text||'='||count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(cid)} GROUP BY status ORDER BY 1`).replace(/\n/g, ' ');
let last = '';
for (let i = 0; i < 80; i++) {
  await sleep(5000);
  const s = st();
  if (s !== last) { console.log(`  t+${Math.round((Date.now() - t0) / 1000)}s ${s}`); last = s; }
  if (!/PENDING|SENDING|QUEUED|RETRY|UNCERTAIN/.test(s) && s !== '' && i > 2) break;
}
console.log('  estado final de destinatarios:', st());
const byPrefix = (p) => sql(`SELECT r.status::text||'/'||coalesce(r."failureCode"::text,'-')||'/intentos='||r.attempts FROM "MarketingCampaignRecipient" r JOIN "ContactIdentity" i ON i.id=r."identityId" WHERE r."campaignId"=${lit(cid)} AND i."valueNormalized" LIKE ${lit(p + tag + '-%')} ORDER BY 1`).split('\n');
const mails = await mp.list();
const mailsTo = (p) => mails.filter((m) => m.To?.some((t) => t.Address.startsWith(p + tag + '-'))).length;
console.log('  ok:', [...new Set(byPrefix('ok-'))].join(' | '), '| correos ok:', mailsTo('ok-'));
console.log('  perm:', [...new Set(byPrefix('perm-'))].join(' | '), '| correos:', mailsTo('perm-'));
console.log('  temp:', [...new Set(byPrefix('temp-'))].join(' | '), '| correos:', mailsTo('temp-'));
console.log('  uncertain:', [...new Set(byPrefix('uncertain-'))].join(' | '), '| correos:', mailsTo('uncertain-'));
console.log('  slow:', [...new Set(byPrefix('slow-'))].join(' | '), '| correos:', mailsTo('slow-'));
console.log('  proxy:', JSON.stringify(await (await fetch('http://127.0.0.1:51027/mode')).json()));
check('CAM-S4.3', 'cada destinatario ok recibe exactamente UN correo (sin duplicados, 40/40)', mailsTo('ok-') === 40, `correos ${mailsTo('ok-')}`);
check('CAM-S4.4', 'destinatarios con rechazo permanente (550 5.1.1): no reciben nada y no se reintentan sin fin', mailsTo('perm-') === 0 && byPrefix('perm-').every((x) => /FAILED/.test(x)), byPrefix('perm-').join(' '));
check('CAM-S4.5', 'fallo temporal (451): se reintenta y termina entregado', byPrefix('temp-').every((x) => /SENT/.test(x)) && mailsTo('temp-') === 3, byPrefix('temp-').join(' ') + ` correos ${mailsTo('temp-')}`);
const supp = cnt('CommercialConsentEvent', `e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='SUPPRESSED' AND i."valueNormalized" LIKE ${lit('perm-' + tag + '-%')}`);
check('CAM-S4.6', 'HARD_BOUNCE por rechazo síncrono confirmado del destinatario ⇒ supresión (SYSTEM)', supp === 3, `supresiones ${supp}`);
const m = await http('GET', `/marketing/campaigns/${cid}/metrics`, { token: sA });
console.log('  métricas:', JSON.stringify(m.json).slice(0, 600));
check('CAM-S4.7', 'métricas disponibles', m.status === 200, `status ${m.status}`);
const metSql = sql(`SELECT status::text||'='||count(*) FROM "MarketingCampaignRecipient" WHERE "campaignId"=${lit(cid)} GROUP BY 1 ORDER BY 1`).replace(/\n/g, ' ');
console.log('  SQL:', metSql);
console.log('CAMPAIGN_ID', cid, 'TAG', tag);
process.exitCode = finish('S4-campaign', process.env.M8_OUT) ? 1 : 0;
