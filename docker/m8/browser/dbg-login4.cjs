'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await (await b.newContext()).newPage();
  p.on('response', async (r) => {
    if (r.url().includes('/marketing?_rsc')) { const t = await r.text().catch(() => ''); console.log('  RSC', r.status(), 'x-nextjs-redirect=', r.headers()['x-nextjs-redirect'], 'len', t.length, t.slice(0, 160).replace(/\n/g, ' ')); }
  });
  await p.goto('http://127.0.0.1:3100/marketing/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=username]', 'm8.crm'); await p.fill('input[name=password]', 'M8-Staff-Passw0rd!');
  await p.click('button[type=submit]'); await p.waitForTimeout(5000);
  console.log('url', p.url());
  const html = await p.evaluate(async () => { const r = await fetch('/marketing', { headers: { RSC: '1' }, redirect: 'manual' }); return r.status + ' ' + r.type + ' ' + (await r.text()).slice(0, 200); });
  console.log('fetch RSC manual:', html.replace(/\n/g, ' '));
  await b.close();
})();
