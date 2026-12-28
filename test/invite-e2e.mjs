// Invite codes (v36): the owner shares the app; each guest gets their own notebook, a daily translation
// limit, and loses access when the owner revokes the code. The owner's password, words and pushes are unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from './pw.mjs';

const BASE = 'http://127.0.0.1:8787';
const OWNER = 'test-sifre';
const out = 'test/out';
fs.mkdirSync(out, { recursive: true });
const call = async (token, method, path, body) => {
  const r = await fetch(BASE + path, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const owner = (m, p, b) => call(OWNER, m, p, b);
const word = (id, term) => ({ id, term, lang: 'de', en: term + '-en', due: new Date().toISOString().slice(0, 10), interval: 0, status: 'new', createdAt: new Date().toISOString() });

// ---- owner is unchanged
let me = await owner('GET', '/api/me');
assert.equal(me.status, 200); assert.equal(me.json.role, 'owner');
await owner('POST', '/api/sync', { words: [word('own1', 'Haus')], days: {}, deleted: {} });

// ---- create invites
let r = await owner('POST', '/api/invites', { name: 'Ayşe' });
assert.equal(r.status, 200); assert.match(r.json.invite.code, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
assert.equal(r.json.limit, 40, 'default daily limit');
const ayse = r.json.invite;
r = await owner('POST', '/api/invites', { name: '' });
const second = r.json.invite; assert.equal(second.name, 'Guest'); assert.notEqual(second.code, ayse.code);
assert.equal((await owner('GET', '/api/invites')).json.invites.length, 2);
const guest = (m, p, b) => call(ayse.code, m, p, b);

// ---- a guest has their own notebook
me = await guest('GET', '/api/me');
assert.equal(me.status, 200); assert.equal(me.json.role, 'guest'); assert.equal(me.json.name, 'Ayşe'); assert.equal(me.json.words, 0, 'guest starts empty');
assert.deepEqual(me.json.quota, { used: 0, limit: 40 });
assert.equal((await call(ayse.code.toUpperCase().replace(/-/g, ' '), 'GET', '/api/me')).status, 200, 'code works typed in capitals with spaces');
assert.notEqual(me.json.vapid, (await owner('GET', '/api/me')).json.vapid, 'own push keys');
await guest('POST', '/api/sync', { words: [word('g1', 'Baum')], days: {}, deleted: {} });
assert.deepEqual((await guest('GET', '/api/sync')).json.data.words.map((w) => w.id), ['g1']);
assert.deepEqual((await owner('GET', '/api/sync')).json.data.words.map((w) => w.id), ['own1'], "owner's words untouched");
assert.equal((await call(second.code, 'GET', '/api/sync')).json.data, null, 'second guest sees nothing of the first');
await guest('POST', '/api/settings', { remindAt: '07:00' });
assert.equal((await owner('GET', '/api/me')).json.settings.remindAt, '08:35', 'guest settings are their own');

// ---- owner-only endpoints
assert.equal((await guest('GET', '/api/invites')).status, 403);
assert.equal((await guest('POST', '/api/invites', { name: 'x' })).status, 403);
assert.equal((await guest('POST', '/api/tick')).status, 403);
assert.equal((await guest('POST', '/api/collocations')).status, 403);

// ---- guest pushes: own subscription, run by the owner's cron
const fake = { endpoint: 'https://127.0.0.1:1/push/guest', expirationTime: null, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_iQGxt6XCtW4-sZxWPZwQ8NCZAIl8yDsQNPvlb0kY5gcx2XXkE', auth: 'tBHItJI5svbpez7KI4CCXg' } };
assert.equal((await guest('POST', '/api/subscribe', { subscription: fake, tz: 'Europe/Berlin' })).json.subs, 1);
assert.equal((await owner('GET', '/api/me')).json.subs, 0, "guest's phone is not on the owner's list");
r = await guest('GET', '/api/remind'); assert.equal(r.json.subs, 1); assert.match(r.json.results[0].body, /Baum/);
assert.equal((await fetch(BASE + '/__scheduled?cron=*/5+*+*+*+*')).status, 200);
r = await owner('POST', '/api/tick?reset=1&user=' + ayse.id + '&at=' + encodeURIComponent(new Date().toISOString().slice(0, 10) + 'T10:00:00Z'));
assert.equal(r.json.ran, true, "owner's cron runs the guest's morning reminder");
assert.equal((await guest('GET', '/api/me')).json.lastRemind.results[0].status, 'error', 'delivery to the fake endpoint was tried');

// ---- daily limit
assert.equal((await owner('POST', '/api/invites/limit', { limit: -1 })).status, 400);
assert.equal((await owner('POST', '/api/invites/limit', { limit: 2 })).json.limit, 2);
const tr = (fn) => fn('POST', '/api/translate', { prompt: 'Word: "Gelassenheit"' });
assert.equal((await tr(guest)).status, 200);
assert.equal((await tr(guest)).status, 200);
r = await tr(guest); assert.equal(r.status, 429); assert.equal(r.json.error, 'daily_limit');
assert.equal((await tr(owner)).status, 200, 'owner has no limit');
assert.equal((await tr((m, p, b) => call(second.code, m, p, b))).status, 200, 'limit is per guest');
assert.deepEqual((await guest('GET', '/api/me')).json.quota, { used: 2, limit: 2 });
// v43: a translation that fails on the server side gives the guest's translation back
await owner('POST', '/api/invites/limit', { limit: 3 });
r = await guest('POST', '/api/translate', { prompt: 'Word: "MOCK_API_ERROR"' }); assert.equal(r.status, 502);
r = await guest('POST', '/api/translate', { prompt: 'Word: "MOCK_NOT_JSON"' }); assert.equal(r.json.error, 'invalid_json');
assert.deepEqual((await guest('GET', '/api/me')).json.quota, { used: 2, limit: 3 }, 'failed translations are not counted');
assert.equal((await tr(guest)).status, 200, 'the third one still works');
assert.equal((await tr(guest)).status, 429);
await owner('POST', '/api/invites/limit', { limit: 2 });
let list = (await owner('GET', '/api/invites')).json;
assert.equal(list.invites.find((i) => i.id === ayse.id).usedToday, 3);
assert.ok(list.invites.find((i) => i.id === ayse.id).seen, 'last used day noted');
await owner('POST', '/api/invites/limit', { limit: 40 });

// ---- revoke
assert.equal((await owner('DELETE', '/api/invites', { id: 'nope' })).status, 404);
r = await owner('DELETE', '/api/invites', { id: second.id }); assert.ok(r.json.invites.find((i) => i.id === second.id).revokedAt);
assert.equal((await call(second.code, 'GET', '/api/me')).status, 401, 'revoked code no longer works');
assert.equal((await owner('GET', '/api/me')).status, 200, 'owner still works');

// ---- the app: invite link, no owner words, own notebook; owner sees Share
const browser = await chromium.launch();
const errors = [];
const watch = (p) => { p.on('pageerror', (e) => errors.push('pageerror: ' + e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/status of 40[13]|status of 429|net::ERR_/.test(m.text())) errors.push('console: ' + m.text()); }); };

const g = await browser.newContext({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 1 });
const gp = await g.newPage(); watch(gp);
await gp.goto(BASE + '/#invite=' + ayse.code, { waitUntil: 'networkidle' });
assert.equal(await gp.isVisible('#tokenCard'), true);
assert.equal(await gp.inputValue('#tokenInput'), ayse.code, 'invite link fills in the code');
assert.equal(await gp.evaluate(() => location.hash), '#ekle', 'code is taken out of the address');
assert.match(await gp.textContent('#count'), /^0 words/, "a guest doesn't get the owner's old notebook");
await gp.click('#tokenForm button');
await gp.waitForSelector('#tokenCard', { state: 'hidden', timeout: 5000 });
await gp.waitForFunction(() => /Welcome, Ayşe/.test(document.querySelector('#toast').textContent), null, { timeout: 5000 });
await gp.waitForFunction(() => document.querySelector('#count').textContent.startsWith('1 word'), null, { timeout: 5000 });   // her Baum from the server
await gp.fill('#term', 'Gelassenheit'); await gp.click('#translateBtn');
await gp.waitForSelector('#result:not([hidden])', { timeout: 15000 });
await gp.click('#saveBtn');
await gp.waitForTimeout(2500);
assert.equal((await guest('GET', '/api/sync')).json.data.words.length, 2, "guest's new word goes to the guest's notebook");
assert.deepEqual((await owner('GET', '/api/sync')).json.data.words.map((w) => w.id), ['own1'], 'not to the owner');
await gp.click('#gearBtn'); await gp.waitForSelector('#settings', { state: 'visible' });
assert.equal(await gp.isVisible('#shareBox'), false, 'guests cannot invite');
assert.match(await gp.textContent('#tokenHint'), /invite code \(Ayşe\)/);
await g.close();

// a guest who typed the code on a phone that had already imported the old notebook: those words go again
const g2 = await browser.newContext({ viewport: { width: 400, height: 800 } });
const g2p = await g2.newPage(); watch(g2p);
await g2p.goto(BASE + '/', { waitUntil: 'networkidle' });
await g2p.waitForFunction(() => document.querySelector('#count').textContent.startsWith('6 words'), null, { timeout: 10000 });
await g2p.fill('#tokenInput', ayse.code.toUpperCase()); await g2p.click('#tokenForm button');
await g2p.waitForSelector('#tokenCard', { state: 'hidden', timeout: 5000 });
await g2p.waitForFunction(() => document.querySelector('#count').textContent.startsWith('2 words'), null, { timeout: 8000 });
await g2p.waitForTimeout(2500);
assert.equal((await guest('GET', '/api/sync')).json.data.words.length, 2, 'old notebook words never reach the guest server');
await g2.close();

// daily limit message in the app
await owner('POST', '/api/invites/limit', { limit: 0 });
const g3 = await browser.newContext({ viewport: { width: 400, height: 800 } });
await g3.addInitScript((t) => { localStorage.setItem('kd.token', t); }, ayse.code);
const g3p = await g3.newPage(); watch(g3p);
await g3p.goto(BASE + '/', { waitUntil: 'networkidle' });
await g3p.fill('#term', 'Zuversicht'); await g3p.click('#translateBtn');
await g3p.waitForFunction(() => /limit is used up/.test(document.body.innerText), null, { timeout: 8000 });
await g3.close();
await owner('POST', '/api/invites/limit', { limit: 40 });

// owner: Share the app in Settings
const o = await browser.newContext({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
await o.addInitScript((t) => { localStorage.setItem('kd.token', t); localStorage.setItem('kd.seeded', '1'); }, OWNER);
const op = await o.newPage(); watch(op);
await op.goto(BASE + '/#ayarlar', { waitUntil: 'networkidle' });
await op.waitForSelector('#shareBox', { state: 'visible', timeout: 5000 });
await op.waitForFunction(() => document.querySelectorAll('#invList .invrow').length === 2, null, { timeout: 5000 });
assert.equal(await op.inputValue('#guestLimit'), '40');
await op.evaluate(() => { navigator.share = undefined; });
await op.fill('#invName', 'Mehmet'); await op.click('#invForm button');
await op.waitForFunction(() => document.querySelectorAll('#invList .invrow').length === 3, null, { timeout: 5000 });
const copied = await op.evaluate(() => navigator.clipboard.readText());
assert.match(copied, /Hi Mehmet!.*\/#invite=[a-z2-9-]{14}[\s\S]*invite code: [a-z2-9-]{14}/, 'share text has the link and the code');
const mehmet = (await owner('GET', '/api/invites')).json.invites.find((i) => i.name === 'Mehmet');
assert.ok(mehmet && !mehmet.revokedAt);
assert.equal((await call(mehmet.code, 'GET', '/api/me')).json.role, 'guest');
await op.locator('#invList .invrow').filter({ hasText: 'Mehmet' }).screenshot({ path: out + '/invite-row.png' }).catch(() => {});
await op.locator('#shareBox').screenshot({ path: out + '/invite-settings.png' });
const row = op.locator('#invList .invrow').filter({ hasText: 'Mehmet' });
await row.locator('button[data-act="revoke"]').click();
assert.equal(await row.locator('button[data-act="revoke"]').textContent(), 'Sure? Revoke', 'revoke asks once more');
await row.locator('button[data-act="revoke"]').click();
await op.waitForFunction(() => [...document.querySelectorAll('#invList .invrow')].some((r) => /Mehmet/.test(r.textContent) && /Revoked/.test(r.textContent)), null, { timeout: 5000 });
assert.equal((await call(mehmet.code, 'GET', '/api/me')).status, 401);
await op.fill('#guestLimit', '25'); await op.dispatchEvent('#guestLimit', 'change');
await op.waitForTimeout(800);
assert.equal((await owner('GET', '/api/invites')).json.limit, 25, 'limit changed from Settings');
const overflow = await op.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
assert.equal(overflow, 0, 'no horizontal overflow at 400px');
await o.close();
await browser.close();

if (errors.length) { console.log('browser errors:', errors); process.exit(1); }
console.log('invite-e2e OK');
