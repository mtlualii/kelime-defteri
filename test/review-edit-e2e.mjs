// Edit from the review card: after revealing, "Edit this word" opens the edit form in place,
// Save updates the word and returns to the same card (still gradable), Cancel changes nothing.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => {
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  const w = (id, term, en, tr) => ({ id, term, lang: 'de', de: term, en, tr, pos: 'noun', example: { de: term + ' Beispiel.', en: 'Old example.' }, posChecked: true, familyChecked: true, familyV: 9, family: [],
    createdAt: '2020-01-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 0, reps: 0, lapses: 0, ease: 2.5, status: 'learning' });
  localStorage.setItem('kd.data', JSON.stringify({ words: [w('re1', 'Zeitpunkt', 'wrong meaning', 'an'), w('re2', 'Ausweg', 'way out', 'çıkış yolu')], days: {} }));
});
const word = (id) => p.evaluate((i) => JSON.parse(localStorage.getItem('kd.data')).words.find((x) => x.id === i), id);

await p.goto('http://127.0.0.1:8787/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn');
await p.waitForSelector('#revealBtn');
assert.equal(await p.$('#revEditBtn'), null, 'no Edit before the answer is shown');
const first = await p.textContent('.rcard .big');
const id = first === 'Zeitpunkt' ? 're1' : 're2';
await p.click('#revealBtn'); await p.waitForSelector('#revEditBtn');

// Cancel: nothing changes, card comes back with grade buttons
await p.click('#revEditBtn'); await p.waitForSelector('#rev .revedit textarea[data-k="en"]');
assert.equal(await p.isVisible('#okBtn'), false, 'grade buttons hidden while editing');
await p.fill('#rev .revedit textarea[data-k="en"]', 'should not save');
await p.click('#rev .revedit .ecancel');
await p.waitForSelector('#okBtn');
assert.notEqual((await word(id)).en, 'should not save');

// Save: word updated, same card still showing, answer shows the new text
await p.click('#revEditBtn'); await p.waitForSelector('#rev .revedit textarea[data-k="en"]');
await p.fill('#rev .revedit textarea[data-k="en"]', 'moment');
await p.fill('#rev .revedit textarea[data-k="ex-en"]', 'At that moment it rained.');
await p.click('#rev .revedit .esave');
await p.waitForSelector('#okBtn');
assert.equal(await p.textContent('.rcard .big'), first, 'still the same card');
const w = await word(id);
assert.equal(w.en, 'moment'); assert.equal(w.example.en, 'At that moment it rained.');
assert.equal(w.reps, 0, 'editing does not grade the word');
assert.match(await p.textContent('#rev .answer'), /At that moment it rained\./);

// grading still works after the edit
await p.click('#okBtn');
await p.waitForFunction((i) => JSON.parse(localStorage.getItem('kd.data')).words.find((x) => x.id === i).reps === 1, id);
await p.waitForSelector('#revealBtn');
assert.notEqual(await p.textContent('.rcard .big'), first, 'moved on to the next word');

await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('edit from review card OK');
