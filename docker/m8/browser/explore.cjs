'use strict';
const path = require('path');
const { chromium } = require(path.resolve(__dirname, '../../../node_modules/@playwright/test'));
const WEB = 'http://127.0.0.1:3100';
(async () => {
  const b = await chromium.launch({ headless: true });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(WEB + '/marketing/login', { waitUntil: 'networkidle' });
  await p.fill('input[name=username]', 'm8.crm'); await p.fill('input[name=password]', 'M8-Staff-Passw0rd!');
  await p.click('button[type=submit]');
  await p.waitForTimeout(3000); await p.goto(WEB + '/marketing', { waitUntil: 'networkidle' });
  for (const r of process.argv.slice(2)) {
    await p.goto(WEB + r, { waitUntil: 'networkidle' }); await p.waitForTimeout(800);
    const d = await p.evaluate(() => ({
      buttons: [...document.querySelectorAll('button')].map((x) => (x.getAttribute('aria-label') || x.textContent).trim().slice(0, 40)).filter(Boolean).slice(0, 40),
      inputs: [...document.querySelectorAll('input,select,textarea')].map((x) => `${x.tagName.toLowerCase()}[${x.type || ''}]:${x.name || x.id || x.getAttribute('aria-label') || ''}`).slice(0, 30),
      iframes: [...document.querySelectorAll('iframe')].map((f) => ({ sandbox: f.getAttribute('sandbox'), title: f.title, src: !!f.src, srcdoc: !!f.srcdoc })),
      headings: [...document.querySelectorAll('h1,h2,h3')].map((h) => h.tagName + ':' + h.textContent.trim().slice(0, 40)).slice(0, 8),
      mains: document.querySelectorAll('main').length,
    }));
    console.log(r, JSON.stringify(d));
  }
  await b.close();
})();
