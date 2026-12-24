// Share sheet inbox (iOS Shortcut → /api/inbox; Ali, 2026-12-24) + German article colors (der/die/das).
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
import { inboxTerms } from '../src/util.js';
const BASE = 'http://127.0.0.1:8787';
const call = async (m, p, body, raw) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': raw ? 'text/plain' : 'application/json' }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); return { status: r.status, json: await r.json() }; };

// unit: what the shortcut may send
assert.deepEqual(inboxTerms('  „Gelassenheit“  '), ['Gelassenheit']);
assert.deepEqual(inboxTerms('peşine düşmek\nhttps://example.com/x'), ['peşine düşmek']);
assert.deepEqual(inboxTerms('a, b; A'), ['a', 'b']);
assert.deepEqual(inboxTerms('this is a much longer sentence somebody shared'), []);

// server: auth, adding, no duplicates, plain-text body, empty input
await call('DELETE', '/api/sync');
let r = await fetch(BASE + '/api/inbox', { method: 'POST', body: '{"text":"x"}' }); assert.equal(r.status, 401, 'needs the password');
r = await call('POST', '/api/inbox', { text: 'serendipity' }); assert.equal(r.status, 200); assert.match(r.json.message, /^Added to Word Notebook: serendipity\./);
r = await call('POST', '/api/inbox', null, 'serendipity'); assert.equal(r.json.waiting, 1, 'same word twice is kept once');
r = await call('POST', '/api/inbox', { text: 'https://only.a/link' }); assert.equal(r.status, 400); assert.equal(r.json.error, 'no_word');
r = await call('POST', '/api/inbox', { text: 'ephemeral' });
r = await call('GET', '/api/inbox'); assert.deepEqual(r.json.inbox.map((x) => x.term), ['serendipity', 'ephemeral']);

// app: on open, shared words are translated, saved and the inbox is emptied; colors on German nouns
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => {
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  localStorage.setItem('kd.token', 'test-sifre'); localStorage.setItem('kd.seeded', '1');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  const w = (id, term, de, extra) => Object.assign({ id, term, lang: 'de', de, en: term + '-en', tr: term + '-tr', pos: 'noun', example: {}, posChecked: true, familyChecked: true, senseNative: true,
    createdAt: '2020-01-0' + id.slice(-1) + 'T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 0, reps: 0, lapses: 0, ease: 2.5, status: 'new' }, extra);
  localStorage.setItem('kd.data', JSON.stringify({ words: [w('g1', 'Tisch', 'der Tisch'), w('g2', 'Lampe', 'die Lampe'), w('g3', 'Gewissen', 'das Gewissen'), w('g4', 'laufen', 'laufen', { pos: 'verb' })], days: {} }));
});
await p.goto(BASE + '/#liste', { waitUntil: 'networkidle' });
await p.waitForFunction(() => JSON.parse(localStorage.getItem('kd.data')).words.filter((x) => x.shared).length === 2, null, { timeout: 15000 });
const shared = await p.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.filter((x) => x.shared).map((x) => x.term).sort());
assert.deepEqual(shared, ['ephemeral', 'serendipity']);
await p.waitForTimeout(500);
r = await call('GET', '/api/inbox'); assert.equal(r.json.inbox.length, 0, 'inbox emptied');
// a shared word that is already in the notebook is not added twice
await call('POST', '/api/inbox', { text: 'Tisch' });
await p.reload({ waitUntil: 'networkidle' }); await p.waitForTimeout(1500);
assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.filter((x) => x.term === 'Tisch').length), 1);
r = await call('GET', '/api/inbox'); assert.equal(r.json.inbox.length, 0, 'duplicate dropped from the inbox');

// colors: list terms
const cls = async (id) => p.$eval('#all .word[data-id="' + id + '"] .term', (e) => e.className);
assert.match(await cls('g1'), /art-der/); assert.match(await cls('g2'), /art-die/); assert.match(await cls('g3'), /art-das/);
assert.doesNotMatch(await cls('g4'), /art-/, 'verbs stay plain');
const col = await p.$eval('#all .word[data-id="g1"] .term', (e) => getComputedStyle(e).color);
assert.notEqual(col, await p.$eval('#all .word[data-id="g4"] .term', (e) => getComputedStyle(e).color), 'der has its own color');
// review front
await p.goto(BASE + '/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn'); await p.waitForSelector('.rcard .big');
const front = await p.$eval('.rcard .big', (e) => ({ t: e.textContent, c: e.className }));
const want = { Tisch: 'art-der', Lampe: 'art-die', Gewissen: 'art-das' }[front.t];
if (want) assert.match(front.c, new RegExp(want));
// settings: shortcut help
await p.goto(BASE + '/#ayarlar', { waitUntil: 'networkidle' });
assert.match(await p.textContent('#shareHelp'), /Add to Word Notebook/);
await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('inbox + article colors OK');
