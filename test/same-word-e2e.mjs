// v37: when two languages come back with the same word (kaldıraç → EN "Hebel", DE "der Hebel"), the app asks the
// model once more and shows the fixed answer. Words that really are the same (Hotel) are kept after the one re-ask.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const BASE = 'http://127.0.0.1:8787';
const seen = async () => (await (await fetch('http://127.0.0.1:9797/__seen')).json());
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 800 } });
await ctx.addInitScript(() => { localStorage.setItem('kd.token', 'test-sifre'); localStorage.setItem('kd.seeded', '1'); });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE + '/', { waitUntil: 'networkidle' });

let n0 = (await seen()).length;
await page.fill('#term', 'kaldıraç'); await page.click('#translateBtn');
await page.waitForSelector('#result:not([hidden])', { timeout: 15000 });
assert.equal(await page.inputValue('#r-en'), 'lever', 'English field fixed by the re-ask');
assert.equal(await page.inputValue('#r-de'), 'der Hebel');
let calls = (await seen()).slice(n0).filter((c) => c.input === 'kaldıraç');
assert.equal(calls.length, 2, 'one extra request');
assert.equal(calls[1].sameRetry, true);

await page.fill('#term', 'Hotel'); await page.click('#translateBtn');
await page.waitForFunction(() => document.querySelector('#r-en') && document.querySelector('#r-en').value === 'hotel', null, { timeout: 15000 });
assert.equal(await page.inputValue('#r-de'), 'das Hotel', 'a word that really is the same stays');

n0 = (await seen()).length;
await page.fill('#term', 'Gelassenheit'); await page.click('#translateBtn');
await page.waitForFunction(() => document.querySelector('#r-en').value === 'serenity', null, { timeout: 15000 });
await page.waitForTimeout(300);
assert.equal((await seen()).slice(n0).filter((c) => c.input === 'Gelassenheit').length, 1, 'normal words: no extra request');
await browser.close();
if (errors.length) { console.log(errors); process.exit(1); }
console.log('same-word-e2e OK');
