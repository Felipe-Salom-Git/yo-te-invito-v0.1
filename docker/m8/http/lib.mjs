// M8 — utilidades de las suites HTTP/SQL (solo contra el entorno local aislado de M8).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';

export const API = process.env.M8_API ?? 'http://127.0.0.1:3101';
export const DB = process.env.M8_DB ?? 'yti_m8_test_upgrade';
export const PASS = 'M8-test-Passw0rd!';
if (!/^http:\/\/127\.0\.0\.1:31\d\d$/.test(API) || !/^yti_m8_test_[a-z0-9_]+$/.test(DB)) {
  console.error('ABORTADO: destino fuera del entorno M8');
  process.exit(1);
}

export function sql(query, db = DB) {
  return execFileSync('docker', ['exec', '-i', 'yti-m8-postgres', 'psql', '-U', 'yti_m8_test', '-d', db, '-At', '-v', 'ON_ERROR_STOP=1', '-F', '|'], {
    input: query, encoding: 'utf8',
  }).trim();
}
export const q1 = (query, db) => sql(query, db).split('\n')[0];
export const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

export function scryptHash(password) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

export async function http(method, path, { token, body, headers = {}, raw, form, text: rawBody } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (rawBody !== undefined) payload = rawBody;
  else if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const t0 = Date.now();
  const res = await fetch(API + path, { method, headers: h, body: payload, redirect: 'manual' });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, json, text: raw ? text : undefined, headers: res.headers, ms: Date.now() - t0 };
}

export const results = [];
export function check(id, desc, ok, detail = '') {
  results.push({ id, desc, ok: Boolean(ok), detail: String(detail).slice(0, 220) });
  if (!ok) console.log(`  ✘ ${id} ${desc} ${detail}`);
}
export const expectStatus = (id, desc, res, ...codes) => check(id, desc, codes.includes(res.status), `got ${res.status} ${res.json?.code ?? res.json?.message ?? ''}`);

export function finish(name, outFile) {
  const pass = results.filter((r) => r.ok).length;
  console.log(`\n${name}: ${pass}/${results.length} PASS, ${results.length - pass} FAIL`);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
  return results.length - pass;
}

export async function login(identifier, password = PASS, extra = {}) {
  const r = await http('POST', '/auth/login', { body: { identifier, password, ...extra } });
  return { ...r, token: r.json?.token, refreshToken: r.json?.refreshToken, user: r.json?.user };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Mailpit (capturador SMTP local; API HTTP en 127.0.0.1:58025) ----
const MP = 'http://127.0.0.1:58025/api/v1';
export const mp = {
  async clear() { await fetch(`${MP}/messages`, { method: 'DELETE' }); },
  async list() { const r = await fetch(`${MP}/messages?limit=500`); return (await r.json()).messages ?? []; },
  async get(id) { return (await fetch(`${MP}/message/${id}`)).json(); },
  async headers(id) { return (await fetch(`${MP}/message/${id}/headers`)).json(); },
  /** Espera hasta que haya un mensaje para `to` (o timeout) y lo devuelve completo. */
  async waitFor(to, { subject, timeout = 20000, since = 0 } = {}) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const m = (await this.list()).find((x) => x.To?.some((t) => t.Address === to) && (!subject || x.Subject.includes(subject)) && Date.parse(x.Created) >= since);
      if (m) return this.get(m.ID);
      await sleep(400);
    }
    return null;
  },
};

// ---- Control del supervisor de la API (docker/m8/api-supervisor.cjs): restart [KEY=VAL ...] | stop
import fsx from 'node:fs';
export async function superviseApi(cmd, ctrl = new URL('../.api-control', import.meta.url), waitHealth = 'http://127.0.0.1:3101/health') {
  fsx.writeFileSync(ctrl, cmd);
  await sleep(2500);
  for (let i = 0; i < 40; i++) { try { const r = await fetch(waitHealth); if (r.ok) return true; } catch { /* aún no */ } await sleep(750); }
  return false;
}
