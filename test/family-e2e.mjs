// Word family: 2-3 same-root words in the word's own language, shown on the review answer and in the list.
// Old words get it once on app open, new words right after saving, an edited word again; never twice.
// v2 (Ali: "düşmek → peşine düşmek" is nonsense): single derived words only, phrases get none, v1 families are made again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from './pw.mjs';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
// the mock server lives across the whole suite, so only count requests made after this test started
const all = async () => (await (await fetch('http://127.0.0.1:9797/__seen')).json());
const base = (await all()).length;
const seen = async () => (await all()).slice(base).filter((x) => x.family).flatMap((x) => x.family);
const t = '2026-11-01T10:00:00Z';
const today = new Date().toISOString().slice(0, 10);
const w = (id, term, lang, extra) => Object.assign({ id, term, lang, [lang]: term, pos: 'verb', posChecked: true, senseNative: true, example: { [lang]: term + ' example.' }, due: '2099-01-01', interval: 3, reps: 1, createdAt: t, updatedAt: t }, extra);
await api('DELETE', '/api/sync');
await api('POST', '/api/sync', { words: [
  w('f1', 'entscheiden', 'de', { en: 'to decide', tr: 'karar vermek', due: today }),
  w('f2', 'decide', 'en', { de: 'entscheiden', tr: 'karar vermek' }),
  w('f3', 'der Tisch', 'de', { pos: 'noun', en: 'table', tr: 'masa' }),
  w('f4', 'laufen', 'de', { en: 'to run', tr: 'koşmak', family: [{ term: 'der Lauf', pos: 'noun', mean: 'run' }], familyChecked: true, familyV: 2 }),
  w('f5', 'düşmek', 'tr', { de: 'fallen', en: 'to fall', family: [{ term: 'peşine düşmek', pos: 'other', mean: 'chase' }], familyChecked: true }),   // old v1 family
  w('f6', 'peşine düşmek', 'tr', { pos: 'phrase', de: 'verfolgen', en: 'to chase' }),
], days: {}, deleted: {} });

fs.mkdirSync('test/out', { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => { localStorage.setItem('kd.token', 'test-sifre'); localStorage.setItem('kd.seeded', '1'); });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));

// 1. backfill on open: every unchecked word is asked once, meaning in the first other picked language
await page.goto(BASE + '/#liste', { waitUntil: 'networkidle' });
await page.waitForFunction(() => { const d = JSON.parse(localStorage.getItem('kd.data') || '{}'); return (d.words || []).filter((x) => x.familyV === 2).length === 6; }, null, { timeout: 15000 });
const asked = await seen();
assert.deepEqual(asked.sort(), ['decide>de', 'der Tisch>en', 'düşmek>de', 'entscheiden>en'], 'old words and v1 families asked once; an up-to-date word and a phrase are not');
const local = Object.fromEntries((await page.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words)).map((x) => [x.id, x]));
assert.deepEqual(local.f1.family, [{ term: 'die Entscheidung', pos: 'noun', mean: 'decision' }, { term: 'entschieden', pos: 'adjective', mean: 'determined' }], 'the word itself and duplicates are dropped');
assert.equal(local.f2.family.length, 2);
assert.deepEqual(local.f3.family, [], 'no common relatives: empty, but checked');
assert.equal(local.f4.family[0].term, 'der Lauf', 'an up-to-date family is kept');
assert.deepEqual(local.f5.family.map((f) => f.term), ['düşüş', 'düşürmek'], 'no idiom containing the word, no inflected form, no unrelated word');
assert.deepEqual(local.f6.family, [], 'a phrase gets no family');

// 2. the list card shows it when opened; a word without relatives shows nothing
const card = page.locator('#all .word[data-id="f1"]');
await card.locator('.term').click();
await page.waitForSelector('#all .word[data-id="f1"] .family');
const ftxt = await card.locator('.family').textContent();
assert.match(ftxt, /Word family/); assert.match(ftxt, /die Entscheidung\s*\(decision\)/); assert.match(ftxt, /entschieden/);
assert.equal(await page.locator('#all .word[data-id="f3"] .family').count(), 0);
await page.screenshot({ path: 'test/out/family-list.png' });

// 3. review: hidden on the front (no hint before answering), shown with the answer
await page.goto(BASE + '/#tekrar'); await page.click('#startBtn');
await page.waitForSelector('#revealBtn');
assert.equal(await page.locator('.rcard .family').count(), 0, 'not on the front');
await page.click('#revealBtn'); await page.waitForSelector('.rcard .answer .family');
assert.match(await page.textContent('.rcard .answer .family'), /die Entscheidung/);
await page.screenshot({ path: 'test/out/family-review.png' });

// 4. a newly saved word gets its family right away
await page.goto(BASE + '/#ekle', { waitUntil: 'networkidle' });
await page.fill('#term', 'Gelassenheit'); await page.click('#translateBtn');
await page.waitForSelector('#saveBtn', { state: 'visible' }); await page.click('#saveBtn');
await page.waitForFunction(() => JSON.parse(localStorage.getItem('kd.data')).words.some((x) => /Gelassenheit/.test(x.term) && x.familyV === 2), null, { timeout: 15000 });
assert.equal((await seen()).filter((x) => /Gelassenheit/.test(x)).length, 1);

// 5. reload: nothing asked again
const n0 = (await seen()).length;
await page.goto(BASE + '/#liste', { waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
assert.equal((await seen()).length, n0, 'no new family request on reload');

// 6. editing the word itself asks again for the new word
const c2 = page.locator('#all .word[data-id="f2"]');
await page.goto(BASE + '/#liste', { waitUntil: 'networkidle' }); await c2.locator('.term').click(); await c2.locator('.edit-btn').click();
await c2.locator('textarea[data-k="en"]').fill('entscheiden');
await c2.locator('.esave').click();
await page.waitForFunction(() => { const x = JSON.parse(localStorage.getItem('kd.data')).words.find((y) => y.id === 'f2'); return x.term === 'entscheiden' && x.familyV === 2 && x.family.length === 2 && x.family[0].term === 'die Entscheidung'; }, null, { timeout: 15000 });

// 7. it reaches the server backup
await page.waitForTimeout(2500);
const sv = Object.fromEntries((await api('GET', '/api/sync')).json.data.words.map((x) => [x.id, x]));
assert.equal(sv.f1.family[0].term, 'die Entscheidung'); assert.equal(sv.f1.familyChecked, true);
assert.equal(sv.f3.familyChecked, true);
assert.equal(sv.f5.family.length, 2); assert.equal(sv.f5.familyV, 2);
assert.deepEqual(errors, []);
await browser.close();
console.log('word family e2e OK');
