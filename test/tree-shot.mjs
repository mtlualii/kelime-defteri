// Connected words: open a word, see its tree, tap a linked word to jump to it.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
const base = { lang: 'de', example: {}, createdAt: '2026-11-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2099-01-01', ease: 2.5 };
const words = [
  { ...base, id: 't1', term: 'die Entscheidung', de: 'die Entscheidung', en: 'decision', tr: 'karar', pos: 'noun', interval: 30, reps: 5 },
  { ...base, id: 't2', term: 'treffen', de: 'treffen', en: 'to make (a decision)', tr: '(karar) vermek', pos: 'verb', interval: 0, reps: 0, auto: true, from: 't1', link: 'colloc', note: 'Goes with “die Entscheidung”: eine Entscheidung treffen' },
  { ...base, id: 't3', term: 'die Wahl', de: 'die Wahl', en: 'choice', tr: 'seçim', pos: 'noun', interval: 0, reps: 0, auto: true, note: 'Word of the day (from “die Entscheidung”): close choice' },
  { ...base, id: 't4', term: 'schnell', de: 'schnell', en: 'quickly', tr: 'hızlıca', pos: 'adverb', interval: 0, reps: 0, auto: true, from: 't2', link: 'colloc' },
];
await p.addInitScript((words) => {
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.data', JSON.stringify({ words, days: {} }));
}, words);
await p.goto('http://127.0.0.1:8787/#liste');
await p.waitForSelector('#all .word[data-id="t2"]');
await p.click('#all .word[data-id="t2"] .term');
const tree = await p.textContent('#all .word[data-id="t2"] .tree');
console.log('tree:', tree);
assert.match(tree, /Connected words.*die Entscheidung.*treffen.*schnell.*die Wahl/);
// a locator, not an element handle: background backfills may re-render the list in between (CI flake 2026-12-24)
await p.locator('#all .word[data-id="t2"]').screenshot({ path: process.argv[2] || '/tmp/tree.png' });
await p.click('#all .word[data-id="t2"] .wlink[data-goto="t1"]');
await p.waitForTimeout(400);
assert.ok(await p.$eval('#all .word[data-id="t1"]', (e) => e.classList.contains('open')), 'jumped to the source word');
assert.deepEqual(errs, []);
console.log('tree OK'); await b.close();
