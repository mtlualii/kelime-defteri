import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('/opt/node-tools/node_modules/playwright');
const b = await chromium.launch(); const errs = [];
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'tr-TR' });
const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { localStorage.setItem('kd.token', 'test-sifre'); window.__said = []; const S = window.SpeechSynthesisUtterance; window.speechSynthesis.speak = (u) => window.__said.push([u.text, u.lang]); });
await p.goto('http://127.0.0.1:8787/', { waitUntil: 'networkidle' });
assert.equal(await p.$('#langSel'), null, 'source-language picker removed');
// result form: example speaker reads the field
await p.fill('#term', 'Gelassenheit'); await p.click('#translateBtn'); await p.waitForSelector('#result:not([hidden])');
await p.click('.spk[data-from="#rExDe"]');
let said = await p.evaluate(() => window.__said); assert.equal(said.at(-1)[0], 'Sie begegnete dem mit Gelassenheit.'); assert.match(said.at(-1)[1], /^de/);
await p.click('#cancelBtn');
// turn German off in settings
await p.goto('http://127.0.0.1:8787/#ayarlar'); await p.click('#langToggles button[data-l="de"]');
assert.equal(await p.textContent('.brand small'), 'EN · TR');
await p.screenshot({ path: 'test/out/langs-settings.png' });
await p.goto('http://127.0.0.1:8787/#liste'); await p.waitForTimeout(300);
assert.equal(await p.locator('#all [data-lg="de"]').first().isVisible(), false, 'German hidden in list');
await p.locator('#all .word .term').first().click(); await p.waitForTimeout(200);
await p.locator('#all .word.open .exline .spk').first().click();
said = await p.evaluate(() => window.__said); console.log('list example spoken:', said.at(-1));
await p.screenshot({ path: 'test/out/langs-list.png' });
// review asks only EN/TR
await p.goto('http://127.0.0.1:8787/#tekrar'); await p.waitForTimeout(300);
const sb = await p.$('#startBtn') || await p.$('#aheadBtn'); await sb.click(); await p.waitForSelector('#writeBox input');
const asks = await p.$$eval('#writeBox input', (xs) => xs.map((x) => x.dataset.l)); console.log('asks:', asks); assert.ok(!asks.includes('de'));
// can't turn all off
await p.goto('http://127.0.0.1:8787/#ayarlar'); await p.click('#langToggles button[data-l="en"]'); await p.click('#langToggles button[data-l="tr"]');
assert.equal(await p.textContent('.brand small'), 'TR');
await p.click('#langToggles button[data-l="de"]'); await p.click('#langToggles button[data-l="en"]');
assert.equal(await p.textContent('.brand small'), 'EN · DE · TR');
await b.close(); if (errs.length) { console.log(errs); process.exit(1); } console.log('langs OK');
