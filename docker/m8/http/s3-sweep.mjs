// M8-S3 — barrido de regresión: GET de todas las rutas sin parámetros, con cada rol; ningún 5xx.
import fs from 'node:fs';
import { http, login, check, finish, sleep } from './lib.mjs';
const routes = fs.readFileSync(new URL('../routes-snapshot.txt', import.meta.url), 'utf8').split('\n')
  .map((l) => l.match(/^\{(\/[^,]*), GET\}$/)?.[1]).filter((p) => p && !p.includes(':') && !p.includes('*'));
const who = { none: undefined };
for (const [k, e] of Object.entries({ ADMIN: 'admin.a', ADMIN_B: 'admin.b', USER: 'user.a', PRODUCER: 'producer.a', GASTRO: 'gastro.a', HOTEL: 'hotel.a', REFERRER: 'referrer.a', SCANNER: 'scanner.a', MARKETING: null })) {
  if (e) who[k] = (await login(`${e}@m8-test.invalid`)).token;
}
who.MARKETING = (await login('m8.crm', 'M8-Staff-Passw0rd!')).token;
const errors = []; let n = 0; const byStatus = {};
for (const [role, token] of Object.entries(who)) {
  for (const p of routes) {
    if (p.startsWith('/health')) continue;
    const r = await http('GET', p, { token });
    n++; byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    if (r.status === 429) await sleep(300);
    if (r.status >= 500) errors.push(`${role} GET ${p} -> ${r.status} ${r.json?.code ?? r.json?.message ?? ''}`.slice(0, 200));
  }
}
console.log(`peticiones: ${n} sobre ${routes.length} rutas × ${Object.keys(who).length} roles; por estado:`, JSON.stringify(byStatus));
for (const e of errors.slice(0, 40)) console.log('  5xx:', e);
check('REG-SWEEP', `ninguna de ${n} peticiones GET devuelve 5xx (rutas sin parámetros, 10 perfiles)`, errors.length === 0, `${errors.length} errores 5xx`);
process.exitCode = finish('S3-sweep', process.env.M8_OUT) ? 1 : 0;
