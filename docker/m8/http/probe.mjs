import { http, login, PASS } from './lib.mjs';
const a = await login('admin.a@m8-test.invalid');
const c = await http('POST', '/admin/marketing-staff', { token: a.token, body: { username: 'm8.crm', firstName: 'Crm', lastName: 'Staff', password: 'M8-Staff-Passw0rd!' } });
console.log('staff', c.status);
const s = await login('m8.crm', 'M8-Staff-Passw0rd!');
for (const [m, p, tok] of [['POST','/marketing/external-contacts',s.token],['POST','/admin/consent/text-versions',a.token],['POST','/public/subscriptions',undefined],['POST','/marketing/segments',s.token],['POST','/marketing/campaigns',s.token],['POST','/marketing/confirmation-requests',s.token]]) {
  const r = await http(m, p, { token: tok, body: {} });
  console.log(m, p, r.status, JSON.stringify(r.json).slice(0, 600));
}
const t = await http('GET','/public/consent/text',{}); console.log('GET /public/consent/text', t.status, JSON.stringify(t.json).slice(0,200));
