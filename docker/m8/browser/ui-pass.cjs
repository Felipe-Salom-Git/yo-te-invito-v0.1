'use strict';
/**
 * M8-S4 — recorrido de navegador REAL (Chromium del Playwright ya instalado en el repositorio; no se instala nada).
 * Solo contra http://127.0.0.1:3100 (web M8) y la API M8. Registra: estado, errores de consola, peticiones a hosts externos (debe haber 0),
 * desborde horizontal en 360 px, controles sin nombre accesible y capturas en la carpeta de salida.
 * Uso: node docker/m8/browser/ui-pass.cjs <carpetaSalida>
 */
const path = require('path');
const fs = require('fs');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
const OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const WEB = 'http://127.0.0.1:3100';
const results = [];
const rec = (id, desc, ok, detail = '') => { results.push({ id, desc, ok: !!ok, detail: String(detail).slice(0, 240) }); if (!ok) console.log(`  ✘ ${id} ${desc} ${detail}`); };

const ROUTES = ['/marketing', '/marketing/contactos', '/marketing/segmentos', '/marketing/destinatarios', '/marketing/nuevo-contacto', '/marketing/importaciones', '/marketing/importaciones/nueva',
  '/marketing/campanas', '/marketing/campanas/nueva', '/marketing/plantillas', '/marketing/remitentes', '/marketing/calendario', '/marketing/resultados', '/marketing/metricas'];
const PUBLIC = ['/', '/suscribirme', '/register', '/login', '/marketing/login'];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const external = new Set();
  const attach = (page, label) => {
    const errs = [];
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 140)); });
    page.on('pageerror', (e) => errs.push('pageerror: ' + String(e).slice(0, 140)));
    page.on('request', (rq) => { const u = new URL(rq.url()); if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol.startsWith('http')) external.add(`${label}: ${u.hostname}`); });
    return errs;
  };
  async function inspect(page, route, tag) {
    const errs = [];
    const onC = (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); };
    page.on('console', onC);
    const resp = await page.goto(WEB + route, { waitUntil: 'networkidle', timeout: 45000 }).catch((e) => ({ status: () => 'ERR ' + e.message.slice(0, 60) }));
    await page.waitForTimeout(400);
    const info = await page.evaluate(() => {
      const unnamedBtn = [...document.querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent || b.getAttribute('title') || '').trim()).length;
      const unlabeled = [...document.querySelectorAll('input:not([type=hidden]),select,textarea')].filter((i) => !(i.getAttribute('aria-label') || i.getAttribute('aria-labelledby') || (i.id && document.querySelector(`label[for="${i.id}"]`)) || i.closest('label') || i.getAttribute('title'))).length;
      return { overflow: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelectorAll('h1').length, main: document.querySelectorAll('main').length, unnamedBtn, unlabeled, text: document.body.innerText.slice(0, 80).replace(/\s+/g, ' '), url: location.pathname };
    });
    await page.screenshot({ path: path.join(OUT, `${tag}${route.replace(/\W+/g, '_')}.png`), fullPage: false }).catch(() => {});
    page.off('console', onC);
    return { status: typeof resp.status === 'function' ? resp.status() : resp, info, errs };
  }

  // ---- Públicas (sin sesión) en escritorio y 360 px
  for (const [label, vp] of [['desktop', { width: 1280, height: 800 }], ['m360', { width: 360, height: 740 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage(); attach(page, label);
    for (const r of PUBLIC) {
      const x = await inspect(page, r, `pub_${label}`);
      rec(`UI-PUB.${label}.${r}`, `${r} (${label}) carga sin error de servidor`, x.status === 200 || x.status === 304, `status ${x.status} errores consola ${x.errs.length}`);
      if (label === 'm360') rec(`UI-RESP.${r}`, `${r} sin desborde horizontal a 360 px`, x.info.overflow <= 1, `desborde ${x.info.overflow}px`);
    }
    await ctx.close();
  }

  // ---- Login MARKETING + recorrido del portal
  for (const [label, vp] of [['desktop', { width: 1280, height: 800 }], ['m360', { width: 360, height: 740 }]]) {
    const ctx = await browser.newContext({ viewport: vp });
    const page = await ctx.newPage(); attach(page, label + '-portal');
    await page.goto(WEB + '/marketing/login', { waitUntil: 'networkidle' });
    await page.fill('input[name=username]', 'm8.crm');
    await page.fill('input[name=password]', 'M8-Staff-Passw0rd!');
    await Promise.all([page.waitForURL(/\/marketing(\/)?(\?.*)?$/, { timeout: 30000 }).catch(() => {}), page.click('button[type=submit]')]);
    await page.waitForTimeout(1500);
    rec(`UI-LOGIN.${label}`, `login de MARKETING (${label}) entra al portal`, /\/marketing\/?$/.test(new URL(page.url()).pathname), page.url());
    for (const r of ROUTES) {
      const x = await inspect(page, r, `portal_${label}`);
      const ok = (x.status === 200 || x.status === 304) && new URL(page.url()).pathname === r;
      rec(`UI-PORTAL.${label}.${r}`, `${r} (${label}) renderiza sin redirección ni error`, ok, `status ${x.status} url ${x.info.url} "${x.info.text.slice(0, 40)}" errores ${x.errs.length}`);
      rec(`UI-A11Y.${label}.${r}`, `${r} (${label}): 1 <h1>, ≤1 <main>, sin botones ni campos sin nombre`, x.info.h1 === 1 && x.info.main <= 1 && x.info.unnamedBtn === 0 && x.info.unlabeled === 0, `h1=${x.info.h1} main=${x.info.main} btnSinNombre=${x.info.unnamedBtn} camposSinEtiqueta=${x.info.unlabeled}`);
      if (label === 'm360') rec(`UI-RESP.${r}`, `${r} sin desborde horizontal a 360 px`, x.info.overflow <= 1, `desborde ${x.info.overflow}px`);
    }
    await ctx.close();
  }
  rec('UI-ISO', 'ninguna petición del navegador salió hacia hosts externos (aislamiento)', external.size === 0, [...external].join(', ').slice(0, 200));
  await browser.close();
  const pass = results.filter((r) => r.ok).length;
  console.log(`UI-pass: ${pass}/${results.length} PASS, ${results.length - pass} FAIL`);
  fs.writeFileSync(path.join(OUT, 'ui-pass.json'), JSON.stringify(results, null, 1));
})().catch((e) => { console.error('ERROR', e); process.exit(1); });
