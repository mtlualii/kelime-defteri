import assert from 'node:assert/strict';
import { shouldAutoAdd, addedNothingOn, dayBefore, autoDoc, mergeData, autoWordPrompt, pickSeed } from '../src/autoword.js';
const tz = 'Europe/Istanbul';
const now = Date.parse('2026-11-14T05:35:00Z');   // 08:35 Istanbul, Nov 14
assert.equal(dayBefore('2026-11-01'), '2026-10-31');
const w = (o) => Object.assign({ id: Math.random().toString(36), term: 'x', lang: 'en', en: 'x', de: 'y', tr: 'z' }, o);
const data = { words: [w({ createdAt: '2026-11-12T10:00:00Z' })], days: {} };
assert.deepEqual(shouldAutoAdd({ data, settings: { autoWord: true }, lastAuto: null, tz, now }).add, true, 'nothing added yesterday → add');
assert.equal(shouldAutoAdd({ data, settings: { autoWord: false }, tz, now }).reason, 'off');
assert.equal(shouldAutoAdd({ data, settings: {}, lastAuto: '2026-11-14', tz, now }).reason, 'already_today');
assert.equal(shouldAutoAdd({ data: { words: [] }, settings: {}, tz, now }).reason, 'no_words');
// a word created late yesterday in Istanbul time (22:30 UTC on the 12th is 01:30 on the 13th)
assert.equal(addedNothingOn({ words: [w({ createdAt: '2026-11-12T22:30:00Z' })] }, '2026-11-13', tz), false);
assert.equal(addedNothingOn({ words: [w({ createdAt: '2026-11-12T22:30:00Z', auto: true })] }, '2026-11-13', tz), true, 'auto words do not count');
assert.equal(addedNothingOn({ words: [], days: { '2026-11-13': { added: 2 } } }, '2026-11-13', tz), false);
// doc building + duplicate guard
const r = { lang: 'en', en: 'castigate', de: 'tadeln', tr: 'kınamak', pos: 'verb', why: 'kınama', example: { en: 'a', de: 'b', tr: 'c' } };
const d = autoDoc(r, data.words, '2026-11-14', '2026-11-14T05:35:00.000Z');
assert.equal(d.term, 'castigate'); assert.equal(d.auto, true); assert.equal(d.due, '2026-11-14'); assert.match(d.note, /^Word of the day: kınama/);
assert.equal(autoDoc(r, [w({ term: 'castigate' })], '2026-11-14', 'n'), null, 'duplicate rejected');
assert.equal(autoDoc({ lang: 'fr', source: 'le blâme', en: 'blame', de: 'der Tadel', tr: 'kınama' }, [], 't', 'n').term, 'le blâme');
assert.equal(autoDoc({ lang: 'ar', source: 'لوم (levm)', en: 'blame', de: 'der Tadel', tr: 'kınama' }, [], 't', 'n'), null, 'never an Arabic auto word');
assert.equal(autoDoc({ lang: 'en', en: '', de: 'x', tr: 'y' }, [], 't', 'n'), null);
assert.match(autoWordPrompt(data.words), /Pick ONE new word/);
// merge keeps server-only words, applies tombstones and newer copies
const A = { id: 'a', updatedAt: '1' }, B = { id: 'b', updatedAt: '1' }, AUTO = { id: 'auto', updatedAt: '5' };
let m = mergeData({ words: [AUTO, A, B], days: { d: { added: 1 } }, deleted: {} }, { words: [Object.assign({}, A, { updatedAt: '3', x: 1 }), B], days: { d: { reviewed: 2 } }, deleted: {} });
assert.deepEqual(m.words.map((x) => x.id), ['a', 'b', 'auto']); assert.equal(m.words[0].x, 1); assert.deepEqual([m.days.d.added, m.days.d.reviewed], [1, 2]);
m = mergeData({ words: [AUTO, A, B] }, { words: [A], deleted: { b: '2' } });
assert.deepEqual(m.words.map((x) => x.id), ['a', 'auto'], 'tombstone removes b');
m = mergeData(null, { words: [A] }); assert.equal(m.words.length, 1);
console.log('autoword OK');
// other target languages
const es = autoDoc({ lang: 'es', en: 'reproach', es: 'reprochar', tr: 'sitem etmek', example: { es: 'a', en: 'b', tr: 'c' } }, [], 't', 'n', ['en', 'es', 'tr']);
assert.equal(es.term, 'reprochar'); assert.equal(es.es, 'reprochar'); assert.deepEqual(Object.keys(es.example), ['en', 'es', 'tr']);
assert.equal(autoDoc({ lang: 'en', en: 'x', tr: 'y' }, [], 't', 'n', ['en', 'es', 'tr']), null, 'missing es rejected');
assert.match(autoWordPrompt(data.words, ['en', 'zh']), /Target languages: en, zh/);
console.log('autoword langs OK');
// random starting word: own words only, skips recent seeds, prompt centres on it
{
  const ws = [w({ term: 'Gabel', lang: 'de' }), w({ term: 'ephemeral' }), w({ term: 'serendipity', auto: true })];
  const seen = new Set();
  for (let i = 0; i < 50; i++) seen.add(pickSeed(ws).term);
  assert.deepEqual([...seen].sort(), ['Gabel', 'ephemeral'], 'auto words are never seeds');
  assert.equal(pickSeed(ws, ['gabel']).term, 'ephemeral', 'recent seed skipped');
  assert.equal(pickSeed(ws, ['gabel', 'ephemeral'], () => 0).term, 'Gabel', 'all recent → any own word');
  assert.equal(pickSeed([w({ term: 'only', auto: true })]).term, 'only', 'falls back to auto words');
  assert.equal(pickSeed([]), null);
  const p = autoWordPrompt(ws, ['de', 'en', 'tr'], ws[0]);
  assert.match(p, /starting word, picked at random from the learner's notebook: Gabel \[de\]/);
  assert.match(p, /same language as the starting word \(de\)/);
  const d2 = autoDoc({ lang: 'de', de: 'der Löffel', en: 'spoon', tr: 'kaşık', why: 'cutlery like a fork' }, ws, 't', 'n', ['de', 'en', 'tr'], ws[0]);
  assert.match(d2.note, /^Word of the day \(from “Gabel”\): cutlery/);
  console.log('autoword seed OK');
}
