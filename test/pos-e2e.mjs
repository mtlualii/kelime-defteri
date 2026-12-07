// Word type + meaning hint, against `wrangler dev` (8787) + the mock Anthropic server (9797).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { chromium } = createRequire(import.meta.url)('/opt/node-tools/node_modules/playwright');
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const t = '2026-11-01T10:00:00Z';
const today = new Date().toISOString().slice(0, 10);
const w = (id, term, en, extra) => Object.assign({ id, term, lang: 'en', en, de: 'de:' + en, tr: 'tr:' + en, example: { en: 'An example with ' + en + '.' }, due: today, interval: 0, reps: 0, createdAt: t, updatedAt: t }, extra);
await api('DELETE', '/api/sync');
await api('POST', '/api/sync', { words: [w('a', 'leave', 'leave', { pos: 'other' }), w('b', 'table', 'table'), w('c', 'quickly', 'quickly', { pos: 'adverb', posChecked: true })], days: {}, deleted: {} });

fs.mkdirSync('test/out', { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => { localStorage.setItem('kd.token', 'test-sifre'); localStorage.setItem('kd.seeded', '1'); window.__said = []; window.speechSynthesis.speak = (u) => window.__said.push([u.text, u.lang]); });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE + '/#liste', { waitUntil: 'networkidle' });
await page.waitForFunction(() => document.querySelectorAll('.word .postag').length >= 3, null, { timeout: 15000 });
const tags = await page.$$eval('.list .word', (els) => Object.fromEntries(els.map((e) => [e.querySelector('.term').firstChild.textContent.trim(), [e.querySelector('.postag')?.textContent, e.querySelector('.sense')?.textContent || null]])));
assert.deepEqual(tags.leave, ['verb', 'to go away from']);
assert.deepEqual(tags.table, ['noun', null]);
assert.deepEqual(tags.quickly, ['adverb', null], 'an already checked word keeps its type');
await page.screenshot({ path: 'test/out/pos-list.png' });
// the review card shows it under the word
await page.goto(BASE + '/#tekrar'); await page.click('#startBtn');
await page.waitForSelector('.rcard .front .postag'); await page.waitForTimeout(800);
await page.screenshot({ path: 'test/out/pos-review.png' });
// the speaker next to the word still reads it aloud
await page.click('.rcard .front .spk'); await page.waitForTimeout(300);
assert.deepEqual((await page.evaluate(() => window.__said)).pop(), ['leave', 'en-US'], 'review speaker works');
// edit lets the type be corrected
await page.goto(BASE + '/#liste'); await page.waitForSelector('#all .word');
const card = page.locator('#all .word', { hasText: 'table' }).first();
await card.click(); await card.locator('.edit-btn').click();
await card.locator('select[data-k="pos"]').selectOption('verb');
await card.locator('input[data-k="sense"]').fill('to put forward');
await card.locator('.esave').click();
await page.waitForFunction(() => [...document.querySelectorAll('.list .word')].some((e) => /table/.test(e.textContent) && e.querySelector('.sense')?.textContent === 'to put forward'));
assert.deepEqual(errors, []);
// it reaches the server backup
await page.waitForTimeout(2500);
const sv = (await api('GET', '/api/sync')).json.data.words;
assert.equal(sv.find((x) => x.id === 'a').sense, 'to go away from');
assert.equal(sv.find((x) => x.id === 'b').pos, 'verb');
assert.equal(sv.find((x) => x.id === 'b').example.en, 'The table is new.', 'a mismatched example is rewritten');
assert.equal(sv.find((x) => x.id === 'a').example.en, 'An example with leave.', 'a fitting example stays');
await browser.close();
console.log('pos e2e OK');
