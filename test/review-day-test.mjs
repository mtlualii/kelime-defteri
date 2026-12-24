// Review card shows which review this is next to the word, by count (v38, Ali): 1st review "Day 1", 2nd "Day 3", then 7, 15, 30…;
// "Day 1 review · restarted" after a miss. Dates and gaps (also old off-ladder ones like 9) don't change the label.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
const W = (id, term, en, tr, extra) => ({ id, term, lang: 'de', de: term, en, tr, pos: 'noun', example: {}, ease: 2.5,
  createdAt: '2020-01-0' + id.slice(-1) + 'T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', ...extra });
await p.addInitScript((words) => {
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  localStorage.setItem('kd.data', JSON.stringify({ words, days: {} }));
}, [
  W('rd1', 'Gewissen', 'conscience', 'vicdan', { due: '2020-01-01', interval: 7, reps: 3, lapses: 0, status: 'review', lastReview: '2026-11-20', lastResult: 'ok' }),
  W('rd2', 'Zeitpunkt', 'point in time', 'an', { due: '2020-01-02', interval: 0, reps: 0, lapses: 0, status: 'new' }),
  W('rd3', 'Ausrede', 'excuse', 'bahane', { due: '2020-01-03', interval: 0, reps: 0, lapses: 2, status: 'learning', lastReview: '2026-11-20', lastResult: 'miss' }),
  W('rd4', 'Umfang', 'scope', 'kapsam', { due: '2020-01-04', interval: 30, reps: 5, lapses: 0, status: 'known', lastReview: '2026-11-01', lastResult: 'ok' }),
  // v38: an old 9-day gap from before the fixed ladder: the 2nd review is "Day 3", never "Day 9"
  W('rd5', 'Vorwand', 'pretext', 'bahane', { due: '2020-01-05', interval: 9, reps: 1, lapses: 0, status: 'review', lastReview: '2026-11-10', lastResult: 'ok' }),
]);
await p.goto('http://127.0.0.1:8787/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn');
const want = { Gewissen: /^Day 15 review$/, Zeitpunkt: /^Day 1 review$/, Ausrede: /^Day 1 review · restarted$/, Umfang: /^Day 60 review$/, Vorwand: /^Day 3 review$/ };
const seen = {};
for (let i = 0; i < 5; i++) {
  await p.waitForSelector('#revealBtn');
  const term = await p.textContent('.rcard .big');
  const tag = await p.textContent('.rcard .front .daytag');
  // the tag sits on the line right under the word, before answering
  assert.ok(await p.isVisible('.rcard .front .posline .daytag'));
  console.log(term, '→', tag); seen[term] = tag;
  if (i === 0) await p.screenshot({ path: 'test/out/review-day.png' }).catch(() => {});
  await p.click('#revealBtn'); await p.waitForSelector('#okBtn');
  assert.ok(await p.isVisible('.rcard .front .daytag'), 'still shown after reveal');
  await p.click('#okBtn'); await p.waitForTimeout(500);
}
for (const [t, re] of Object.entries(want)) assert.match(seen[t] || '', re, t);
await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('review day OK');
