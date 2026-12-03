'use strict';
/**
 * M8-S4 — flujos de navegador REALES: editor y vista previa de campañas (iframe sandbox/CSP), doble opt-in público (/suscribirme →
 * /confirmar-suscripcion con el token del correo capturado en Mailpit), métricas (6 pestañas) y baja pública.
 * Solo contra la web M8 (127.0.0.1:3100), la API M8 y Mailpit local. Uso: node ui-flows.cjs <carpetaSalida>
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
const OUT = process.argv[2]; fs.mkdirSync(OUT, { recursive: true });
const WEB = process.env.M8_WEB || 'http://127.0.0.1:3100'; const MP = 'http://127.0.0.1:58025/api/v1';
const results = [];
const rec = (id, desc, ok, detail = '') => { results.push({ id, desc, ok: !!ok, detail: String(detail).slice(0, 260) }); console.log(`${ok ? '✔' : '✘'} ${id} ${desc} ${ok ? '' : detail}`); };
const sql = (q) => execFileSync('docker', ['exec', '-i', 'yti-m8-postgres', 'psql', '-U', 'yti_m8_test', '-d', 'yti_m8_test_upgrade', '-At'], { input: q, encoding: 'utf8' }).trim();
const tag = Date.now().toString(36);

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const external = new Set();
  page.on('request', (rq) => { const u = new URL(rq.url()); if (u.protocol.startsWith('http') && !['127.0.0.1', 'localhost'].includes(u.hostname)) external.add(u.hostname); });
  const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 120)));

  // ---- Login (la redirección cliente no ocurre: ver hallazgo; se entra recargando)
  await page.goto(WEB + '/marketing/login', { waitUntil: 'networkidle' });
  await page.fill('input[name=username]', 'm8.crm'); await page.fill('input[name=password]', 'M8-Staff-Passw0rd!');
  await page.click('button[type=submit]');
  const t0 = Date.now(); let redirected = false;
  while (Date.now() - t0 < 12000) { if (!new URL(page.url()).pathname.includes('/login')) { redirected = true; break; } await page.waitForTimeout(500); }
  rec('UI-LOGIN.redir', 'tras iniciar sesión como MARKETING el navegador entra solo al portal (≤12 s, sin recargar)', redirected, `url ${page.url()}`);
  await page.goto(WEB + '/marketing', { waitUntil: 'networkidle' });
  rec('UI-LOGIN.portal', 'con la sesión abierta, /marketing muestra el portal', new URL(page.url()).pathname === '/marketing');

  // ---- Editor y vista previa
  await page.goto(WEB + '/marketing/campanas/nueva', { waitUntil: 'networkidle' });
  await page.getByLabel(/nombre interno/i).fill('Editor UI ' + tag);
  await page.click('text=Crear borrador'); await page.waitForTimeout(3500);
  const cid = page.url().split('/').pop();
  await page.goto(`${WEB}/marketing/campanas/${cid}/editar`, { waitUntil: 'networkidle' });
  await page.click('button:has-text("+ Párrafo")');
  const ta = page.locator('textarea').first();
  await ta.fill('Hola {{firstName}} <script>window.__pwned=1</script> & 5 > 3');
  await page.click('button:has-text("Guardar cambios")'); await page.waitForTimeout(1500);
  const saved = sql(`SELECT blocks::text FROM "MarketingCampaign" WHERE id='${cid}'`);
  rec('UI-EDIT.save', 'el editor guarda el bloque de párrafo en la campaña (BD)', /paragraph/.test(saved), saved.slice(0, 100));
  await page.goto(`${WEB}/marketing/campanas/${cid}`, { waitUntil: 'networkidle' });
  await page.click('button:has-text("Generar vista previa")'); await page.waitForSelector('iframe', { timeout: 15000 }).catch(() => {});
  const ifr = await page.evaluate(() => { const f = document.querySelector('iframe'); return f ? { sandbox: f.getAttribute('sandbox'), srcdoc: f.srcdoc || '', src: f.getAttribute('src') || '', title: f.title } : null; });
  rec('UI-PREV.exists', 'la vista previa se muestra en un iframe', !!ifr, JSON.stringify(ifr)?.slice(0, 120));
  if (ifr) {
    const sb = (ifr.sandbox ?? '');
    rec('UI-PREV.sandbox', 'iframe con sandbox SIN allow-scripts ni allow-same-origin ni allow-top-navigation', ifr.sandbox !== null && !/allow-scripts|allow-same-origin|allow-top-navigation|allow-popups/.test(sb), `sandbox="${sb}"`);
    rec('UI-PREV.csp', 'el documento de la vista previa declara CSP restrictiva (default-src none / sin script)', /Content-Security-Policy/i.test(ifr.srcdoc) && /(default-src 'none'|script-src 'none')/i.test(ifr.srcdoc), ifr.srcdoc.slice(0, 160).replace(/\s+/g, ' '));
    rec('UI-PREV.escape', 'el texto con <script> y & se muestra escapado en la vista previa', !/<script>window\.__pwned/.test(ifr.srcdoc) && /&lt;script&gt;/.test(ifr.srcdoc), '');
    const pw = await page.evaluate(() => window.__pwned ?? null);
    rec('UI-PREV.noexec', 'no se ejecutó ningún script de la campaña en la página (window.__pwned vacío)', pw === null);
    let crossOrigin = false; try { crossOrigin = await page.evaluate(() => { const f = document.querySelector('iframe'); try { return !!f.contentWindow.document.body; } catch { return false; } }); } catch { /* */ }
    rec('UI-PREV.isolated', 'la página padre NO puede leer el documento del iframe (origen aislado)', crossOrigin === false);
    await page.screenshot({ path: path.join(OUT, 'preview_desktop.png') });
    await page.click('button:has-text("Móvil")').catch(() => {});
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, 'preview_mobile.png') });
  }

  // ---- Doble opt-in público de punta a punta (navegador + Mailpit)
  const pub = await ctx.newPage();
  await fetch(`${MP}/messages`, { method: 'DELETE' });
  const email = `ui.doi.${tag}@m8-test.invalid`;
  await pub.goto(WEB + '/suscribirme', { waitUntil: 'networkidle' });
  await pub.fill('input[type=email]', email);
  const boxes = pub.locator('input[type=checkbox]'); const checked0 = await boxes.first().isChecked();
  rec('UI-DOI.unchecked', 'la casilla de solicitud NO viene premarcada', checked0 === false);
  await boxes.first().check();
  await pub.click('button:has-text("Pedir mi suscripción")'); await pub.waitForTimeout(2500);
  const body1 = await pub.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
  rec('UI-DOI.request', 'la solicitud muestra una respuesta neutra de recepción', /recib|revis|correo|enviamos|si .* corresponde/i.test(body1), body1.slice(0, 160));
  let token = null;
  for (let i = 0; i < 20 && !token; i++) {
    const list = await (await fetch(`${MP}/messages?limit=50`)).json();
    const m = list.messages.find((x) => x.To.some((t) => t.Address === email));
    if (m) { const full = await (await fetch(`${MP}/message/${m.ID}`)).json(); token = (full.Text + full.HTML).match(/#t=([A-Za-z0-9_-]{43})/)?.[1] ?? null; }
    if (!token) await new Promise((r) => setTimeout(r, 700));
  }
  rec('UI-DOI.mail', 'llega el correo de confirmación con enlace #t=…', !!token);
  if (token) {
    const conf = await ctx.newPage();
    const refs = []; conf.on('request', (rq) => { if (rq.url().startsWith('http://127.0.0.1:3100/') ) refs.push(rq.headers()['referer'] ?? ''); });
    await conf.goto(`${WEB}/confirmar-suscripcion#t=${token}`, { waitUntil: 'networkidle' }); await conf.waitForTimeout(1500);
    const hash = await conf.evaluate(() => location.hash);
    rec('UI-DOI.hash', 'el token desaparece de la barra de direcciones tras cargar la página', hash === '' || !hash.includes('t='), `hash="${hash.slice(0, 20)}"`);
    const robots = await conf.evaluate(() => ({ robots: document.querySelector('meta[name=robots]')?.content ?? '', ref: document.querySelector('meta[name=referrer]')?.content ?? '' }));
    rec('UI-DOI.meta', 'página noindex y referrer no-referrer', /noindex/.test(robots.robots) && /no-referrer/.test(robots.ref), JSON.stringify(robots));
    const granted0 = sql(`SELECT count(*) FROM "CommercialConsentEvent" e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='GRANTED' AND i."valueNormalized"='${email}'`);
    rec('UI-DOI.noauto', 'abrir el enlace NO confirma por sí solo', granted0 === '0', `GRANTED=${granted0}`);
    rec('UI-DOI.noleak', 'ninguna petición de la página llevó el token en la URL o el Referer', refs.every((r) => !r.includes(token)));
    const inputs = await conf.evaluate(() => [...document.querySelectorAll('input')].map((i) => `${i.type}:${i.name || i.id}`));
    await conf.fill('input[type=date]', '1990-05-10').catch(() => {});
    const cb = conf.locator('input[type=checkbox]').first(); if (await cb.count()) await cb.check();
    await conf.click('button[type=submit], button:has-text("Confirmar")').catch(() => {});
    await conf.waitForTimeout(2500);
    const granted1 = sql(`SELECT count(*) FROM "CommercialConsentEvent" e JOIN "ContactIdentity" i ON i.id=e."identityId" WHERE e.action::text='GRANTED' AND i."valueNormalized"='${email}'`);
    rec('UI-DOI.confirm', 'completar fecha y aceptación en la página registra UN GRANTED', granted1 === '1', `GRANTED=${granted1} campos=${inputs.join(',')} texto="${(await conf.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 120)}"`);
    await conf.screenshot({ path: path.join(OUT, 'doi_confirm.png') });
    // móvil
    const mob = await browser.newContext({ viewport: { width: 360, height: 740 } }); const mp = await mob.newPage();
    await mp.goto(WEB + '/suscribirme', { waitUntil: 'networkidle' });
    const ov = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    rec('UI-DOI.m360', '/suscribirme sin desborde horizontal a 360 px', ov <= 1, `${ov}px`);
    await mob.close();
  }

  // ---- Métricas: 6 pestañas y estado en la URL
  await page.goto(WEB + '/marketing/metricas', { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim()));
  rec('UI-MET.tabs', 'la pantalla de métricas muestra las 6 pestañas', tabs.length === 6, tabs.join(' | '));
  for (let i = 0; i < tabs.length; i++) {
    await page.locator('[role=tab]').nth(i).click(); await page.waitForTimeout(1800);
    const txt = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
    rec(`UI-MET.tab${i}`, `pestaña «${tabs[i]}» carga sin error visible`, !/Error|No se pudo/i.test(txt.slice(0, 600)) || /Reintentar/.test(txt) === false, `url ${new URL(page.url()).search}`);
    if (i === 0) await page.screenshot({ path: path.join(OUT, 'metricas_contactos.png') });
  }
  rec('UI-MET.url', 'la pestaña activa queda en la URL (?tab=)', /tab=/.test(page.url()), page.url());
  rec('UI-ISO2', 'ninguna petición del navegador salió hacia hosts externos', external.size === 0, [...external].join(','));
  rec('UI-ERR', 'sin errores de página (pageerror) durante los flujos', pageErrors.length === 0, pageErrors.join(' | '));
  await browser.close();
  const pass = results.filter((r) => r.ok).length;
  console.log(`UI-flows: ${pass}/${results.length} PASS, ${results.length - pass} FAIL`);
  fs.writeFileSync(path.join(OUT, 'ui-flows.json'), JSON.stringify(results, null, 1));
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
