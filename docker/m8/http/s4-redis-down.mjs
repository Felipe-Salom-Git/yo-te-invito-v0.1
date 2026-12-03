// M8-S4 — Redis caído: las operaciones sensibles fallan de forma segura; una baja válida no se pierde. (Redis ya detenido por el llamador.)
import { http, login, check, finish, q1, lit, sql, mp, sleep } from './lib.mjs';
const sA = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;       // la sesión no depende de Redis
const adminA = (await login('admin.a@m8-test.invalid')).token;
const cnt = (t, w = '') => Number(q1(`SELECT count(*) FROM "${t}" ${w}`));
const h = await http('GET', '/health'); check('RED-2.0', 'la API sigue viva y responde /health con Redis caído', h.status === 200, `status ${h.status}`);
for (const [p, label] of [['/marketing/contacts?limit=5', 'listado de contactos'], ['/marketing/contacts/stats', 'estadísticas de contactos'], ['/marketing/analytics/contacts', 'métricas'], ['/marketing/campaigns', 'campañas'], ['/marketing/segments', 'segmentos']]) {
  const r = await http('GET', p, { token: sA });
  check(`RED-2.${label}`, `${label}: falla cerrado (503), nunca datos sin limitar`, r.status === 503, `status ${r.status} ${r.json?.code ?? ''}`);
}
const imp = await http('POST', '/marketing/external-contacts', { token: sA, body: { submissionKey: `m8-down-${Date.now()}-${'x'.repeat(16)}`.slice(0, 40), email: `redisdown.${Date.now().toString(36)}@m8-test.invalid`, declaredSource: 'IN_PERSON' } });
check('RED-2.escritura', 'alta de contacto externo con Redis caído: 503 y nada escrito', imp.status === 503 && cnt('ContactIdentity', `WHERE "valueNormalized" LIKE 'redisdown.%'`) === 0, `status ${imp.status}`);
const sub = await http('POST', '/public/subscriptions', { body: { email: `redisdown.pub.${Date.now().toString(36)}@m8-test.invalid`, requestConfirmation: true } });
check('RED-2.doi', 'solicitud pública de doble opt-in con Redis caído: no genera solicitud ni envía correo', cnt('ContactConfirmationRequest', `WHERE "createdAt" > now() - interval '30 seconds'`) === 0, `status ${sub.status}`);
const cap = await http('GET', '/marketing/campaigns/capabilities', { token: sA });
console.log('  capabilities con Redis caído:', cap.status, JSON.stringify(cap.json ?? '').slice(0, 120));
// baja válida: se necesita un token válido; se obtiene del último correo de campaña capturado
const msgs = (await mp.list()).filter((m) => /S4 prueba/.test(m.Subject) && m.To.some((t) => t.Address.startsWith('ok-')));
const hdr = msgs.length ? await mp.headers(msgs[0].ID) : null;
const url = (hdr?.['List-Unsubscribe']?.[0] ?? '').match(/<(https?:[^>]+)>/)?.[1];
const to = msgs[0]?.To[0]?.Address;
if (url && to) {
  const path = url.replace(/^https?:\/\/[^/]+/, '');
  const cid = q1(`SELECT "contactId" FROM "ContactIdentity" WHERE "valueNormalized"=${lit(to)}`);
  const before = cnt('CommercialConsentEvent', `WHERE action::text='REVOKED' AND "contactId"=${lit(cid)}`);
  const r = await http('POST', path, { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const after = cnt('CommercialConsentEvent', `WHERE action::text='REVOKED' AND "contactId"=${lit(cid)}`);
  check('RED-2.baja', 'una baja con token VÁLIDO se registra aunque Redis esté caído (REVOKED escrito)', r.status < 300 && after === before + 1, `status ${r.status} REVOKED ${before}→${after}`);
  const bad = await http('POST', path.replace(/token=[0-9a-f]{8}/, 'token=00000000'), { text: 'List-Unsubscribe=One-Click', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  check('RED-2.tokeninvalido', 'un token inválido sigue siendo rechazado con Redis caído', bad.status >= 400 && bad.status < 500, `status ${bad.status}`);
} else check('RED-2.baja', 'se dispuso de un correo con token de baja para probar', false, 'sin correo capturado');
void adminA; void sql; void sleep;
process.exitCode = finish('S4-redis-down', process.env.M8_OUT) ? 1 : 0;
