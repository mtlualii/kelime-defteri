import assert from 'node:assert/strict';
import { autoDoc, autoLang, autoWordPrompt, collocPrompt, collocDoc, arabicAutoWords, mergeData } from '../src/autoword.js';
const L = ['de', 'en', 'tr'];
const tandi = { id: 'm1', term: 'تندّى (tandı)', lang: 'ar', langName: 'Arabic', de: 'befeuchten', en: 'to become moist', tr: 'nemlenmek', interval: 30 };
// auto words are never Arabic
assert.equal(autoLang('ar', L), 'de'); assert.equal(autoLang('ar', ['ar', 'en']), 'en'); assert.equal(autoLang('fr', L), 'fr');
const arR = { lang: 'ar', langName: 'Arabic', source: 'ندى (nada)', de: 'der Tau', en: 'dew', tr: 'çiy', example: {} };
assert.equal(autoDoc(arR, [tandi], 't', 'n', L, tandi), null, 'Arabic word of the day rejected');
assert.equal(collocDoc(arR, [tandi], 't', 'n', L, tandi), null, 'Arabic collocate rejected');
assert.equal(autoDoc({ ...arR, lang: 'de', langName: 'German' }, [tandi], 't', 'n', L, tandi).term, 'der Tau', 'German one kept');
assert.match(autoWordPrompt([tandi], L, tandi), /NEVER give an Arabic word: give a German word \(lang de\).*befeuchten/);
assert.match(collocPrompt([tandi], L, tandi), /German equivalent "befeuchten"/);
assert.match(collocPrompt([tandi], L, tandi), /Use German \(de\)/);
// cleanup picks only auto Arabic words
const auto1 = { id: 'a1', term: 'ندى', lang: 'ar', auto: true, link: 'related', from: 'm1' };
const col1 = { id: 'c1', term: 'كثير', lang: 'ar', auto: true, link: 'colloc', from: 'm1' };
const deAuto = { id: 'a2', term: 'der Tau', lang: 'de', auto: true };
assert.deepEqual(arabicAutoWords([tandi, auto1, col1, deAuto]).map((w) => w.id), ['a1', 'c1']);
// a tombstone beats the phone's older copy
const out = mergeData({ words: [tandi], deleted: { a1: '2026-12-07T15:00:00Z' } }, { words: [tandi, { ...auto1, updatedAt: '2026-12-01T00:00:00Z' }] });
assert.deepEqual(out.words.map((w) => w.id), ['m1']);
console.log('arabic OK');
// no very easy (A1/A2) auto words
assert.match(autoWordPrompt([tandi], L, tandi), /B1 or higher. NEVER give a very easy A1\/A2 noun, adjective or adverb.*Verbs are the exception/);
assert.match(collocPrompt([tandi], L, tandi), /B1 or higher/);
console.log('level OK');
