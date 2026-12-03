'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
const WEB = 'http://127.0.0.1:3100';
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await p.goto(WEB + '/marketing/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=username]', 'm8.crm'); await p.fill('input[name=password]', 'M8-Staff-Passw0rd!');
  await p.click('button[type=submit]'); await p.waitForTimeout(3000);
  await p.goto(WEB + '/marketing/campanas/nueva', { waitUntil: 'networkidle' });
  await p.fill('input#nombre-interno, input[type=text]', 'Editor UI ' + Date.now());
  await p.click('text=Crear borrador'); await p.waitForTimeout(3500);
  console.log('URL', p.url()); const cid = p.url().split('/').pop(); await p.goto(WEB + '/marketing/campanas/' + cid + '/editar', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200);
  const d = await p.evaluate(() => ({
    buttons: [...document.querySelectorAll('button')].map((x) => (x.getAttribute('aria-label') || x.textContent).trim().slice(0, 36)).filter(Boolean).slice(0, 50),
    inputs: [...document.querySelectorAll('input,select,textarea')].map((x) => `${x.tagName.toLowerCase()}[${x.type || ''}]:${x.name || x.id || x.getAttribute('aria-label') || ''}`).slice(0, 25),
    iframes: [...document.querySelectorAll('iframe')].map((f) => ({ sandbox: f.getAttribute('sandbox'), title: f.title, srcdocLen: (f.srcdoc || '').length })),
  }));
  console.log(JSON.stringify(d));
  await b.close();
})();
