// Ali, 2026-12-24: "bulunmak" saved with the meanings of "itirafta bulunmak" is wrong. A collocate that only
// has its meaning together with his word becomes a card for the whole phrase; old cards are fixed once.
import assert from 'node:assert/strict';
import { collocPrompt, collocDoc, phraseCandidates, phraseFixPrompt, phraseFix } from '../src/autoword.js';
const L = ['de', 'en', 'tr'];
const itiraf = { id: 'p1', term: 'itiraf', lang: 'tr', de: 'das Geständnis', en: 'confession', tr: 'itiraf', pos: 'noun', interval: 15 };
const p = collocPrompt([itiraf], L, itiraf);
assert.match(p, /"alone": true \| false/); assert.match(p, /"phrase": \{"de": /); assert.match(p, /itirafta bulunmak/);
const r = { lang: 'tr', de: 'ablegen', en: 'make', tr: 'bulunmak', pos: 'verb', sense: 'bir eylemi gerçekleştirmek', why: 'itirafta bulunmak', alone: false,
  phrase: { de: 'ein Geständnis ablegen', en: 'make a confession', tr: 'itirafta bulunmak' }, example: { de: 'a', en: 'b', tr: 'c' } };
const d = collocDoc(r, [itiraf], '2026-12-24', 'n', L, itiraf);
assert.deepEqual([d.term, d.typed, d.de, d.en, d.tr, d.pos, d.sense], ['itirafta bulunmak', 'itirafta bulunmak', 'ein Geständnis ablegen', 'make a confession', 'itirafta bulunmak', 'phrase', '']);
assert.equal(d.phrase, true); assert.deepEqual(d.family, []); assert.equal(d.familyChecked, true);
assert.equal(d.from, 'p1'); assert.equal(d.link, 'colloc'); assert.equal(d.note, 'Goes with \u201citiraf\u201d', 'phrase not repeated in the note');
// a collocate that keeps its meaning alone stays a single word
const one = collocDoc({ ...r, alone: true }, [itiraf], 't', 'n', L, itiraf);
assert.equal(one.term, 'bulunmak'); assert.equal(one.alone, true); assert.ok(!one.phrase);
assert.equal(collocDoc({ ...r, alone: undefined }, [itiraf], 't', 'n', L, itiraf).term, 'bulunmak', 'no answer = single word');
assert.equal(collocDoc({ ...r, phrase: { tr: 'itirafta bulunmak' } }, [itiraf], 't', 'n', L, itiraf).term, 'bulunmak', 'phrase missing a language: single word');
// already saved cards: checked once each, new cards and phrase cards skipped
const old = { id: 'c1', term: 'bulunmak', lang: 'tr', de: 'ablegen', en: 'make', tr: 'bulunmak', pos: 'verb', sense: 'x', from: 'p1', link: 'colloc', note: 'Goes with \u201citiraf\u201d: itirafta bulunmak', interval: 3, reps: 2, family: [{ term: 'bulunma' }] };
const orphan = { id: 'c2', term: 'stark', lang: 'de', from: 'gone', link: 'colloc', note: 'Goes with \u201cder Regen\u201d: starker Regen' };
const c = phraseCandidates([itiraf, old, orphan, d, one, { id: 'x', term: 'y' }]);
assert.deepEqual(c.map((x) => [x.w.id, x.partner]), [['c1', 'itiraf'], ['c2', 'der Regen']]);
assert.deepEqual(phraseCandidates([itiraf, old], { c1: { at: 'n' } }), [], 'once per card');
assert.match(phraseFixPrompt(c, L), /Collocate cards \(JSON\): \[\{"id":"c1","word":"bulunmak","lang":"tr","goesWith":"itiraf"/);
const fix = phraseFix(old, { id: 'c1', alone: false, phrase: { de: 'ein Geständnis ablegen', en: 'make a confession', tr: 'itirafta bulunmak' } }, L, 'now');
assert.deepEqual([fix.term, fix.de, fix.en, fix.tr, fix.pos, fix.sense, fix.updatedAt], ['itirafta bulunmak', 'ein Geständnis ablegen', 'make a confession', 'itirafta bulunmak', 'phrase', '', 'now']);
assert.deepEqual(fix.family, []); assert.ok(!('interval' in fix) && !('reps' in fix), 'review progress stays');
assert.equal(phraseFix(old, { id: 'c1', alone: true }, L, 'now'), null);
assert.equal(phraseFix(old, { id: 'c1', alone: false, phrase: { de: 'x', en: 'y', tr: 'bulunmak' } }, L, 'now'), null, 'same term: nothing to change');
console.log('phrase OK');
