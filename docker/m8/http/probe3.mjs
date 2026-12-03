import { http, login, q1 } from './lib.mjs';
const s = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const e = await http('GET', '/marketing/contacts?population=EXTERNAL&limit=1', { token: s });
console.log(Object.keys(e.json), e.json.total, e.json.page, e.json.pageSize);
const id = q1(`SELECT "contactId" FROM "ContactIdentity" WHERE "valueNormalized" LIKE 'ana.nueva.%' ORDER BY "createdAt" DESC LIMIT 1`);
const one = await http('GET', `/marketing/contacts/${id}`, { token: s, raw: true });
console.log(one.text.slice(0, 900));
