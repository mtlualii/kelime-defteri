// Fixes from the full app review (v43, Ali 2026-12-28):
// review start text matches the real ladder; app name not cut off in the header on phones; a background
// update (backup sync) keeps open cards open and an open Edit form with what you typed; Edit doesn't jump
// the keyboard to the meaning-hint field; meaning hint without double brackets; long words get lang= for
// hyphenation; "press 1 · 2" hidden on touch phones; more than 20 words in "Add several" keeps the rest.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const BASE = 'http://127.0.0.1:8787';
const OWNER = 'test-sifre';
const call = async (method, path, body) => (await fetch(BASE + path, { method, headers: { authorization: 'Bearer ' + OWNER, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
const today = new Date().toISOString().slice(0, 10);
const base = { example: {}, createdAt: '2026-12-20T10:00:00Z', updatedAt: '2026-12-20T10:00:00Z', ease: 2.5, posChecked: true, senseV: 3, familyV: 2, family: [] };
const words = [
  { ...base, id: 'w1', lang: 'de', term: 'schlendern', de: 'schlendern', en: 'to stroll', tr: 'gezinmek', pos: 'verb', sense: 'gemächlich gehen (zum Vergnügen)', due: today, interval: 0, reps: 0, example: { de: 'Wir schlendern.', en: 'We stroll.', tr: 'Geziniyoruz.' } },
  { ...base, id: 'w2', lang: 'de', term: 'die Unabhängigkeitserklärung', de: 'die Unabhängigkeitserklärung', en: 'declaration of independence', tr: 'bağımsızlık bildirgesi', pos: 'noun', due: today, interval: 0, reps: 0 },
  { ...base, id: 'w3', lang: 'tr', term: 'kaldıraç', de: 'der Hebel', en: 'lever', tr: 'kaldıraç', pos: 'noun', due: '2099-01-01', interval: 3, reps: 2 },
];
const browser = await chromium.launch();
const errors = [];
async function page(width, opts = { hasTouch: true, isMobile: true }) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, ...opts });
  await ctx.addInitScript(([words, t]) => { if (!sessionStorage.getItem('x')) { sessionStorage.setItem('x', '1'); localStorage.setItem('kd.token', t); localStorage.setItem('kd.seeded', '1'); localStorage.setItem('kd.nudge', '1'); localStorage.setItem('kd.data', JSON.stringify({ words, days: {} })); } }, [words, OWNER]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}

// ---- header: the whole app name fits at 390 and 320 px
for (const w of [390, 360, 320]) {
  const p = await page(w);
  await p.goto(BASE + '/#ekle'); await p.waitForSelector('#recent .word');
  const fit = await p.$eval('.brand .bt', (e) => ({ sw: e.scrollWidth, cw: e.clientWidth, right: e.getBoundingClientRect().right, gear: document.querySelector('#gearBtn').getBoundingClientRect().left }));
  assert.ok(fit.sw <= fit.cw + 1, `app name cut off at ${w}px: ${JSON.stringify(fit)}`);
  assert.ok(fit.right <= fit.gear, `app name runs under the gear at ${w}px`);
  await p.context().close();
}

// ---- first open, no password yet: the Connect button stays inside the card (v44)
for (const w of [390, 320]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 }, hasTouch: true, isMobile: true });
  const fp = await ctx.newPage(); fp.on('pageerror', (e) => errors.push(e.message));
  await fp.goto(BASE + '/'); await fp.waitForSelector('#tokenCard:not([hidden])');
  const box = await fp.evaluate(() => { const b = document.querySelector('#tokenForm .btn'), c = document.querySelector('#tokenCard'); return { sw: b.scrollWidth, cw: b.clientWidth, right: b.getBoundingClientRect().right, card: c.getBoundingClientRect().right }; });
  assert.ok(box.sw <= box.cw + 1 && box.right <= box.card, `Connect button cut off at ${w}px: ${JSON.stringify(box)}`);
  await ctx.close();
}

const p = await page(390);
await p.goto(BASE + '/#ekle'); await p.waitForSelector('#recent .word[data-id="w1"]');
// ---- meaning hint: no brackets inside brackets; lang attribute for hyphenation
assert.equal(await p.textContent('#recent .word[data-id="w1"] .sense'), 'gemächlich gehen, zum Vergnügen');
assert.equal(await p.getAttribute('#recent .word[data-id="w2"] .term .hy', 'lang'), 'de');

// ---- review start text: the real ladder, and a miss comes back tomorrow
await p.goto(BASE + '/#tekrar'); await p.waitForSelector('#startBtn');
const intro = await p.textContent('#rev');
assert.match(intro, /A word you miss comes back tomorrow/);
assert.match(intro, /1, 3, 7, 15, 30, 60, 120, 365 days/);
assert.doesNotMatch(intro, /same round|14, 30/);
await p.click('#startBtn');
assert.equal(await p.getAttribute('#rev .big', 'lang'), 'de');
await p.fill('#writeBox input[data-l="en"]', 'to stroll'); await p.fill('#writeBox input[data-l="tr"]', 'gezinmek');
await p.click('#writeBox button[type=submit]'); await p.waitForSelector('#okBtn');
assert.equal(await p.$eval('.keyhint', (e) => getComputedStyle(e).display), 'none', '"press 1 · 2" hidden on a touch phone');
await p.click('#quitBtn');

// ---- background update keeps open cards and an open Edit form
await p.goto(BASE + '/#liste'); await p.waitForSelector('#all .word[data-id="w3"]');
await p.waitForTimeout(2500);   // first backup sync done
await p.click('#all .word[data-id="w3"] .term');
await p.click('#recent .word[data-id="w1"] .term').catch(() => {});
await p.goto(BASE + '/#ekle');
await p.click('#recent .word[data-id="w1"] .term');
await p.click('#recent .word[data-id="w1"] .edit-btn');
const focused = await p.evaluate(() => document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k || document.activeElement.tagName : '');
assert.notEqual(focused, 'sense', 'Edit does not put the keyboard on the meaning-hint field');
const hint = await p.$eval('#recent .word[data-id="w1"] [data-k="sense"]', (e) => e.getBoundingClientRect().width);
assert.ok(hint > 250, 'meaning-hint field gets the full width, was ' + hint);
await p.fill('#recent .word[data-id="w1"] [data-k="note"]', 'my unsaved note');
// a word added on another phone arrives with a backup sync while the form is open
await call('POST', '/api/sync', { words: [{ ...base, id: 'srv1', lang: 'de', term: 'die Zuversicht', de: 'die Zuversicht', en: 'confidence', tr: 'güven', due: today, interval: 0, reps: 0, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }], days: {}, deleted: {} });
await p.evaluate(() => { location.hash = '#ayarlar'; });
await p.evaluate(() => { document.querySelector('details.adv').open = true; });
await p.click('#syncBtn');
await p.waitForFunction(() => /4 words/.test(document.querySelector('#count').textContent), null, { timeout: 8000 });
await p.evaluate(() => { location.hash = '#ekle'; });
assert.equal(await p.inputValue('#recent .word[data-id="w1"] [data-k="note"]'), 'my unsaved note', 'Edit form survived the sync');
await p.evaluate(() => { location.hash = '#liste'; });
assert.ok(await p.$eval('#all .word[data-id="w3"]', (e) => e.classList.contains('open')), 'open card stayed open after the sync');
assert.ok(await p.$('#all .word[data-id="srv1"]'), 'the synced word is in the list');
await p.evaluate(() => { location.hash = '#ekle'; });
await p.click('#recent .word[data-id="w1"] .esave');
await p.waitForFunction(() => !document.querySelector('#recent .edit'), null, { timeout: 5000 });
assert.ok(await p.$('#recent .word[data-id="srv1"]'), 'Recent catches up once the form is saved');
await p.waitForTimeout(500);
assert.equal((await p.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.find((w) => w.id === 'w1').note)), 'my unsaved note');

// ---- more than 20 words at once: the rest stay in the box
await p.click('#bulkToggle');
const many = Array.from({ length: 23 }, (_, i) => 'Wort' + i);
await p.fill('#terms', many.join('\n'));
await p.click('#translateBtn');
await p.waitForSelector('#bulk:not([hidden])', { timeout: 15000 });
assert.match(await p.textContent('#toast'), /other 3 stay in the box/);
await p.click('#bulkCancel').catch(() => {});
await p.context().close();

assert.deepEqual(errors, []);
console.log('review fixes OK');
await browser.close();
