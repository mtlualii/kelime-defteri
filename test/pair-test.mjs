// Ali, 2026-12-08: a collocate's example sentences use BOTH words (the collocate and his word) together.
import assert from 'node:assert/strict';
import { collocPrompt, pairMissing } from '../src/autoword.js';
const L = ['de', 'en', 'tr'];
const src = { id: 's1', term: 'die Entscheidung', lang: 'de', de: 'die Entscheidung', en: 'decision', tr: 'karar', pos: 'noun', interval: 14 };
const p = collocPrompt([src], L, src);
assert.match(p, /"de": "one natural German sentence that uses BOTH the collocate and “die Entscheidung” together/);
assert.match(p, /"en": "the same sentence in English, with both the English collocate and “decision”"/);
assert.match(p, /"tr": "the same sentence in Turkish, with both the Turkish collocate and “karar”"/);
assert.match(p, /AND the learner's word in that language \(de: die Entscheidung; en: decision; tr: karar\), in the same sentence/);
assert.doesNotMatch(p, /Your last answer missed/);
assert.match(collocPrompt([src], L, src, ['tr']), /Your last answer missed the learner's word in the Turkish sentence/);
// a word missing in a language: the prompt still names it
assert.match(collocPrompt([src], ['de', 'es'], src), /the Spanish word for “die Entscheidung”/);
// the prompt is still valid-looking JSON instructions for every field
assert.match(p, /strongest collocate: the ONE verb, adjective or adverb/);
// loose check: inflected forms count, missing words are found, other scripts are skipped
assert.deepEqual(pairMissing({ de: 'Wir müssen eine Entscheidung treffen.', en: 'We must make a decision.', tr: 'Kararımızı verdik.' }, L, src), []);
assert.deepEqual(pairMissing({ de: 'Wir treffen uns.', en: 'Make it.', tr: 'Bugün bir karar verdik.' }, L, src), ['de', 'en']);
assert.deepEqual(pairMissing({ de: 'Entscheidungen treffen.', en: 'Decisions made.', tr: 'Karar.', zh: '做' }, [...L, 'zh'], { ...src, zh: '决定' }), []);
assert.deepEqual(pairMissing({ en: 'He rings the bell.' }, ['en'], { en: 'to ring (a bell)' }), [], 'parentheses and "to" ignored');
assert.deepEqual(pairMissing({ tr: 'İstanbul çok güzel.' }, ['tr'], { tr: 'İstanbul' }), [], 'Turkish dotted İ');
assert.deepEqual(pairMissing({}, L, null), []);
console.log('pair unit OK');
