'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await (await b.newContext()).newPage();
  p.on('console', (m) => console.log('  [consola]', m.type(), m.text().slice(0, 160)));
  p.on('pageerror', (e) => console.log('  [pageerror]', String(e).slice(0, 200)));
  await p.goto('http://127.0.0.1:3100/marketing/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=username]', 'm8.crm'); await p.fill('input[name=password]', 'M8-Staff-Passw0rd!');
  await p.click('button[type=submit]'); await p.waitForTimeout(4000);
  console.log('tras 4 s:', p.url());
  await p.evaluate(() => window.next && window.next.router && window.next.router.push('/marketing'));
  await p.waitForTimeout(4000); console.log('tras router.push manual:', p.url());
  await p.click('a[href="/marketing"]').catch(() => console.log('  (sin enlace /marketing visible)'));
  await p.waitForTimeout(3000); console.log('tras clic en enlace:', p.url());
  await b.close();
})();
