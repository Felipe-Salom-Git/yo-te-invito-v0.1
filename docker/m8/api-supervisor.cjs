'use strict';
/**
 * M8 — Supervisor de la API de pruebas (tarea controlada de la sesión). Arranca `dist/main.js` con el entorno M8 y lo reinicia/para
 * leyendo órdenes de docker/m8/.api-control (una línea: `restart [KEY=VAL ...]` | `stop`). Solo gestiona SU PROPIO proceso hijo.
 * Uso: node docker/m8/api-supervisor.cjs <logfile> [mail=1] [db=yti_m8_test_upgrade]
 * Ejecuta siempre el guardia de destinos antes de cada arranque.
 */
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const LOG = process.argv[2];
const args = Object.fromEntries(process.argv.slice(3).map((a) => a.split('=')));
const CTRL = path.join(__dirname, args.ctrl || '.api-control');
const DB = args.db || 'yti_m8_test_upgrade';
let child = null; let extra = {};

function envFile(f) {
  const out = {};
  for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/); if (!m) continue;
    out[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}
function start() {
  const env = { ...process.env, ...envFile(path.join(__dirname, 'm8.env')) };
  env.DATABASE_URL = `postgresql://yti_m8_test:m8-test-only-not-a-secret@127.0.0.1:55432/${DB}?schema=public`;
  if (args.mail === '1') Object.assign(env, envFile(path.join(__dirname, 'm8-mail.env')));
  if (args.port) env.PORT = args.port;
  Object.assign(env, extra);
  // guardia: mismo contrato que m8-guard.sh (aborta si algún destino no es de M8)
  try { execFileSync('bash', [path.join(__dirname, 'm8-guard.sh')], { env, stdio: 'pipe' }); } catch (e) { console.error('GUARDIA FALLÓ:', String(e.stdout || e.message).slice(0, 200)); process.exit(2); }
  const out = fs.openSync(LOG, 'a');
  child = spawn(process.execPath, ['dist/main.js'], { cwd: path.join(ROOT, 'apps/api'), env, stdio: ['ignore', out, out] });
  console.log(`[supervisor] API pid=${child.pid} extra=${JSON.stringify(Object.keys(extra))}`);
  child.on('exit', (c) => { console.log(`[supervisor] API terminó (${c})`); child = null; });
}
function stop() { return new Promise((res) => { if (!child) return res(); child.once('exit', () => res()); child.kill(); setTimeout(res, 8000); }); }
(async () => {
  fs.writeFileSync(CTRL, '');
  start();
  setInterval(async () => {
    let cmd = ''; try { cmd = fs.readFileSync(CTRL, 'utf8').trim(); } catch { /* */ }
    if (!cmd) return; fs.writeFileSync(CTRL, '');
    const [verb, ...kv] = cmd.split(/\s+/);
    if (verb === 'stop') { await stop(); console.log('[supervisor] parado por orden'); process.exit(0); }
    if (verb === 'restart') { extra = Object.fromEntries(kv.map((a) => a.split('='))); await stop(); start(); }
  }, 1000);
})();
process.on('SIGTERM', () => { if (child) child.kill(); process.exit(0); });
