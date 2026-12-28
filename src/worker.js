// Kelime Defteri — Cloudflare Worker.
// Serves the PWA from ./public (static assets) and a small JSON API under /api/*:
//   translate  → Anthropic API (claude-opus-5-5) returns the JSON the app asked for
//   sync       → mirror of the phone's word list (backup + source for the morning push)
//   subscribe  → Web Push subscriptions
//   remind     → cron every 5 min; at the owner's chosen time (default 08:35, phone's time zone) sends "Good morning! N words to review today…"
// All state lives in one Durable Object (SQLite-backed, free plan). VAPID keys are generated
// on first use and kept there, so the only secrets the owner sets are APP_TOKEN and ANTHROPIC_API_KEY.

import { DurableObject } from 'cloudflare:workers';
import Anthropic from '@anthropic-ai/sdk';
import { buildPushPayload } from '@block65/webcrypto-web-push';
import { todayIn, timeIn, remindDue, validTime, dueWords, reminderText, eveningWords, eveningText, EVENING_AT } from './remind.js';
import { parseJSON, inboxTerms } from './util.js';
import { mergeData, collocCandidates, collocPrompt, collocDoc, pairMissing, arabicAutoWords, phraseCandidates, phraseFixPrompt, phraseFix, ALL_LANGS, DEFAULT_LANGS } from './autoword.js';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: JSON_HEADERS });
const fail = (status, code, message) => json({ error: code, message }, status);

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function safeEqual(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// Invite codes: 12 letters/digits without look-alikes (0/o, 1/l/i), shown as xxxx-xxxx-xxxx.
const GUEST_LIMIT = 40;   // translations per guest per day (the owner can change it in Settings)
const CODE_ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
function newCode() {
  const r = crypto.getRandomValues(new Uint8Array(12));
  const c = Array.from(r, (b) => CODE_ABC[b % CODE_ABC.length]).join('');
  return c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8);
}
const normCode = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');

export class Store extends DurableObject {
  async getData() { return (await this.ctx.storage.get('data')) || null; }

  // Inbox: words shared from other apps (iOS Shortcut). The app translates and saves them when it opens.
  async getInbox() { return (await this.ctx.storage.get('inbox')) || []; }
  async addInbox(terms) {
    const box = await this.getInbox();
    const now = new Date().toISOString();
    const added = [];
    for (const term of terms) {
      if (box.some((x) => x.term.toLowerCase() === term.toLowerCase())) continue;
      const item = { id: 'in-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), term, at: now };
      box.push(item); added.push(item);
    }
    await this.ctx.storage.put('inbox', box.slice(-50));
    return { added, waiting: Math.min(box.length, 50) };
  }
  async clearInbox(ids) {
    const drop = new Set(Array.isArray(ids) ? ids : []);
    const box = (await this.getInbox()).filter((x) => !drop.has(x.id));
    await this.ctx.storage.put('inbox', box);
    return box;
  }

  async putData(data) {
    const incoming = {
      words: Array.isArray(data.words) ? data.words : [],
      days: data.days && typeof data.days === 'object' ? data.days : {},
      deleted: data.deleted && typeof data.deleted === 'object' ? data.deleted : {},
    };
    // merge instead of overwrite, so a word the server added this morning survives a sync from a phone that hasn't pulled yet
    const rec = Object.assign(mergeData(await this.getData(), incoming), { syncedAt: new Date().toISOString() });
    await this.ctx.storage.put('data', rec);
    return { syncedAt: rec.syncedAt, words: rec.words.length, serverOnly: rec.words.length - incoming.words.length };
  }

  async wipe() { await this.ctx.storage.put('data', { words: [], days: {}, deleted: {}, syncedAt: new Date().toISOString() }); await this.ctx.storage.delete('collocDone'); await this.ctx.storage.delete('phraseCheck'); }

  async getSettings() {
    const s = Object.assign({ remindAt: '08:35', evening: true, eveningAt: EVENING_AT, langs: DEFAULT_LANGS }, (await this.ctx.storage.get('settings')) || {});
    delete s.autoWord;   // the word of the day was removed (Ali, 2026-12-12); drop its old switch
    return s;
  }
  async setSettings(patch) {
    const cur = await this.getSettings();
    if (validTime(patch.remindAt)) cur.remindAt = patch.remindAt;
    if (validTime(patch.eveningAt)) cur.eveningAt = patch.eveningAt;
    if (typeof patch.evening === 'boolean') cur.evening = patch.evening;
    if (Array.isArray(patch.langs)) { const v = ALL_LANGS.filter((l) => patch.langs.includes(l)); if (v.length) cur.langs = v; }
    await this.ctx.storage.put('settings', cur);
    return cur;
  }

  /**
   * Collocations: every word whose review interval reached 14 days gets ONE new linked word, its most
   * common partner verb, adjective or adverb, with example sentences using both words. Runs from the 5-minute cron, at most `max` words a
   * run, so the first run after deploy also works through every word already past that step (backfill).
   * Each source word is tried once: storage 'collocDone' remembers it (after 3 failed tries it gives up).
   */
  async collocations({ max = 3, now = Date.now(), dry = false } = {}) {
    const data = await this.getData();
    if (!data || !(data.words || []).length) return { added: [], pending: 0 };
    const done = (await this.ctx.storage.get('collocDone')) || {};
    const todo = collocCandidates(data.words, done);
    if (dry) return { added: [], pending: todo.length, pendingTerms: todo.map((w) => w.term) };
    const settings = await this.getSettings();
    const subs = Object.values(await this.listSubs());
    const today = todayIn((subs[0] && subs[0].tz) || 'Europe/Istanbul', new Date(now));
    const added = [];
    for (const src of todo.slice(0, max)) {
      let doc = null, error = null;
      const known = [...added, ...((await this.getData()).words || [])];
      try {
        doc = collocDoc(await callModel(this.env, collocPrompt(known, settings.langs, src)), known, today, new Date(now).toISOString(), settings.langs, src);
        // Ali, 2026-12-08: the example must use both words together. One more try if a sentence lacks his word.
        const miss = doc ? pairMissing(doc.example, settings.langs, src) : [];
        if (miss.length) {
          const again = collocDoc(await callModel(this.env, collocPrompt(known, settings.langs, src, miss)), known, today, new Date(now).toISOString(), settings.langs, src);
          if (again && pairMissing(again.example, settings.langs, src).length < miss.length) doc = again;
        }
      }
      catch (e) { error = String((e && e.message) || e); console.error('colloc', src.term, error); }
      const rec = done[src.id] || { tries: 0 };
      rec.tries++; rec.at = new Date(now).toISOString();
      if (doc) {
        const fresh = await this.getData();   // re-read: a sync may have landed while the model was thinking
        fresh.words = [doc, ...(fresh.words || [])];
        fresh.syncedAt = new Date().toISOString();
        await this.ctx.storage.put('data', fresh);
        rec.word = doc.id; added.push(doc);
      } else if (!error || rec.tries >= 3) rec.gaveUp = true;   // no usable word (e.g. only duplicates): don't retry forever
      rec.retry = !doc && !rec.gaveUp;   // a model/network error: try again on a later run
      done[src.id] = rec;
      await this.ctx.storage.put('collocDone', done);
    }
    return { added: added.map((d) => ({ term: d.term, from: d.from })), pending: Math.max(0, todo.length - max) };
  }

  /**
   * One-time cleanup (Ali, 2026-12-07): deletes the Arabic words the app had added by itself (word of the
   * day / collocate). Arabic words Ali typed in himself stay. Tombstones make the phone drop them on its
   * next sync; their Arabic parents get a fresh, non-Arabic collocate. Runs once, from the cron.
   */
  async cleanArabicAuto({ now = Date.now() } = {}) {
    if (await this.ctx.storage.get('arCleanup')) return null;
    const data = await this.getData();
    const gone = arabicAutoWords(data.words);
    const at = new Date(now).toISOString();
    if (gone.length) {
      const ids = new Set(gone.map((w) => w.id));
      data.words = data.words.filter((w) => !ids.has(w.id));
      data.deleted = Object.assign({}, data.deleted || {});
      gone.forEach((w) => { data.deleted[w.id] = at; });
      data.syncedAt = at;
      await this.ctx.storage.put('data', data);
      const done = (await this.ctx.storage.get('collocDone')) || {};
      gone.forEach((w) => { if (w.link === 'colloc' && w.from) delete done[w.from]; });
      await this.ctx.storage.put('collocDone', done);
    }
    const rec = { at, removed: gone.map((w) => ({ id: w.id, term: w.term, meaning: w.tr || w.en || w.de || '', from: w.from || null })) };
    await this.ctx.storage.put('arCleanup', rec);
    if (gone.length) {
      const body = 'Removed ' + gone.length + ' Arabic word' + (gone.length > 1 ? 's' : '') + ' the app had added: ' + gone.map((w) => w.term).join(', ');
      for (const entry of Object.values(await this.listSubs())) { try { await this.sendTo(entry, { title: 'Word Notebook', body, url: '/#liste', tag: 'kd-ar-cleanup' }); } catch (e) { console.error('ar-cleanup push', e && e.message); } }
    }
    console.log('ar-cleanup', JSON.stringify(rec));
    return rec;
  }

  /**
   * One-time check of the collocate cards saved before v40 (Ali, 2026-12-24): a card like "bulunmak" whose
   * saved meanings only hold inside the phrase ("itirafta bulunmak" = make a confession) becomes the whole
   * phrase, with whole-phrase translations. Review progress stays. Each card is asked about once
   * (storage 'phraseCheck': id -> result); a model error leaves the cards for the next run.
   */
  async fixPhraseCards({ now = Date.now(), max = 30 } = {}) {
    const checked = (await this.ctx.storage.get('phraseCheck')) || {};
    const data = await this.getData();
    const todo = phraseCandidates((data && data.words) || [], checked).slice(0, max);
    if (!todo.length) return { fixed: [], checked: 0 };
    const settings = await this.getSettings();
    const answers = await callModel(this.env, phraseFixPrompt(todo, settings.langs));
    const byId = new Map((Array.isArray(answers) ? answers : []).filter((a) => a && a.id).map((a) => [a.id, a]));
    const at = new Date(now).toISOString();
    const fresh = await this.getData();   // re-read: a sync may have landed while the model was thinking
    const fixed = [];
    fresh.words = (fresh.words || []).map((w) => {
      const item = todo.find((x) => x.w.id === w.id);
      if (!item) return w;
      const patch = phraseFix(w, byId.get(w.id), settings.langs, at);
      checked[w.id] = { at, from: w.term, to: patch ? patch.term : null };
      if (!patch) return w;
      fixed.push({ id: w.id, from: w.term, to: patch.term });
      return Object.assign({}, w, patch);
    });
    if (fixed.length) { fresh.syncedAt = at; await this.ctx.storage.put('data', fresh); }
    await this.ctx.storage.put('phraseCheck', checked);
    if (fixed.length) console.log('phrase-fix', JSON.stringify(fixed));
    return { fixed, checked: todo.length };
  }
  async getPhraseCheck() { return (await this.ctx.storage.get('phraseCheck')) || {}; }

  // ---------- invite codes (kept only in the owner's store, 'main') ----------
  // Each invite = one guest with their own store 'u:<id>' (own words, settings, notifications).
  // Translation runs on the owner's API key, so every guest has a daily limit of translations.
  async listInvites() { return (await this.ctx.storage.get('invites')) || {}; }
  async guestLimit() { const v = await this.ctx.storage.get('guestLimit'); return Number.isInteger(v) ? v : GUEST_LIMIT; }
  async setGuestLimit(n) { await this.ctx.storage.put('guestLimit', n); return n; }
  async createInvite(name, now = Date.now()) {
    const inv = await this.listInvites();
    const used = new Set(Object.values(inv).map((i) => normCode(i.code)));
    let code; do { code = newCode(); } while (used.has(normCode(code)));
    const id = newCode().replace(/-/g, '');
    inv[id] = { id, code, name: String(name || '').trim().slice(0, 40) || 'Guest', createdAt: new Date(now).toISOString(), revokedAt: null, day: null, used: 0, seen: null };
    await this.ctx.storage.put('invites', inv);
    return inv[id];
  }
  async revokeInvite(id, now = Date.now()) {
    const inv = await this.listInvites();
    if (!inv[id]) return null;
    if (!inv[id].revokedAt) inv[id].revokedAt = new Date(now).toISOString();
    await this.ctx.storage.put('invites', inv);
    return inv[id];
  }
  /** The guest a code belongs to (revoked codes don't count); notes the day the guest was last seen. */
  async findInvite(code, now = Date.now()) {
    const c = normCode(code);
    if (!c) return null;
    const inv = await this.listInvites();
    const g = Object.values(inv).find((i) => !i.revokedAt && normCode(i.code) === c);
    if (!g) return null;
    const day = new Date(now).toISOString().slice(0, 10);
    if (g.seen !== day) { g.seen = day; await this.ctx.storage.put('invites', inv); }
    return g;
  }
  /** Counts one translation for a guest; false once today's limit is reached (days are UTC). */
  async useQuota(id, now = Date.now()) {
    const inv = await this.listInvites();
    const g = inv[id];
    if (!g || g.revokedAt) return { ok: false, used: 0, limit: 0 };
    const limit = await this.guestLimit();
    const day = new Date(now).toISOString().slice(0, 10);
    if (g.day !== day) { g.day = day; g.used = 0; }
    if (g.used >= limit) return { ok: false, used: g.used, limit };
    g.used++;
    await this.ctx.storage.put('invites', inv);
    return { ok: true, used: g.used, limit };
  }
  /** Gives back a translation that failed on our side (Anthropic error, refusal, unreadable answer). */
  async refundQuota(id, now = Date.now()) {
    const inv = await this.listInvites();
    const g = inv[id];
    if (!g || g.day !== new Date(now).toISOString().slice(0, 10) || !(g.used > 0)) return;
    g.used--;
    await this.ctx.storage.put('invites', inv);
  }
  async quota(id, now = Date.now()) {
    const g = (await this.listInvites())[id];
    const day = new Date(now).toISOString().slice(0, 10);
    return { used: g && g.day === day ? g.used : 0, limit: await this.guestLimit() };
  }

  /** VAPID key pair, generated once. publicKey = base64url raw P-256 point, privateKey = JWK `d`. */
  async getVapid() {
    let v = await this.ctx.storage.get('vapid');
    if (!v) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
      const jwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
      v = { publicKey: b64url(pub), privateKey: jwk.d, createdAt: new Date().toISOString() };
      await this.ctx.storage.put('vapid', v);
    }
    return v;
  }

  async listSubs() { return (await this.ctx.storage.get('subs')) || {}; }

  async addSub(sub, meta) {
    const subs = await this.listSubs();
    subs[sub.endpoint] = { lastDay: subs[sub.endpoint] && subs[sub.endpoint].lastDay, lastEve: subs[sub.endpoint] && subs[sub.endpoint].lastEve, sub, tz: meta.tz || 'Europe/Istanbul', origin: meta.origin || '', ua: (meta.ua || '').slice(0, 200), createdAt: new Date().toISOString() };
    await this.ctx.storage.put('subs', subs);
    return Object.keys(subs).length;
  }

  async removeSub(endpoint) {
    const subs = await this.listSubs();
    delete subs[endpoint];
    await this.ctx.storage.put('subs', subs);
    return Object.keys(subs).length;
  }

  async getCleanup() { return (await this.ctx.storage.get('arCleanup')) || null; }

  async lastRemind() { return (await this.ctx.storage.get('lastRemind')) || null; }

  async sendTo(entry, message) {
    const vapid = await this.getVapid();
    const payload = await buildPushPayload(
      { data: message, options: { ttl: 6 * 3600, urgency: 'normal' } },
      entry.sub,
      { subject: entry.origin || 'https://workers.dev', publicKey: vapid.publicKey, privateKey: vapid.privateKey },
    );
    const res = await fetch(entry.sub.endpoint, payload);
    return res.status;
  }

  /**
   * Sends the reminder to every subscription whose local date has due words.
   * dry: compute only. force: send even with nothing due (test notification).
   */
  /**
   * Runs every 5 minutes. Each phone gets its morning run once a day, as soon as its local time
   * reaches the chosen time. reset: forget which phones already had today's run (tests).
   */
  async tick({ now = Date.now(), reset = false } = {}) {
    try { await this.cleanArabicAuto({ now }); } catch (e) { console.error('ar-cleanup', e && e.message); }
    try { const c = await this.collocations({ now }); if (c.added.length) console.log('colloc', JSON.stringify(c)); } catch (e) { console.error('colloc', e && e.message); }
    try { await this.fixPhraseCards({ now }); } catch (e) { console.error('phrase-fix', e && e.message); }
    const settings = await this.getSettings();
    const subs = await this.listSubs();
    const due = [];
    let migrated = false;
    for (const [endpoint, entry] of Object.entries(subs)) {
      const tz = entry.tz || 'Europe/Istanbul';
      // a phone without a record (subscribed after its time today, or before this scheduler existed) starts tomorrow
      // seen before its time today: null = "send today"; first seen after its time: starts tomorrow
      if (reset) { entry.lastDay = null; migrated = true; }
      if (entry.lastDay === undefined) {
        migrated = true;
        if (timeIn(tz, new Date(now)) >= settings.remindAt) { entry.lastDay = todayIn(tz, new Date(now)); continue; }
        entry.lastDay = null;
      }
      if (remindDue(timeIn(tz, new Date(now)), settings.remindAt, entry.lastDay, todayIn(tz, new Date(now)))) due.push(endpoint);
    }
    // evening review: same once-a-day logic with its own time and record (lastEve)
    const eve = [];
    if (settings.evening) {
      for (const [endpoint, entry] of Object.entries(subs)) {
        const tz = entry.tz || 'Europe/Istanbul';
        if (reset) entry.lastEve = null;
        if (entry.lastEve === undefined) {
          migrated = true;
          if (timeIn(tz, new Date(now)) >= settings.eveningAt) { entry.lastEve = todayIn(tz, new Date(now)); continue; }
          entry.lastEve = null;
        }
        if (remindDue(timeIn(tz, new Date(now)), settings.eveningAt, entry.lastEve, todayIn(tz, new Date(now)))) eve.push(endpoint);
      }
    }
    if (migrated) await this.ctx.storage.put('subs', subs);
    if (!due.length && !eve.length) return { ran: false, ranEvening: false, remindAt: settings.remindAt };
    const out = due.length ? await this.remind({ auto: true, now, only: new Set(due) }) : { sent: 0, results: [] };
    if (eve.length) out.evening = await this.remindEvening({ now, only: new Set(eve) });
    const after = await this.listSubs();   // mark today's run done for each phone (removed ones are gone)
    for (const endpoint of due) if (after[endpoint]) after[endpoint].lastDay = todayIn(after[endpoint].tz, new Date(now));
    for (const endpoint of eve) if (after[endpoint]) after[endpoint].lastEve = todayIn(after[endpoint].tz, new Date(now));
    await this.ctx.storage.put('subs', after);
    return Object.assign({ ran: due.length > 0, ranEvening: eve.length > 0, remindAt: settings.remindAt }, out);
  }

  async remindEvening({ dry = false, now = Date.now(), only = null } = {}) {
    const data = await this.getData();
    const subs = await this.listSubs();
    const words = data ? data.words : [];
    const out = { at: new Date(now).toISOString(), sent: 0, skipped: 0, removed: 0, results: [] };
    for (const [endpoint, entry] of Object.entries(subs)) {
      if (only && !only.has(endpoint)) continue;
      const today = todayIn(entry.tz, new Date(now));
      const list = eveningWords(words, today, entry.tz);
      const short = endpoint.replace(/^https?:\/\//, '').slice(0, 48);
      if (!list.length) { out.skipped++; out.results.push({ endpoint: short, today, words: 0, status: 'nothing_today' }); continue; }
      const message = { title: 'Word Notebook', body: eveningText(list), url: '/#aksam', tag: 'kd-eve-' + today, badge: dueWords(words, today).length };
      if (dry) { out.results.push({ endpoint: short, today, words: list.length, status: 'dry', body: message.body }); continue; }
      try {
        const status = await this.sendTo(entry, message);
        out.results.push({ endpoint: short, today, words: list.length, status, body: message.body });
        if (status === 404 || status === 410) { await this.removeSub(endpoint); out.removed++; }
        else if (status >= 200 && status < 300) out.sent++;
      } catch (e) {
        out.results.push({ endpoint: short, today, words: list.length, status: 'error', body: message.body, error: String((e && e.message) || e) });
      }
    }
    return out;
  }

  async remind({ dry = false, force = false, auto = false, now = Date.now(), only = null } = {}) {
    const data = await this.getData();
    const subs = await this.listSubs();
    const words = data ? data.words : [];
    const out = { at: new Date(now).toISOString(), subs: Object.keys(subs).length, sent: 0, skipped: 0, removed: 0, results: [] };
    for (const [endpoint, entry] of Object.entries(subs)) {
      if (only && !only.has(endpoint)) continue;
      const today = todayIn(entry.tz, new Date(now));
      const due = dueWords(words, today);
      const short = endpoint.replace(/^https?:\/\//, '').slice(0, 48);
      if (!due.length && !force) { out.skipped++; out.results.push({ endpoint: short, today, due: 0, status: 'nothing_due' }); continue; }
      const message = {
        title: 'Word Notebook',
        body: (due.length ? reminderText(due) : 'Test notification: notifications work 🎉'),
        url: '/#tekrar',
        tag: 'kd-' + today,
        badge: due.length,
      };
      if (dry) { out.results.push({ endpoint: short, today, due: due.length, status: 'dry', body: message.body }); continue; }
      try {
        const status = await this.sendTo(entry, message);
        out.results.push({ endpoint: short, today, due: due.length, status, body: message.body });
        if (status === 404 || status === 410) { await this.removeSub(endpoint); out.removed++; }
        else if (status >= 200 && status < 300) out.sent++;
      } catch (e) {
        out.results.push({ endpoint: short, today, due: due.length, status: 'error', body: message.body, error: String((e && e.message) || e) });
      }
    }
    if (!dry) await this.ctx.storage.put('lastRemind', out);
    return out;
  }
}

function store(env, name = 'main') { return env.STORE.get(env.STORE.idFromName(name)); }
const guestStore = (env, id) => store(env, 'u:' + id);

/** Who is calling: the owner (APP_TOKEN, store 'main') or a guest with an invite code (own store). */
async function auth(req, env) {
  if (!env.APP_TOKEN) return { status: 'setup' };
  const m = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  const t = m ? m[1].trim() : '';
  if (!t) return { status: 'unauthorized' };
  if (safeEqual(t, env.APP_TOKEN)) return { status: 'ok', role: 'owner', s: store(env) };
  const g = await store(env).findInvite(t);
  if (g) return { status: 'ok', role: 'guest', guest: g, s: guestStore(env, g.id) };
  return { status: 'unauthorized' };
}

async function readBody(req) {
  try { return await req.json(); } catch (e) { return null; }
}

/** One model call that must answer with JSON; throws the SDK's errors. Used for the collocates. */
async function callModel(env, prompt) {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY missing');
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 1, timeout: 90_000 });
  const res = await client.beta.messages.create({
    model: env.MODEL || 'claude-opus-5-5',
    max_tokens: Number(env.MAX_TOKENS) || 4096,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: env.EFFORT || 'low' },
    system: SYSTEM,
    messages: [{ role: 'user', content: prompt }],
  });
  if (res.stop_reason === 'refusal') return undefined;
  return parseJSON((res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n'));
}
const SYSTEM = 'You are the translation engine behind a personal vocabulary app (English, German, Turkish; the input may be in any language). Reply with exactly the JSON the user asks for: no prose, no markdown, no code fences.';

async function translate(req, env, who) {
  if (!env.ANTHROPIC_API_KEY) return fail(503, 'no_api_key', 'ANTHROPIC_API_KEY is not set in Cloudflare.');
  const body = await readBody(req);
  const prompt = body && typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) return fail(400, 'bad_request', 'prompt gerekli');
  if (prompt.length > 20000) return fail(413, 'bad_request', 'prompt too long');
  if (who && who.role === 'guest') {
    const q = await store(env).useQuota(who.guest.id);
    if (!q.ok) return fail(429, 'daily_limit', 'Today\'s limit of ' + q.limit + ' translations is used up. It resets tomorrow; until then you can fill in the fields yourself.');
  }
  // a translation that fails on our side doesn't use up one of the guest's daily translations (v43)
  const refund = async () => { if (who && who.role === 'guest') { try { await store(env).refundQuota(who.guest.id); } catch (e) {} } };

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, baseURL: env.ANTHROPIC_BASE_URL || undefined, maxRetries: 1, timeout: 90_000 });
  let res;
  try {
    res = await client.beta.messages.create({
      model: env.MODEL || 'claude-opus-5-5',
      max_tokens: Number(env.MAX_TOKENS) || 4096,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: env.EFFORT || 'low' },
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
    });
  } catch (e) {
    console.error('anthropic error', e && e.constructor && e.constructor.name, e && e.status, e && e.message);
    await refund();
    if (e instanceof Anthropic.RateLimitError) return fail(429, 'rate_limited', 'Too many requests.');
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return fail(502, 'bad_api_key', 'The Anthropic API key is invalid.');
    if (e instanceof Anthropic.APIConnectionError) return fail(502, 'upstream', 'Could not reach the Anthropic API.');
    if (e instanceof Anthropic.APIError) return fail(502, 'upstream', `Anthropic API error (${e.status || '?'}): ${e.message}`);
    throw e;
  }
  if (res.stop_reason === 'refusal') { await refund(); return fail(422, 'refused', 'This input could not be translated.'); }
  const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  const result = parseJSON(text);
  if (result === undefined) { await refund(); return fail(502, 'invalid_json', 'Could not read the translation.'); }
  return json({ result, model: res.model, usage: res.usage ? { input: res.usage.input_tokens, output: res.usage.output_tokens } : undefined });
}

async function api(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  const method = req.method.toUpperCase();

  // Setup check, no auth: tells the owner which secrets are still missing.
  if (path === '/api/health' && method === 'GET') {
    return json({ ok: true, configured: { APP_TOKEN: !!env.APP_TOKEN, ANTHROPIC_API_KEY: !!env.ANTHROPIC_API_KEY }, model: env.MODEL || 'claude-opus-5-5' });
  }

  const who = await auth(req, env);
  if (who.status === 'setup') return fail(503, 'setup', 'APP_TOKEN is not set on the server. Cloudflare → Worker → Settings → Variables and Secrets.');
  if (who.status !== 'ok') return fail(401, 'unauthorized', 'Wrong access password.');
  const owner = who.role === 'owner';
  const ownerOnly = () => fail(403, 'owner_only', 'Only the app\'s owner can do this.');

  const s = who.s;
  if (path === '/api/me' && method === 'GET') {
    const [vapid, subs, data, last, settings] = await Promise.all([s.getVapid(), s.listSubs(), s.getData(), s.lastRemind(), s.getSettings()]);
    const extra = owner ? { role: 'owner' } : { role: 'guest', name: who.guest.name, quota: await store(env).quota(who.guest.id) };
    return json(Object.assign({ ok: true, settings, vapid: vapid.publicKey, subs: Object.keys(subs).length, anthropic: !!env.ANTHROPIC_API_KEY, model: env.MODEL || 'claude-opus-5-5', syncedAt: data ? data.syncedAt : null, words: data ? data.words.length : 0, lastRemind: last }, extra));
  }
  if (path === '/api/translate' && method === 'POST') return translate(req, env, who);

  // Invite codes: owner only. GET list, POST {name} creates, DELETE {id} revokes, POST /limit {limit} sets the daily limit.
  if (path.startsWith('/api/invites')) {
    if (!owner) return ownerOnly();
    if (path === '/api/invites' && method === 'GET') return json(await inviteList(env));
    if (path === '/api/invites' && method === 'POST') {
      const body = await readBody(req);
      const inv = await s.createInvite(body && body.name);
      return json(Object.assign({ ok: true, invite: inv }, await inviteList(env)));
    }
    if (path === '/api/invites' && method === 'DELETE') {
      const body = await readBody(req);
      if (!body || typeof body.id !== 'string') return fail(400, 'bad_request', 'id gerekli');
      if (!(await s.revokeInvite(body.id))) return fail(404, 'not_found', 'No such invite');
      return json(Object.assign({ ok: true }, await inviteList(env)));
    }
    if (path === '/api/invites/limit' && method === 'POST') {
      const body = await readBody(req);
      const n = body && Number(body.limit);
      if (!Number.isInteger(n) || n < 0 || n > 1000) return fail(400, 'bad_request', 'limit must be 0–1000');
      await s.setGuestLimit(n);
      return json(Object.assign({ ok: true }, await inviteList(env)));
    }
    return fail(404, 'not_found', 'No such endpoint');
  }
  // Inbox for the iOS Shortcut: POST {text} (or plain text) adds shared words; the app GETs them, saves them and DELETEs {ids}.
  if (path === '/api/inbox' && method === 'POST') {
    const raw = await req.text();
    let text = raw; try { const j = JSON.parse(raw); if (j && typeof j === 'object') text = j.text ?? j.word ?? ''; } catch (e) {}
    const terms = inboxTerms(typeof text === 'string' ? text : '');
    if (!terms.length) return fail(400, 'no_word', 'No word found. Select a word or a short phrase and share it again.');
    const r = await s.addInbox(terms);
    const names = terms.join(', ');
    return json({ ok: true, terms, waiting: r.waiting, message: 'Added to Word Notebook: ' + names + '. It is translated when you open the app.' });
  }
  if (path === '/api/inbox' && method === 'GET') return json({ inbox: await s.getInbox() });
  if (path === '/api/inbox' && method === 'DELETE') { const body = await readBody(req); return json({ inbox: await s.clearInbox(body && body.ids) }); }
  if (path === '/api/sync' && method === 'GET') return json({ data: await s.getData() });
  if (path === '/api/sync' && method === 'POST') {
    const body = await readBody(req);
    if (!body || !Array.isArray(body.words)) return fail(400, 'bad_request', 'words gerekli');
    if (JSON.stringify(body).length > 4_000_000) return fail(413, 'too_large', 'Data too large');
    return json(await s.putData(body));
  }
  if (path === '/api/sync' && method === 'DELETE') { await s.wipe(); return json({ ok: true }); }
  if (path === '/api/settings' && method === 'POST') {
    const body = await readBody(req);
    if (!body || typeof body !== 'object') return fail(400, 'bad_request', 'ayar gerekli');
    return json({ ok: true, settings: await s.setSettings(body) });
  }
  if (path === '/api/tick' && method === 'POST') {
    if (!owner) return ownerOnly();
    const at = url.searchParams.get('at');
    const user = url.searchParams.get('user');
    return json(await (user ? guestStore(env, user) : s).tick({ now: at ? Date.parse(at) : Date.now(), reset: url.searchParams.get('reset') === '1' }));
  }
  if (path === '/api/collocations' && (method === 'GET' || method === 'POST')) {
    if (!owner && method === 'POST') return ownerOnly();
    try { return json(await s.collocations({ dry: method === 'GET', max: Math.min(20, Number(url.searchParams.get('max')) || 3) })); }
    catch (e) { console.error('colloc error', e && e.message); return fail(502, 'upstream', 'Could not create collocations.'); }
  }
  if (path === '/api/ar-cleanup' && method === 'GET' && owner) return json({ cleanup: await s.getCleanup() });
  if (path === '/api/phrase-check' && method === 'GET' && owner) return json({ checked: await s.getPhraseCheck() });
  if (path === '/api/subscribe' && method === 'POST') {
    const body = await readBody(req);
    const sub = body && body.subscription;
    if (!sub || typeof sub.endpoint !== 'string' || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return fail(400, 'bad_request', 'subscription gerekli');
    if (!/^https:\/\//.test(sub.endpoint)) return fail(400, 'bad_request', 'endpoint must be https');
    const n = await s.addSub({ endpoint: sub.endpoint, expirationTime: sub.expirationTime ?? null, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, { tz: typeof body.tz === 'string' ? body.tz : '', origin: url.origin, ua: req.headers.get('user-agent') || '' });
    return json({ ok: true, subs: n });
  }
  if (path === '/api/subscribe' && method === 'DELETE') {
    const body = await readBody(req);
    if (!body || typeof body.endpoint !== 'string') return fail(400, 'bad_request', 'endpoint gerekli');
    return json({ ok: true, subs: await s.removeSub(body.endpoint) });
  }
  if (path === '/api/evening' && method === 'GET') return json(await s.remindEvening({ dry: true, now: url.searchParams.get('at') ? Date.parse(url.searchParams.get('at')) : Date.now() }));
  if (path === '/api/remind' && method === 'GET') return json(await s.remind({ dry: true, force: url.searchParams.get('force') === '1' }));
  if (path === '/api/remind' && method === 'POST') return json(await s.remind({ force: url.searchParams.get('force') === '1' }));
  if (path === '/api/test-push' && method === 'POST') return json(await s.remind({ force: true }));
  return fail(404, 'not_found', 'No such endpoint');
}

async function inviteList(env) {
  const s = store(env);
  const [inv, limit] = await Promise.all([s.listInvites(), s.guestLimit()]);
  const day = new Date().toISOString().slice(0, 10);
  const invites = Object.values(inv).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((i) => ({ id: i.id, code: i.code, name: i.name, createdAt: i.createdAt, revokedAt: i.revokedAt, seen: i.seen, usedToday: i.day === day ? i.used : 0 }));
  return { invites, limit };
}

/** Cron: the owner's morning/evening run, then each guest's (revoked guests are skipped). */
async function tickAll(env) {
  try { const r = await store(env).tick(); if (r.ran) console.log('remind', JSON.stringify(r)); } catch (e) { console.error('tick main', e && e.message); }
  const inv = await store(env).listInvites();
  for (const g of Object.values(inv)) {
    if (g.revokedAt) continue;
    try { const r = await guestStore(env, g.id).tick(); if (r.ran) console.log('remind guest', g.id, JSON.stringify(r)); } catch (e) { console.error('tick guest', g.id, e && e.message); }
  }
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      return await api(req, env, url);
    } catch (e) {
      console.error('api error', e);
      return fail(500, 'internal', String((e && e.message) || e));
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(tickAll(env));
  },
};
