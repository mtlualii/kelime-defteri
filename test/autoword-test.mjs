import assert from 'node:assert/strict';
import * as AW from '../src/autoword.js';
const { autoDoc, mergeData } = AW;
// the daily word of the day was removed (Ali, 2026-12-12): its helpers must stay gone
for (const f of ['shouldAutoAdd', 'addedNothingOn', 'autoWordPrompt', 'pickSeed']) assert.equal(AW[f], undefined, f + ' removed');
const w = (o) => Object.assign({ id: Math.random().toString(36), term: 'x', lang: 'en', en: 'x', de: 'y', tr: 'z' }, o);
const data = { words: [w({ createdAt: '2026-11-12T10:00:00Z' })], days: {} };
// autoDoc is still the base of every collocate doc
// doc building + duplicate guard
const r = { lang: 'en', en: 'castigate', de: 'tadeln', tr: 'kınamak', pos: 'verb', why: 'kınama', example: { en: 'a', de: 'b', tr: 'c' } };
const d = autoDoc(r, data.words, '2026-11-14', '2026-11-14T05:35:00.000Z');
assert.equal(d.term, 'castigate'); assert.equal(d.auto, true); assert.equal(d.due, '2026-11-14'); assert.match(d.note, /^Word of the day: kınama/);
assert.equal(autoDoc(r, [w({ term: 'castigate' })], '2026-11-14', 'n'), null, 'duplicate rejected');
assert.equal(autoDoc({ lang: 'fr', source: 'le blâme', en: 'blame', de: 'der Tadel', tr: 'kınama' }, [], 't', 'n').term, 'le blâme');
assert.equal(autoDoc({ lang: 'ar', source: 'لوم (levm)', en: 'blame', de: 'der Tadel', tr: 'kınama' }, [], 't', 'n'), null, 'never an Arabic auto word');
assert.equal(autoDoc({ lang: 'en', en: '', de: 'x', tr: 'y' }, [], 't', 'n'), null);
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
console.log('autoword langs OK');
