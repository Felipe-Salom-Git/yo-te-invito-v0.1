'use strict';
/**
 * M8 — Supervisor de `next start` (web o scanner) como tarea controlada. Solo gestiona SU PROPIO proceso hijo; se detiene escribiendo `stop`
 * en docker/m8/.<nombre>-control. Entorno explícito de M8 (API local; Google, Maps y push anulados).
 * Uso: node docker/m8/web-supervisor.cjs web <puerto>   |   node docker/m8/web-supervisor.cjs scanner <puerto>
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const [name, port] = [process.argv[2], process.argv[3]];
const cwd = path.join(ROOT, 'apps', name);
const ctrl = path.join(__dirname, `.${name}-control`);
const env = {
  ...process.env, NODE_ENV: 'production',
  NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:3101', API_PUBLIC_URL: 'http://127.0.0.1:3101',
  NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${port}`, NEXTAUTH_URL: `http://127.0.0.1:${port}`, NEXTAUTH_SECRET: 'm8-test-only-nextauth-secret-0000000000',
  GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', NEXT_PUBLIC_GOOGLE_ENABLED: 'false', NEXT_PUBLIC_GOOGLE_MAPS_API_KEY: '', NEXT_PUBLIC_PAYMENT_PROVIDER_DEFAULT: 'DEMO',
};
fs.writeFileSync(ctrl, '');
const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/.pnpm/node_modules/next/dist/bin/next'), 'start', '-p', port, '-H', '127.0.0.1'].filter(Boolean), { cwd, env, stdio: 'inherit' });
child.on('exit', (c) => { console.log(`[supervisor] ${name} terminó (${c})`); process.exit(0); });
setInterval(() => { let c = ''; try { c = fs.readFileSync(ctrl, 'utf8').trim(); } catch { /* */ } if (c === 'stop') { child.kill(); } }, 1000);
