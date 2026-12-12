// FSRS in the real review: "Knew it" sets a gap from the word's own difficulty (easy word waits longer than a hard one),
// old ladder words carry on, "Didn't know" restarts the word for tomorrow exactly like a new word
// (v28, Ali: no stability or difficulty kept; this used to assert the missed word stays harder).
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
  W('fs1', 'Leicht', { due: '2020-01-01', interval: 10, reps: 3, lapses: 0, stab: 10, diff: 2, lastReview: day(-10) }),
  W('fs2', 'Schwer', { due: '2020-01-02', interval: 10, reps: 3, lapses: 2, stab: 10, diff: 9, lastReview: day(-10) }),
  W('fs3', 'Altwort', { due: '2020-01-03', interval: 7, reps: 3, lapses: 0, lastReview: day(-7) }),
  W('fs4', 'Vergessen', { due: '2020-01-04', interval: 30, reps: 5, lapses: 0, stab: 30, diff: 5, lastReview: day(-30) }),
  // missed 5 times (last one yesterday, saved by v27 with a kept stab/diff); now known: back in 3 days like a new word
  W('fs5', 'Neustart', { due: '2020-01-05', interval: 0, reps: 0, lapses: 5, stab: 0.4, diff: 9.8, lastReview: day(-1), lastResult: 'miss', status: 'learning' }),
]);
await p.goto('http://127.0.0.1:8787/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn');
for (let i = 0; i < 5; i++) {
  await p.waitForSelector('#revealBtn');
  const term = await p.textContent('.rcard .big');
  await p.click('#revealBtn'); await p.waitForSelector('#okBtn');
  await p.click(term === 'Vergessen' ? '#missBtn' : '#okBtn'); await p.waitForTimeout(500);
}
const ws = await p.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('kd.data')).words.map((x) => [x.term, x])));
const { Leicht: e, Schwer: h, Altwort: o, Vergessen: v, Neustart: n } = ws;
console.log('easy', e.interval, 'hard', h.interval, 'old ladder', o.interval, 'missed', v.interval, v.stab, v.diff);
for (const x of [e, h, o]) { assert.ok(x.stab > 0 && x.diff >= 1 && x.diff <= 10); assert.equal(x.due, day(x.interval)); assert.equal(x.lastReview, day(0)); }
assert.ok(e.interval > h.interval, 'easy word waits longer than the hard one');
assert.ok(e.interval > 10 && h.interval > 10, 'both still grow');
assert.ok(o.interval > 7, 'old ladder word moves on');
assert.equal(v.reps, 0); assert.equal(v.interval, 0); assert.equal(v.due, day(1)); assert.equal(v.lapses, 1);
assert.equal(n.interval, 3, 'known after 5 misses: same first gap as a new word'); assert.equal(n.due, day(3)); assert.equal(n.reps, 1);
assert.equal(v.stab, null); assert.equal(v.diff, null); assert.equal(v.lastResult, 'miss');
await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('fsrs e2e OK');
