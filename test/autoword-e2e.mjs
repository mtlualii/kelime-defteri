// Morning run (no word of the day any more) + reminder time against `wrangler dev` (8787) + the mock Anthropic server (9797).
import assert from 'node:assert/strict';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const old = { id: 'w1', term: 'reproach', lang: 'en', en: 'reproach', de: 'der Vorwurf', tr: 'sitem', createdAt: '2026-11-01T10:00:00Z', updatedAt: '2026-11-01T10:00:00Z' };
const fake = { endpoint: 'https://127.0.0.1:1/push/fake', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_iQGxt6XCtW4-sZxWPZwQ8NCZAIl8yDsQNPvlb0kY5gcx2XXkE', auth: 'tBHItJI5svbpez7KI4CCXg' } };
let r;
// The daily "word of the day" was removed (Ali, 2026-12-12): nothing adds a word on its own any more,
// except the collocate at the 14-day step (colloc-e2e). Settings no longer has its switch.
await api('DELETE', '/api/sync');
await api('POST', '/api/sync', { words: [old], days: {}, deleted: {} });
r = await api('GET', '/api/me'); assert.equal(r.json.settings.autoWord, undefined, 'no word-of-the-day setting');
r = await fetch(BASE + '/api/auto-word?force=1', { method: 'POST', headers: { authorization: 'Bearer test-sifre' } });
assert.notEqual(r.status, 200, 'manual word-of-the-day endpoint is gone');
// an old stored switch is ignored and dropped
r = await api('POST', '/api/settings', { autoWord: true }); assert.equal(r.json.settings.autoWord, undefined);
// nothing added yesterday + a phone subscribed: the morning run sends the reminder but adds no word
await api('POST', '/api/subscribe', { subscription: fake, tz: 'Europe/Istanbul' });
await api('POST', '/api/tick?reset=1&at=' + encodeURIComponent(new Date().toISOString().slice(0, 10) + 'T18:00:00Z'));
r = await api('GET', '/api/me');
assert.equal(r.json.lastRemind.auto, undefined, 'no auto-word step in the morning run');
for (const x of r.json.lastRemind.results || []) assert.doesNotMatch(String(x.body || ''), /Word of the day|✨/);
r = await api('GET', '/api/sync'); assert.deepEqual(r.json.data.words.map((w) => w.id), ['w1'], 'no word added by the morning run');
await api('DELETE', '/api/subscribe', { endpoint: fake.endpoint });
// no phone subscribed: the cron adds nothing either
await api('POST', '/api/tick?reset=1&at=' + encodeURIComponent(new Date().toISOString().slice(0, 10) + 'T18:00:00Z'));
r = await api('GET', '/api/sync'); assert.equal(r.json.data.words.length, 1, 'still only his word');
console.log('no word of the day OK');
// chosen time: nothing before it, one run after it, none again the same day
await api('DELETE', '/api/sync'); await api('POST', '/api/sync', { words: [old], days: {}, deleted: {} });
r = await api('POST', '/api/settings', { remindAt: '19:30' }); assert.equal(r.json.settings.remindAt, '19:30');
assert.equal((await api('POST', '/api/settings', { remindAt: '25:00' })).json.settings.remindAt, '19:30', 'bad time ignored');
await api('POST', '/api/subscribe', { subscription: fake, tz: 'Europe/Istanbul' });
const day = '2030-03-05';
r = await api('POST', '/api/tick?reset=1&at=' + day + 'T16:00:00Z'); assert.equal(r.json.ran, false, '19:00 Istanbul: too early');
r = await api('POST', '/api/tick?at=' + day + 'T16:35:00Z'); assert.equal(r.json.ran, true, '19:35 Istanbul: runs');
r = await api('POST', '/api/tick?at=' + day + 'T17:00:00Z'); assert.equal(r.json.ran, false, 'only once a day');
r = await api('POST', '/api/tick?at=2030-03-06T16:31:00Z'); assert.equal(r.json.ran, true, 'next day again');
await api('POST', '/api/settings', { remindAt: '08:35' });
await api('DELETE', '/api/subscribe', { endpoint: fake.endpoint });
console.log('remind time OK');
