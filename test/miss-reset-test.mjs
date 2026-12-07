// "Didn't know" on a word known several times: starts over as if new, back tomorrow, not asked again today.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const today = iso(new Date()); const tomorrow = iso(new Date(Date.now() + 864e5));
await p.addInitScript(([today]) => {
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  localStorage.setItem('kd.data', JSON.stringify({ words: [{ id: 'mr1', term: 'Gewissen', lang: 'de', de: 'das Gewissen', en: 'conscience', tr: 'vicdan', pos: 'noun', example: {},
    createdAt: '2020-01-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 7, reps: 3, lapses: 0, ease: 2.5, status: 'review', lastReview: '2026-11-20', lastResult: 'ok' },
    // a second due word so the round continues after the miss (the test must not depend on server leftovers)
    { id: 'mr2', term: 'Zeitpunkt', lang: 'de', de: 'der Zeitpunkt', en: 'point in time', tr: 'an', pos: 'noun', example: {},
    createdAt: '2020-01-02T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-02', interval: 3, reps: 2, lapses: 0, ease: 2.5, status: 'review', lastReview: '2026-11-20', lastResult: 'ok' }], days: {} }));
}, [today]);

await p.goto('http://127.0.0.1:8787/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn');
await p.waitForSelector('#revealBtn'); assert.equal(await p.textContent('.rcard .big'), 'Gewissen'); await p.click('#revealBtn');
await p.waitForSelector('#missBtn'); assert.match(await p.textContent('#missBtn'), /tomorrow/);
await p.click('#missBtn');
await p.waitForTimeout(800);
const top = await p.textContent('#rev .rtop span'); console.log('after miss:', top);
assert.match(top, /^2 \/ \d+ · 1 missed$/, 'moves on and counts the miss as done');
const w = await p.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.find((x) => x.term === 'Gewissen'));
assert.equal(w.reps, 0); assert.equal(w.interval, 0); assert.equal(w.due, tomorrow); assert.equal(w.lapses, 1); assert.equal(w.lastResult, 'miss');
await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('miss reset OK');
