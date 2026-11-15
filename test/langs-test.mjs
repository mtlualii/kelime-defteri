import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('/opt/node-tools/node_modules/playwright');
const pick = async (pg, l) => { if (!(await pg.$eval('#langDD', (d) => d.open))) await pg.click('#langDD > summary'); await pg.click('#langToggles button[data-l="' + l + '"]'); };
await fetch('http://127.0.0.1:8787/api/settings', { method: 'POST', headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: JSON.stringify({ langs: ['en', 'de', 'tr'] }) });   // start from the defaults
const b = await chromium.launch(); const errs = [];
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'tr-TR' });
const p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => { localStorage.setItem('kd.token', 'test-sifre'); window.__said = []; const S = window.SpeechSynthesisUtterance; window.speechSynthesis.speak = (u) => window.__said.push([u.text, u.lang]); });
await p.goto('http://127.0.0.1:8787/', { waitUntil: 'networkidle' });
assert.equal(await p.$('#langSel'), null, 'source-language picker removed');
// result form: example speaker reads the field
await p.fill('#term', 'Gelassenheit'); await p.click('#translateBtn'); await p.waitForSelector('#result:not([hidden])');
await p.click('.spk[data-from="#rEx-de"]');
let said = await p.evaluate(() => window.__said); assert.equal(said.at(-1)[0], 'Sie begegnete dem mit Gelassenheit.'); assert.match(said.at(-1)[1], /^de/);
await p.click('#cancelBtn');
// turn German off in settings
await p.goto('http://127.0.0.1:8787/#ayarlar'); await pick(p, 'de');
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
await p.goto('http://127.0.0.1:8787/#ayarlar'); await pick(p, 'en'); await pick(p, 'tr');
assert.equal(await p.textContent('.brand small'), 'TR');
await pick(p, 'de'); await pick(p, 'en');
assert.equal(await p.textContent('.brand small'), 'EN · DE · TR');
await b.close(); if (errs.length) { console.log(errs); process.exit(1); } console.log('langs OK');
// pick Spanish: new words get it, old words can be completed
{
  const b2 = await chromium.launch(); const c2 = await b2.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'tr-TR' });
  const q = await c2.newPage(); const errs2 = []; q.on('pageerror', (e) => errs2.push(e.message));
  await q.addInitScript(() => localStorage.setItem('kd.token', 'test-sifre'));
  await q.goto('http://127.0.0.1:8787/#ayarlar', { waitUntil: 'networkidle' });
  assert.equal(await q.locator('#langToggles button').count(), 12, '12 languages offered');
  await pick(q, 'es');
  assert.equal(await q.textContent('.brand small'), 'EN · ES · DE · TR');
  assert.equal(await q.isVisible('#fillBtn'), true, 'fill button offered');
  await q.click('.sethead h2'); assert.equal(await q.$eval('#langDD', (d) => d.open), false, 'outside tap closes the menu');
  await q.click('#langDD > summary'); await q.screenshot({ path: 'test/out/langs-dropdown.png' }); await q.click('.sethead h2');
  await q.screenshot({ path: 'test/out/langs-12.png' });
  await q.click('#fillBtn'); await q.waitForFunction(() => /tamamlandı/.test(document.querySelector('#toast').textContent), null, { timeout: 15000 });
  const filled = await q.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.filter((w) => w.es).length); console.log('words with es:', filled);
  assert.ok(filled >= 5);
  await q.goto('http://127.0.0.1:8787/', { waitUntil: 'networkidle' });
  await q.fill('#term', 'Gelassenheit'); await q.click('#translateBtn'); await q.waitForSelector('#result:not([hidden])');
  assert.equal(await q.inputValue('#r-es'), 'es:serenity');
  await q.screenshot({ path: 'test/out/langs-result-es.png', fullPage: true });
  await q.click('#saveBtn'); await q.waitForTimeout(500);
  const saved = await q.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.find((w) => w.term === 'die Gelassenheit')); assert.equal(saved.es, 'es:serenity'); assert.ok(saved.example.es);
  const me = await (await fetch('http://127.0.0.1:8787/api/me', { headers: { authorization: 'Bearer test-sifre' } })).json();
  assert.deepEqual(me.settings.langs, ['en', 'es', 'de', 'tr'], 'server knows the languages');
  // reset asks first
  await q.goto('http://127.0.0.1:8787/#ayarlar'); await q.click('#resetBtn');
  assert.equal(await q.isVisible('#resetAsk'), true, 'asks before resetting');
  await q.screenshot({ path: 'test/out/reset-ask.png' });
  await q.click('#resetNo'); assert.equal(await q.isVisible('#resetAsk'), false);
  assert.equal(await q.isVisible('#testPushBtn'), false);
  await pick(q, 'es');
  await b2.close(); if (errs2.length) { console.log(errs2); process.exit(1); } console.log('12 langs OK');
}
