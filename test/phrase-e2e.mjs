// Phrase-only collocates against `wrangler dev` (8787) + the mock Anthropic server (9797).
// Ali, 2026-12-24: "Bu bulunmak değil ki, itirafta bulunmak. Bulunmak çok daha genel."
import assert from 'node:assert/strict';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const t = '2026-11-01T10:00:00Z';
let r;
await api('DELETE', '/api/sync');
await api('POST', '/api/settings', { langs: ['de', 'en', 'tr'] });
// an old card saved before v40 (bulunmak = make), one that is right alone (stark), and a word reaching the 14-day step
const parent = { id: 'p1', term: 'itiraf', lang: 'tr', de: 'das Geständnis', en: 'confession', tr: 'itiraf', pos: 'noun', interval: 7, reps: 3, createdAt: t, updatedAt: t };
const oldCard = { id: 'c1', term: 'bulunmak', typed: 'bulunmak', lang: 'tr', de: 'ablegen', en: 'make', tr: 'bulunmak', pos: 'verb', sense: 'bir eylemi gerçekleştirmek', from: 'p1', link: 'colloc', auto: true,
  note: 'Goes with \u201citiraf\u201d: itirafta bulunmak', example: { tr: 'Polise itirafta bulundu.' }, interval: 3, reps: 2, due: '2026-12-27', createdAt: t, updatedAt: t };
const regen = { id: 'p2', term: 'der Regen', lang: 'de', de: 'der Regen', en: 'rain', tr: 'yağmur', interval: 30, reps: 5, createdAt: t, updatedAt: t };
const stark = { id: 'c2', term: 'stark', lang: 'de', de: 'stark', en: 'heavy', tr: 'şiddetli', pos: 'adjective', from: 'p2', link: 'colloc', auto: true, note: 'Goes with \u201cder Regen\u201d: starker Regen', interval: 1, createdAt: t, updatedAt: t };
await api('POST', '/api/sync', { words: [parent, oldCard, regen, stark], days: {}, deleted: {} });
await api('POST', '/api/tick?at=2030-03-05T03:00:00Z');
r = await api('GET', '/api/sync');
let c1 = r.json.data.words.find((x) => x.id === 'c1');
assert.deepEqual([c1.term, c1.de, c1.en, c1.tr, c1.pos, c1.sense], ['itirafta bulunmak', 'ein Geständnis ablegen', 'make a confession', 'itirafta bulunmak', 'phrase', ''], 'old card became the whole phrase');
assert.deepEqual([c1.interval, c1.reps, c1.due, c1.from], [3, 2, '2026-12-27', 'p1'], 'review progress and link stay');
assert.ok(c1.updatedAt > t, 'newer copy wins on the phone');
assert.equal(r.json.data.words.find((x) => x.id === 'c2').term, 'stark', 'right alone: unchanged');
r = await api('GET', '/api/phrase-check');
assert.deepEqual(Object.keys(r.json.checked).sort(), ['c1', 'c2']); assert.equal(r.json.checked.c1.to, 'itirafta bulunmak');
// a phone syncing its older copy does not undo the fix; the check does not run twice
await api('POST', '/api/sync', { words: [parent, oldCard, regen, stark], days: {}, deleted: {} });
await api('POST', '/api/tick?at=2030-03-05T03:05:00Z');
assert.equal((await api('GET', '/api/sync')).json.data.words.find((x) => x.id === 'c1').term, 'itirafta bulunmak');
const seen0 = (await (await fetch('http://127.0.0.1:9797/__seen')).json()).length;
await api('POST', '/api/tick?at=2030-03-05T03:10:00Z');
assert.equal((await (await fetch('http://127.0.0.1:9797/__seen')).json()).length, seen0, 'nothing left to ask the model');
// a new collocate that only works in the phrase is saved as the phrase right away
await api('DELETE', '/api/sync');
await api('POST', '/api/sync', { words: [Object.assign({}, parent, { interval: 15 })], days: {}, deleted: {} });
await api('POST', '/api/tick?at=2030-03-06T03:00:00Z');
const nw = (await api('GET', '/api/sync')).json.data.words.find((x) => x.link === 'colloc');
assert.deepEqual([nw.term, nw.de, nw.en, nw.pos, nw.from, nw.note], ['itirafta bulunmak', 'ein Geständnis ablegen', 'make a confession', 'phrase', 'p1', 'Goes with \u201citiraf\u201d']);
console.log('phrase e2e OK');
