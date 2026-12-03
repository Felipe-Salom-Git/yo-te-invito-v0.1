'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await (await b.newContext()).newPage();
  p.on('response', (r) => { if (!r.url().includes('_next/static')) console.log('  ', r.status(), r.request().method(), r.url().slice(0, 110)); });
  p.on('console', (m) => { if (m.type() === 'error') console.log('  consola:', m.text().slice(0, 160)); });
  await p.goto('http://127.0.0.1:3100/marketing/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=username]', 'm8.crm'); await p.fill('input[name=password]', 'M8-Staff-Passw0rd!');
  await p.click('button[type=submit]'); await p.waitForTimeout(6000);
  console.log('URL final', p.url()); console.log((await p.evaluate(() => document.body.innerText)).slice(0, 300).replace(/\s+/g, ' '));
  await b.close();
})();
