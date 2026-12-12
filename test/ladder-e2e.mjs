// Fixed ladder in the real review (v29): "Knew it" button shows the next step and saves it; a miss restarts;
// a word missed 5 times and then known comes back in 3 days; old FSRS words between steps move to the next step.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const day = (n) => iso(new Date(Date.now() + n * 864e5));
const W = (id, term, extra) => ({ id, term, lang: 'de', de: term, en: term + '-en', tr: term + '-tr', pos: 'noun', example: {}, ease: 2.5,
  createdAt: '2020-01-0' + id.slice(-1) + 'T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', status: 'review', lastResult: 'ok', ...extra });
await p.addInitScript((words) => {
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  localStorage.setItem('kd.data', JSON.stringify({ words, days: {} }));
}, [
  W('ld1', 'Neu', { due: '2020-01-01', interval: 0, reps: 0, lapses: 0, status: 'new', lastResult: undefined }),
  W('ld2', 'Sieben', { due: '2020-01-02', interval: 7, reps: 3, lapses: 2, lastReview: day(-7) }),
  W('ld3', 'Altfsrs', { due: '2020-01-03', interval: 35, reps: 3, lapses: 0, stab: 35, diff: 4, lastReview: day(-35) }),
  W('ld4', 'Vergessen', { due: '2020-01-04', interval: 60, reps: 5, lapses: 0, lastReview: day(-60) }),
  W('ld5', 'Neustart', { due: '2020-01-05', interval: 0, reps: 0, lapses: 5, lastReview: day(-1), lastResult: 'miss', status: 'learning' }),
]);
await p.goto('http://127.0.0.1:8787/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn');
const want = { Neu: 1, Sieben: 15, Altfsrs: 60, Neustart: 3 };
for (let i = 0; i < 5; i++) {
  await p.waitForSelector('#revealBtn');
  const term = await p.textContent('.rcard .big');
  await p.click('#revealBtn'); await p.waitForSelector('#okBtn');
  if (want[term]) assert.match(await p.textContent('#okBtn'), new RegExp('in ' + want[term] + ' days?$'), term + ' button');
  await p.click(term === 'Vergessen' ? '#missBtn' : '#okBtn'); await p.waitForTimeout(500);
}
const ws = await p.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('kd.data')).words.map((x) => [x.term, x])));
console.log(Object.entries(ws).map(([k, x]) => k + '=' + x.interval).join(' '));
for (const [t, g] of Object.entries(want)) { assert.equal(ws[t].interval, g, t); assert.equal(ws[t].due, day(g), t + ' due'); assert.equal(ws[t].lastReview, day(0)); }
assert.equal(ws.Sieben.interval, 15, '7 → 15, the collocate step (>= 14)');
assert.equal(ws.Altfsrs.status, 'known');
const v = ws.Vergessen;
assert.equal(v.reps, 0); assert.equal(v.interval, 0); assert.equal(v.due, day(1)); assert.equal(v.lapses, 1); assert.equal(v.lastResult, 'miss');
await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('ladder e2e OK');
