// Evening review (Ali, 2026-12-13): a second push before bed with today's words, its own time and on/off switch,
// once a day; tapping it opens a round of today's words where words that aren't due keep their schedule.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';
const BASE = 'http://127.0.0.1:8787';
const api = async (m, p, b) => { const r = await fetch(BASE + p, { method: m, headers: { authorization: 'Bearer test-sifre', 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, json: await r.json() }; };
const fake = { endpoint: 'https://127.0.0.1:1/push/fake-eve', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_iQGxt6XCtW4-sZxWPZwQ8NCZAIl8yDsQNPvlb0kY5gcx2XXkE', auth: 'tBHItJI5svbpez7KI4CCXg' } };
const day = '2030-03-05';
const words = [
  { id: 'e1', term: 'Abendrot', lang: 'de', de: 'das Abendrot', en: 'sunset glow', tr: 'akşam kızıllığı', createdAt: day + 'T10:00:00Z', due: '2030-03-06', interval: 0, reps: 0 },
  { id: 'e2', term: 'alt', lang: 'de', de: 'alt', en: 'old', tr: 'eski', createdAt: '2030-01-01T10:00:00Z', due: '2030-03-09', interval: 7, reps: 3, lastReview: '2030-03-02', lastResult: 'ok' },
];
let r;
await api('DELETE', '/api/sync'); await api('POST', '/api/sync', { words, days: {}, deleted: {} });
r = await api('GET', '/api/me'); assert.equal(r.json.settings.evening, true, 'on by default'); assert.equal(r.json.settings.eveningAt, '21:30');
r = await api('POST', '/api/settings', { eveningAt: '22:00' }); assert.equal(r.json.settings.eveningAt, '22:00');
assert.equal((await api('POST', '/api/settings', { eveningAt: '99:00' })).json.settings.eveningAt, '22:00', 'bad time ignored');
await api('POST', '/api/subscribe', { subscription: fake, tz: 'Europe/Istanbul' });
// Istanbul is UTC+3: 18:30Z = 21:30 (too early), 19:05Z = 22:05 (runs), 19:30Z (not again)
r = await api('POST', '/api/tick?reset=1&at=' + day + 'T18:30:00Z'); assert.equal(r.json.ranEvening, false, '21:30: before the chosen 22:00');
r = await api('POST', '/api/tick?at=' + day + 'T19:05:00Z'); assert.equal(r.json.ranEvening, true, '22:05: evening run');
assert.equal(r.json.evening.results.length, 1);
assert.match(r.json.evening.results[0].body, /^Good evening! 2 minutes before bed: 1 word from today: Abendrot$/, 'only today\'s word, not the old known one');
r = await api('POST', '/api/tick?at=' + day + 'T19:30:00Z'); assert.equal(r.json.ranEvening, false, 'once a day');
r = await api('GET', '/api/evening?at=' + day + 'T19:05:00Z'); assert.equal(r.json.results[0].status, 'dry');
// switched off: nothing the next evening
r = await api('POST', '/api/settings', { evening: false }); assert.equal(r.json.settings.evening, false);
r = await api('POST', '/api/tick?at=2030-03-06T19:05:00Z'); assert.equal(r.json.ranEvening, false, 'off');
await api('POST', '/api/settings', { evening: true, eveningAt: '21:30' });
await api('DELETE', '/api/subscribe', { endpoint: fake.endpoint });
console.log('evening push OK');

// the app: #aksam opens a round of today's words; a word that isn't due keeps its schedule
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => {
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
  const iso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
  const today = iso(new Date()); const later = iso(new Date(Date.now() + 5 * 864e5));
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  const w = (id, term, extra) => Object.assign({ id, term, lang: 'de', de: term, en: term + '-en', tr: term + '-tr', pos: 'noun', example: {}, posChecked: true, updatedAt: '2099-01-01T10:00:00Z', ease: 2.5, lapses: 0 }, extra);
  localStorage.setItem('kd.data', JSON.stringify({ words: [
    w('a1', 'Heutewort', { createdAt: new Date().toISOString(), due: later, interval: 0, reps: 0, status: 'new' }),
    w('a2', 'Altwort', { createdAt: '2020-01-01T10:00:00Z', due: later, interval: 30, reps: 5, status: 'known', lastReview: '2020-01-01', lastResult: 'ok' }),
  ], days: {} }));
});
await p.goto(BASE + '/#aksam', { waitUntil: 'networkidle' });
await p.waitForSelector('#revealBtn');
assert.equal(await p.textContent('.rcard .big'), 'Heutewort'); assert.match(await p.textContent('#rev'), /Evening review/);
assert.match(await p.textContent('#rev .rtop span'), /^1 \/ 1/, 'only today\'s word');
await p.click('#revealBtn'); await p.waitForSelector('#okBtn'); await p.click('#okBtn');
await p.waitForTimeout(500);
const a1 = await p.evaluate(() => JSON.parse(localStorage.getItem('kd.data')).words.find((x) => x.id === 'a1'));
assert.equal(a1.reps, 0, 'practice: schedule unchanged'); assert.ok(!a1.lastReview);
assert.equal(new URL(p.url()).hash, '#tekrar');
// settings show the evening switch + time
await p.goto(BASE + '/#ayarlar', { waitUntil: 'networkidle' });
await p.waitForFunction(() => document.querySelector('#eveningAt').value === '21:30');
assert.equal(await p.isChecked('#eveOn'), true);
await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('evening review OK');
