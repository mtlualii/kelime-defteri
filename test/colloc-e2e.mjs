// Collocations against `wrangler dev` (8787) + the mock Anthropic server (9797).
import assert from 'node:assert/strict';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const t = '2026-11-01T10:00:00Z';
const w = (id, term, interval) => ({ id, term, lang: 'de', de: term, en: term + '-en', tr: term + '-tr', interval, reps: interval ? 4 : 0, createdAt: t, updatedAt: t });
let r;
await api('DELETE', '/api/sync');
await api('POST', '/api/sync', { words: [w('a', 'die Entscheidung', 30), w('b', 'die Gabel', 7)], days: {}, deleted: {} });
r = await api('GET', '/api/collocations'); assert.deepEqual([r.json.pending, r.json.pendingTerms], [1, ['die Entscheidung']], 'dry run lists the backfill');
// the 5-minute cron does the work, also before the reminder time
await api('POST', '/api/tick?at=2030-03-05T03:00:00Z');
r = await api('GET', '/api/sync');
const c = r.json.data.words.find((x) => x.link === 'colloc');
assert.equal(c.term, 'treffen'); assert.equal(c.from, 'a');
assert.equal((await api('GET', '/api/collocations')).json.pending, 0, 'once per word');
await api('POST', '/api/tick?at=2030-03-05T03:05:00Z');
assert.equal((await api('GET', '/api/sync')).json.data.words.filter((x) => x.link === 'colloc').length, 1, 'no second collocate');
// a phone syncing an older copy keeps the server word; the word reaching 14 days later triggers it then
await api('POST', '/api/sync', { words: [w('a', 'die Entscheidung', 30), Object.assign(w('b', 'die Gabel', 14), { updatedAt: '2026-12-01T00:00:00Z' })], days: {}, deleted: {} });
r = await api('GET', '/api/collocations'); assert.deepEqual(r.json.pendingTerms, ['die Gabel']);
r = await api('POST', '/api/collocations'); assert.equal(r.json.added.length, 0, 'mock answers treffen again: duplicate, skipped');
assert.equal((await api('GET', '/api/collocations')).json.pending, 0, 'gave up, not retried forever');
console.log('colloc e2e OK');
