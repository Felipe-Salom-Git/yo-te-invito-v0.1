import { http, login } from './lib.mjs';
const s = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const a = (await login('admin.a@m8-test.invalid')).token;
const snd = (await http('GET', '/marketing/senders', { token: s })).json;
console.log('senders', JSON.stringify(snd).slice(0, 200));
const senderId = (snd.items ?? snd)[0]?.id;
const variants = {
  soloTexto: [{ type: 'paragraph', text: 'Hola mundo' }],
  conBoton: [{ type: 'paragraph', text: 'Hola' }, { type: 'button', label: 'Ir', url: 'https://localhost/eventos' }],
  conLlaves: [{ type: 'paragraph', text: 'Hola {{firstName}}' }],
};
for (const [k, blocks] of Object.entries(variants)) {
  const c = await http('POST', '/marketing/campaigns', { token: s, body: { name: 'probe ' + k + Date.now(), subject: 'Asunto ' + k, senderId, blocks, audience: { kind: 'FILTERS', filters: { population: 'EXTERNAL' } } } });
  const id = c.json?.id;
  const p = await http('GET', `/marketing/campaigns/${id}/confirmation-preview?mode=NOW`, { token: s });
  console.log(k, c.status, p.status, p.json?.code, JSON.stringify(p.json).slice(0, 160));
}
