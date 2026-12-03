import { http, login } from './lib.mjs';
const s = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const senderId = (await http('GET', '/marketing/senders', { token: s })).json[0].id;
for (const [k, subject, blocks] of [
  ['asuntoConLlaves', 'Hola {{firstName}} desde M8', [{ type: 'paragraph', text: 'x' }]],
  ['headingYBoton', 'Asunto ok', [{ type: 'heading', text: 'Novedades' }, { type: 'paragraph', text: 'Hola' }, { type: 'button', label: 'Visitar', url: 'https://localhost/eventos' }]],
]) {
  const c = await http('POST', '/marketing/campaigns', { token: s, body: { name: 'p' + k + Date.now(), subject, senderId, blocks, audience: { kind: 'FILTERS', filters: { population: 'EXTERNAL' } } } });
  const p = await http('GET', `/marketing/campaigns/${c.json?.id}/confirmation-preview?mode=NOW`, { token: s });
  console.log(k, c.status, p.status, p.json?.code ?? '');
}
