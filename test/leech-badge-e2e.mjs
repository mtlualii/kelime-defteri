// Tricky words: the 4th "Didn't know" asks for a memory tip + fresh example, shown on the card and in the list.
// App icon badge: navigator.setAppBadge gets today's due count, and is cleared when nothing is due.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => {
  window.__badge = [];
  navigator.setAppBadge = (n) => { window.__badge.push(n); return Promise.resolve(); };
  navigator.clearAppBadge = () => { window.__badge.push(0); return Promise.resolve(); };
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  const w = (id, term, en, tr, lapses) => ({ id, term, lang: 'de', de: term, en, tr, pos: 'noun', example: { de: term + ' Beispiel.' }, posChecked: true,
    createdAt: '2020-01-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 0, reps: 0, lapses, ease: 2.5, status: 'learning', lastReview: '2026-11-20', lastResult: 'miss' });
  localStorage.setItem('kd.data', JSON.stringify({ words: [w('lb1', 'Unterwanderung', 'infiltration', 'sızma', 3), w('lb2', 'Zeitpunkt', 'point in time', 'an', 0)], days: {} }));
});

await p.goto('http://127.0.0.1:8787/#tekrar', { waitUntil: 'networkidle' });
await p.waitForFunction(() => window.__badge.includes(2));
assert.equal(await p.evaluate(() => window.__badge.at(-1)), 2, 'icon shows the 2 due words');

await p.click('#startBtn');
await p.waitForSelector('#revealBtn'); assert.equal(await p.textContent('.rcard .big'), 'Unterwanderung');
await p.click('#revealBtn'); await p.waitForSelector('#missBtn');
assert.equal(await p.$('.rcard .tip'), null, 'no tip before the 4th miss');
await p.click('#missBtn');
await p.waitForFunction(() => { const w = JSON.parse(localStorage.getItem('kd.data')).words.find((x) => x.id === 'lb1'); return w && w.tip; }, null, { timeout: 15000 });
const w = await p.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.find((x) => x.id === 'lb1'));
assert.equal(w.lapses, 4); assert.equal(w.tipAt, 4);
assert.match(w.tip, /Unterwanderung tip/); assert.equal(w.tipEx, 'Fresh Unterwanderung sentence.');
// the second word is now the only one due today
await p.waitForFunction(() => window.__badge.at(-1) === 1);

const seen0 = (await (await fetch('http://127.0.0.1:9797/__seen')).json()).length;

// list shows the tip under the word
await p.goto('http://127.0.0.1:8787/#liste', { waitUntil: 'networkidle' });
await p.click('#all .word[data-id="lb1"] .term');
await p.waitForSelector('#all .word[data-id="lb1"] .tip');
const txt = await p.textContent('#all .word[data-id="lb1"] .tip');
assert.match(txt, /Memory tip/); assert.match(txt, /Fresh Unterwanderung sentence\./);
const seen1 = (await (await fetch('http://127.0.0.1:9797/__seen')).json()).length;
assert.equal(seen1, seen0, 'no new tip request on reload');

await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('leech tip + icon badge OK');
