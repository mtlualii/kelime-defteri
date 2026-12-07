// One-time Arabic cleanup against `wrangler dev` (8787) + mock model (9797). Run on a fresh local store.
import assert from 'node:assert/strict';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const t = '2026-11-01T10:00:00Z';
const words = [
  { id: 'm1', term: 'تندّى (tandı)', lang: 'ar', de: 'befeuchten', en: 'to moisten', tr: 'nemlenmek', interval: 30, createdAt: t, updatedAt: t },
  { id: 'm2', term: 'خطاب (hitap)', lang: 'ar', de: 'die Anrede', en: 'address', tr: 'hitap', interval: 3, createdAt: t, updatedAt: t },
  { id: 'a1', term: 'ندى (nada)', lang: 'ar', de: 'der Tau', en: 'dew', tr: 'çiy', auto: true, link: 'related', from: 'm1', createdAt: t, updatedAt: t },
  { id: 'c1', term: 'رطب (ratb)', lang: 'ar', de: 'feucht', en: 'moist', tr: 'nemli', auto: true, link: 'colloc', from: 'm1', createdAt: t, updatedAt: t },
  { id: 'd1', term: 'der Löffel', lang: 'de', de: 'der Löffel', en: 'spoon', tr: 'kaşık', auto: true, createdAt: t, updatedAt: t },
];
await api('POST', '/api/sync', { words, days: {}, deleted: {} });
await api('POST', '/api/tick?at=2030-03-05T03:00:00Z');
let r = await api('GET', '/api/sync');
const ids = r.json.data.words.map((w) => w.id);
assert.ok(ids.includes('m1') && ids.includes('m2') && ids.includes('d1'), 'manual Arabic + German auto kept');
assert.ok(!ids.includes('a1') && !ids.includes('c1'), 'auto Arabic removed');
assert.ok(r.json.data.deleted.a1 && r.json.data.deleted.c1, 'tombstones');
const c = (await api('GET', '/api/ar-cleanup')).json.cleanup;
assert.deepEqual(c.removed.map((x) => x.term).sort(), ['ندى (nada)', 'رطب (ratb)'].sort());
// phone still holding them syncs: they stay gone
await api('POST', '/api/sync', { words, days: {}, deleted: {} });
assert.ok(!(await api('GET', '/api/sync')).json.data.words.some((w) => w.id === 'a1' || w.id === 'c1'), 'phone copy does not bring them back');
// tandı lost its Arabic collocate, so it gets a new one, not in Arabic
const col = (await api('GET', '/api/sync')).json.data.words.filter((w) => w.link === 'colloc');
console.log('new collocates', JSON.stringify(col.map((w) => [w.term, w.lang, w.from])));
assert.ok(col.every((w) => w.lang !== 'ar'));
console.log('ar-cleanup e2e OK');
