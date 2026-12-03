'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
(async () => {
  const b = await chromium.launch({ headless: true });
  const p = await (await b.newContext()).newPage();
  p.on('framenavigated', (f) => { if (f === p.mainFrame()) console.log('  nav ->', f.url()); });
  await p.goto('http://127.0.0.1:3100/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=email]', 'user.a@m8-test.invalid'); await p.fill('input[name=password]', 'M8-test-Passw0rd!');
  await p.click('button[type=submit]');
  for (let i = 0; i < 8; i++) { await p.waitForTimeout(2500); console.log(`t+${(i + 1) * 2.5}s`, p.url()); }
  await p.reload({ waitUntil: 'networkidle' }); console.log('tras recargar:', p.url());
  await b.close();
})();
