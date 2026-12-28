// Meaning hints are in the word's own language (so the review card does not give the answer away),
// and old English hints are rewritten once. Against `wrangler dev` (8787) + the mock Anthropic server (9797).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from './pw.mjs';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const t = '2026-11-01T10:00:00Z';
const today = new Date().toISOString().slice(0, 10);
const w = (id, term, lang, sense, extra) => Object.assign({ id, term, lang, en: 'en:' + term, de: 'de:' + term, tr: 'tr:' + term, pos: 'verb', posChecked: true, sense,
  example: { en: 'Ex ' + term + '.', de: 'Bsp ' + term + '.', tr: 'Örn ' + term + '.' }, due: today, interval: 0, reps: 0, createdAt: t, updatedAt: t }, extra);
await api('DELETE', '/api/sync');
await api('POST', '/api/sync', { words: [
  w('a', 'verlassen', 'de', 'to go away from'),                  // old English hint on a German word
  w('b', 'yüz', 'tr', 'face', { pos: 'noun' }),                    // old English hint on a Turkish word
  w('c', 'leave', 'en', 'to go away from'),                       // English word: English hint stays
  w('d', 'aufgeben', 'de', 'nicht weitermachen', { senseNative: true }),   // already in its own language: not touched
  w('e', 'Tisch', 'de', '', { pos: 'noun' }),                     // no hint: nothing to do
  // v38: hints taken from the example sentence are checked again, also ones already in the right language
  w('f', 'slightly', 'en', 'move a little', { pos: 'adverb', senseNative: true }),          // one meaning: hint removed
  w('g', 'zurücklassen', 'de', 'den Koffer im Zug', { senseNative: true }),                  // rewritten to the general meaning
  // v42 (Ali): a narrow word among near-synonyms gets a hint with its manner, even if it had none, and examples with that nuance
  w('h', 'schlendern', 'de', '', { senseNative: true, senseV: 2, example: { de: 'Ich schlendere zur Arbeit, weil ich spät bin.', en: 'I stroll to work because I am late.', tr: 'Geç kaldığım için işe yürüyorum.' } }),
  w('j', 'düşünmek', 'tr', 'akıl yürütmek, zihinde tartmak', { senseNative: true, senseV: 2, de: 'nachdenken', en: 'to think' }),   // hint pointed to berücksichtigen / consider
  w('i', 'stroll', 'en', 'mein Hinweis', { senseNative: true, senseV: 2, senseTyped: true }),   // typed by Ali in Edit: kept
], days: {}, deleted: {} });

fs.mkdirSync('test/out', { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => { localStorage.setItem('kd.token', 'test-sifre'); localStorage.setItem('kd.seeded', '1'); });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE + '/#liste', { waitUntil: 'networkidle' });
await page.waitForFunction(() => [...document.querySelectorAll('.list .word .sense')].some((e) => e.textContent === 'weggehen von'), null, { timeout: 15000 });
const hints = await page.$$eval('.list .word', (els) => Object.fromEntries(els.map((e) => [e.querySelector('.term').firstChild.textContent.trim(), e.querySelector('.sense')?.textContent || null])));
assert.equal(hints.verlassen, 'weggehen von', 'German word gets a German hint');
assert.equal(hints['yüz'], 'insanın yüzü', 'Turkish word gets a Turkish hint');
assert.equal(hints.leave, 'to go away from');
assert.equal(hints.aufgeben, 'nicht weitermachen', 'a hint already in its own language stays');
assert.equal(hints.Tisch, null);
await page.waitForFunction(() => [...document.querySelectorAll('.list .word .sense')].some((e) => e.textContent === 'an einem Ort lassen'), null, { timeout: 10000 });
const hints2 = await page.$$eval('.list .word', (els) => Object.fromEntries(els.map((e) => [e.querySelector('.term').firstChild.textContent.trim(), e.querySelector('.sense')?.textContent || null])));
assert.equal(hints2.slightly, null, 'a one-meaning word loses a hint borrowed from the example');
assert.equal(hints2['zurücklassen'], 'an einem Ort lassen', 'general meaning, not the example');
// v43: shown inside the hint's own brackets, so its inner brackets become a comma; the saved hint is unchanged (checked below)
await page.waitForFunction(() => ['gemächlich gehen, zum Vergnügen', 'bir konu üzerine kafa yormak'].every((t) => [...document.querySelectorAll('.list .word .sense')].some((e) => e.textContent === t)), null, { timeout: 10000 });
const hints3 = await page.$$eval('.list .word', (els) => Object.fromEntries(els.map((e) => [e.querySelector('.term').firstChild.textContent.trim(), e.querySelector('.sense')?.textContent || null])));
assert.equal(hints3.schlendern, 'gemächlich gehen, zum Vergnügen', 'narrow word: manner and purpose, not just "gehen"');
assert.equal(hints3.stroll, 'mein Hinweis', 'a hint Ali typed himself stays');
assert.equal(hints3['düşünmek'], 'bir konu üzerine kafa yormak', 'the hint leads to nachdenken, not to a neighbour like berücksichtigen');
await page.screenshot({ path: 'test/out/sense-list.png' });

// it reaches the server and is done only once
await page.waitForTimeout(2500);
const sv = (await api('GET', '/api/sync')).json.data.words;
const by = Object.fromEntries(sv.map((x) => [x.id, x]));
assert.equal(by.a.sense, 'weggehen von'); assert.equal(by.a.senseNative, true);
assert.equal(by.b.sense, 'insanın yüzü');
assert.equal(by.a.example.de, 'Bsp verlassen.', 'rewriting the hint leaves the examples alone');
assert.equal(by.h.example.de, 'Am Sonntag schlendern wir durch die Altstadt.', 'an example that loses the nuance (hurrying to work) is rewritten');
assert.equal(by.h.example.tr, 'Pazar günü eski şehirde keyifle geziniyoruz.');
assert.equal(by.h.senseV, 3);
assert.equal(by.h.sense, 'gemächlich gehen (zum Vergnügen)', 'the saved hint keeps its own brackets');
assert.equal(by.i.sense, 'mein Hinweis');
const before = (await (await fetch('http://127.0.0.1:9797/__seen')).json()).length;
await page.reload({ waitUntil: 'networkidle' }); await page.waitForTimeout(1500);
const seen = await (await fetch('http://127.0.0.1:9797/__seen')).json();
assert.equal(seen.length, before, 'no second rewrite after reload');

// a new lookup asks for the hint in the word's own language
await page.goto(BASE + '/#ekle'); await page.waitForSelector('#term');
await page.fill('#term', 'Gelassenheit'); await page.click('#translateBtn');
await page.waitForSelector('#saveBtn', { state: 'visible' });
const asked = (await (await fetch('http://127.0.0.1:9797/__seen')).json()).filter((x) => x.senseOwn !== undefined);
assert.ok(asked.length && asked.every((x) => x.senseOwn === true), 'every prompt asking for a hint asks for it in the word\'s own language');
assert.ok(asked.every((x) => x.senseGeneral === true), 'every prompt asking for a hint says: general meaning, nothing from the example');
assert.ok(asked.every((x) => x.senseNuance === true), 'every prompt asking for a hint asks narrow words for their manner, in the hint and the examples');

// a hint typed in Edit is kept as typed
await page.goto(BASE + '/#liste'); await page.waitForSelector('#all .word');
const card = page.locator('#all .word', { hasText: 'Tisch' }).first();
await card.click(); await card.locator('.edit-btn').click();
await card.locator('input[data-k="sense"]').fill('Möbelstück');
await card.locator('.esave').click();
await page.waitForFunction(() => [...document.querySelectorAll('.list .word')].some((e) => /Tisch/.test(e.textContent) && e.querySelector('.sense')?.textContent === 'Möbelstück'));
await page.waitForTimeout(2500);
const e2 = (await api('GET', '/api/sync')).json.data.words.find((x) => x.id === 'e');
assert.equal(e2.sense, 'Möbelstück'); assert.equal(e2.senseNative, true); assert.equal(e2.senseTyped, true);
assert.deepEqual(errors, []);
await browser.close();
console.log('sense e2e OK');
