import assert from 'node:assert/strict';
import { collocCandidates, collocPrompt, collocDoc, autoDoc, COLLOC_AT } from '../src/autoword.js';
const src = { id: 's1', term: 'die Entscheidung', lang: 'de', de: 'die Entscheidung', en: 'decision', tr: 'karar', pos: 'noun', interval: 14 };
const young = { id: 's2', term: 'Gabel', lang: 'de', de: 'die Gabel', en: 'fork', tr: 'çatal', interval: 7 };
assert.equal(COLLOC_AT, 14);
assert.deepEqual(collocCandidates([src, young]).map((w) => w.id), ['s1'], 'only words at the 14-day step');
assert.deepEqual(collocCandidates([src, young], { s1: { tries: 1 } }), [], 'once per word');
assert.deepEqual(collocCandidates([{ ...src, interval: 60 }]).map((w) => w.id), ['s1'], 'backfill: words already past it');
const r = { lang: 'de', de: 'treffen', en: 'to make', tr: 'vermek', pos: 'verb', why: 'eine Entscheidung treffen', example: { de: 'a', en: 'b', tr: 'c' } };
const d = collocDoc(r, [src, young], '2026-12-07', 'n', ['de', 'en', 'tr'], src);
assert.equal(d.term, 'treffen'); assert.equal(d.from, 's1'); assert.equal(d.link, 'colloc'); assert.equal(d.auto, true); assert.equal(d.status, 'new');
assert.match(d.note, /^Goes with “die Entscheidung”: eine Entscheidung treffen/);
assert.deepEqual(collocCandidates([src, d]), [], 'a word with a collocate child is done');
assert.equal(collocDoc(r, [src, { id: 'x', term: 'treffen', de: 'treffen' }], 't', 'n', ['de', 'en', 'tr'], src), null, 'duplicate skipped');
assert.match(collocPrompt([src], ['de', 'en', 'tr'], src), /strongest collocate: the ONE verb, adjective or adverb/);
// word of the day now links to its starting word
assert.equal(autoDoc({ lang: 'de', de: 'der Löffel', en: 'spoon', tr: 'kaşık', why: 'x' }, [young], 't', 'n', ['de', 'en', 'tr'], young).from, 's2');
console.log('colloc OK');
assert.equal(collocCandidates([src], { s1: { tries: 1, retry: true } }).length, 1, 'failed try is retried');
