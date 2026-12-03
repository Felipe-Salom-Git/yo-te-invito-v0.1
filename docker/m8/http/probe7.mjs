import { http, login, q1 } from './lib.mjs';
const s = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const id = q1(`SELECT "contactId" FROM "ContactIdentity" WHERE "valueNormalized" LIKE 'pub1.%' ORDER BY "createdAt" DESC LIMIT 1`);
const f = await http('GET', `/marketing/contacts/${id}`, { token: s });
console.log(f.status, JSON.stringify(f.json?.channels), f.json?.code);
