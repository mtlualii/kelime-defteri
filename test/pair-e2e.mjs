// Collocate example sentences use both words: through `wrangler dev` (8787) + the mock Anthropic server (9797).
import assert from 'node:assert/strict';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const seen = async () => (await (await fetch('http://127.0.0.1:9797/__seen')).json()).filter((x) => x.colloc);
const t = '2026-11-01T10:00:00Z';
const w = (id, de, en, tr) => ({ id, term: de, lang: 'de', de, en, tr, interval: 14, reps: 4, createdAt: t, updatedAt: t });
await api('DELETE', '/api/sync');
// 1) the first answer already uses both words in every language: one model call, kept as is
let before = (await seen()).length;
await api('POST', '/api/sync', { words: [w('a', 'die Entscheidung', 'decision', 'karar')], days: {}, deleted: {} });
let r = await api('POST', '/api/collocations');
assert.equal(r.json.added.length, 1);
let calls = (await seen()).slice(before);
assert.equal(calls.length, 1, 'no retry when both words are there'); assert.equal(calls[0].pairRetry, false);
let c = (await api('GET', '/api/sync')).json.data.words.find((x) => x.from === 'a');
assert.match(c.example.de, /Entscheidung/); assert.match(c.example.de, /treffen/);
// 2) the first answer leaves his word out of one sentence: the server asks once more and keeps the better answer
await api('DELETE', '/api/sync');
before = (await seen()).length;
await api('POST', '/api/sync', { words: [w('b', 'die Wahl', 'choice', 'seçim')], days: {}, deleted: {} });
r = await api('POST', '/api/collocations');
assert.equal(r.json.added.length, 1, 'collocate added');
calls = (await seen()).slice(before);
assert.deepEqual(calls.map((x) => x.pairRetry), [false, true], 'one retry naming the missing word');
c = (await api('GET', '/api/sync')).json.data.words.find((x) => x.from === 'b');
assert.equal(c.link, 'colloc');
assert.equal(c.example.de, 'Du musst heute eine Wahl treffen.', 'retry answer kept: both words in the sentence');
assert.match(c.example.en, /choice/); assert.match(c.example.tr, /seçim/);
console.log('pair e2e OK');
