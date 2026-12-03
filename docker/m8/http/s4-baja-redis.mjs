// M8-S4 — una baja VÁLIDA no se pierde con Redis caído; un token inválido sigue rechazado; recuperación posterior.
import { http, login, check, finish, q1, sql, lit, sleep, mp } from './lib.mjs';
import { seedConsentedExternals } from './s4-lib.mjs';
import { execFileSync } from 'node:child_process';
const tag = Date.now().toString(36);
execFileSync('bash', ['../clear-limits.sh']);
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
await mp.clear();
seedConsentedExternals(tag, [{ prefix: 'ok-', n: 2 }]);
const senderId = (await http('GET', '/marketing/senders', { token: sA })).json[0].id;
const audience = { kind: 'FILTERS', filters: { name: `S4RUN ${tag}`, population: 'EXTERNAL', eligibleEmail: true } };
const c = await http('POST', '/marketing/campaigns', { token: sA, body: { name: `Baja ${tag}`, subject: `Baja ${tag}`, senderId, audience, blocks: [{ type: 'paragraph', text: 'baja con redis caído' }] } });
const det = await http('GET', `/marketing/campaigns/${c.json.id}`, { token: sA });
await http('POST', `/marketing/campaigns/${c.json.id}/confirm`, { token: sA, body: { mode: 'NOW', expectedUpdatedAt: det.json.updatedAt, acknowledge: true } });
let msgs = []; for (let i = 0; i < 30 && msgs.length < 2; i++) { await sleep(2000); msgs = (await mp.list()).filter((m) => m.Subject === `Baja ${tag}`); }
check('BAJA-0', 'llegan los 2 correos con enlace de baja', msgs.length === 2, `correos ${msgs.length}`);
const hdrs = await Promise.all(msgs.map((m) => mp.headers(m.ID)));
const urls = hdrs.map((h) => (h['List-Unsubscribe']?.[0] ?? '').match(/<(https?:[^>]+)>/)?.[1]);
const to = msgs.map((m) => m.To[0].Address);
const paths = urls.map((u) => u?.replace(/^https?:\/\/[^/]+/, ''));
const cidOf = (email) => q1(`SELECT "contactId" FROM "ContactIdentity" WHERE "valueNormalized"=${lit(email)}`);
const revoked = (email) => Number(q1(`SELECT count(*) FROM "CommercialConsentEvent" WHERE action::text='REVOKED' AND "contactId"=${lit(cidOf(email))}`));
execFileSync('docker', ['stop', 'yti-m8-redis']);
try {
  await sleep(1500);
  const r = await http('POST', paths[0], { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  check('BAJA-1', 'con Redis caído, la baja con token VÁLIDO responde 2xx y registra el REVOKED', r.status < 300 && revoked(to[0]) === 1, `status ${r.status} ${JSON.stringify(r.json).slice(0, 80)} REVOKED=${revoked(to[0])}`);
  const r2 = await http('POST', paths[0], { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  check('BAJA-2', 'repetir la baja con Redis caído es idempotente (un solo REVOKED)', r2.status < 300 && revoked(to[0]) === 1, `status ${r2.status}`);
  const bad = await http('POST', paths[1].replace(/token=[0-9a-f]{6}/, 'token=000000'), { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  check('BAJA-3', 'un token inválido sigue rechazado (4xx) y no revoca a nadie', bad.status >= 400 && bad.status < 500 && revoked(to[1]) === 0, `status ${bad.status}`);
  const lst = await http('GET', '/marketing/contacts?limit=1', { token: sA });
  check('BAJA-4', 'el resto de operaciones sensibles siguen cerrando en falso (503)', lst.status === 503, `status ${lst.status}`);
} finally { execFileSync('docker', ['start', 'yti-m8-redis']); }
await sleep(8000);
const after = await http('GET', '/marketing/contacts?name=S4RUN%20' + tag + '&eligibleEmail=true&limit=10', { token: sA });
check('BAJA-5', 'al volver Redis, el CRM ya excluye al contacto dado de baja y conserva al otro', after.status === 200 && after.json?.total === 1, `status ${after.status} total ${after.json?.total}`);
process.exitCode = finish('S4-baja-redis', process.env.M8_OUT) ? 1 : 0;
