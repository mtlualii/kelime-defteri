// "Read aloud" buttons: present everywhere they should be, and robust against the iOS Safari speechSynthesis
// quirks behind "sometimes the sound doesn't play". The browser's engine is replaced with a fake that
// behaves like WebKit at its worst: voices arrive late, speak() right after cancel() is dropped,
// the engine can be stuck "paused", and an utterance can vanish without any event.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const BASE = 'http://127.0.0.1:8787';
const b = await chromium.launch(); const errs = [];
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'tr-TR' })).newPage();
p.on('pageerror', (e) => errs.push(e.message));
await p.addInitScript(() => {
  localStorage.setItem('kd.token', 'test-sifre');
  localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz: 'card', mode: 'word', limit: 20 }));
  localStorage.setItem('kd.data', JSON.stringify({ days: {}, words: [
    { id: 't1', term: 'die Gelassenheit', lang: 'de', de: 'die Gelassenheit', en: 'serenity', tr: 'dinginlik', pos: 'noun',
      example: { de: 'Sie begegnete dem mit Gelassenheit.', en: 'She met it with serenity.', tr: 'Buna dinginlikle karşılık verdi.' },
      createdAt: '2020-01-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 1, reps: 1, ease: 2.5, status: 'review' }] }));
  const T = window.__tts = { said: [], dropped: [], cancels: 0, resumes: 0, lastCancel: 0, swallow: 0, dead: false };
  const voices = [{ name: 'Anna', lang: 'de-DE', localService: true, default: false }, { name: 'Samantha', lang: 'en-US', localService: true, default: true }, { name: 'Yelda', lang: 'tr-TR', localService: true, default: false }];
  let loaded = false;
  const listeners = [];
  const synth = {
    speaking: false, pending: false, paused: false, cur: null,
    getVoices() { return loaded ? voices : []; },
    addEventListener(t, f) { if (t === 'voiceschanged') listeners.push(f); },
    cancel() { T.cancels++; T.lastCancel = performance.now(); const c = this.cur; this.cur = null; this.speaking = false; if (c && c.onerror) c.onerror({ error: 'interrupted' }); },
    resume() { T.resumes++; this.paused = false; },
    speak(u) {
      if (this.paused) { T.dropped.push(['paused', u.text]); return; }                        // stuck after background
      if (performance.now() - T.lastCancel < 50) { T.dropped.push(['after-cancel', u.text]); return; }   // WebKit drop
      if (T.dead || T.swallow > 0) { T.swallow--; T.dropped.push(['swallowed', u.text]); return; }
      this.cur = u; this.speaking = true;
      setTimeout(() => { if (this.cur !== u) return; T.said.push([u.text, u.lang, u.voice && u.voice.name]); u.onstart && u.onstart(); }, 20);
      setTimeout(() => { if (this.cur !== u) return; this.cur = null; this.speaking = false; u.onend && u.onend(); }, 600);
    },
  };
  setTimeout(() => { loaded = true; listeners.forEach((f) => f()); }, 300);            // voices arrive late
  class Utt { constructor(t) { this.text = t; this.lang = ''; this.voice = null; this.rate = 1; } }
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utt, configurable: true });
});
const T = () => p.evaluate(() => JSON.parse(JSON.stringify({ ...window.__tts })));

// ---- list: speaker next to the word and every example sentence
await p.goto(BASE + '/#liste', { waitUntil: 'networkidle' });
await p.waitForSelector('#all .word[data-id="t1"]');
await p.waitForTimeout(400);                                                                   // voices are in now
const card = p.locator('#all .word[data-id="t1"]');
await card.locator('.top .term').click();
assert.equal(await card.locator('.top .spk').count(), 1, 'speaker next to the word');
assert.equal(await card.locator('.exline .spk').count(), 3, 'speaker next to each example');
await card.locator('.top .spk').click();
await p.waitForTimeout(100);
let t = await T();
assert.deepEqual(t.said.at(-1), ['die Gelassenheit', 'de-DE', 'Anna'], 'word read in German with a German voice');
assert.equal(await card.locator('.top .spk.on').count(), 1, 'button shows it is playing');

// tapping another speaker while one plays: the new one must not be lost after cancel()
await card.locator('.exline[data-lg="en"] .spk').click();
await p.waitForTimeout(300);
t = await T();
assert.deepEqual(t.said.at(-1), ['She met it with serenity.', 'en-US', 'Samantha'], 'second tap plays (not dropped after cancel)');
assert.equal(t.dropped.length, 0, 'nothing dropped: ' + JSON.stringify(t.dropped));

// tapping the playing button again stops it
await card.locator('.exline[data-lg="en"] .spk').click();
await p.waitForTimeout(100);
assert.equal(await p.evaluate(() => window.speechSynthesis.speaking), false, 'second tap on the same button stops');
assert.equal(await p.locator('.spk.on').count(), 0);
await p.waitForTimeout(700);

// engine stuck "paused" (iOS after the app was in the background) → resumed before speaking
await p.evaluate(() => { window.speechSynthesis.paused = true; });
await card.locator('.exline[data-lg="tr"] .spk').click();
await p.waitForTimeout(150);
t = await T();
assert.ok(t.resumes >= 1, 'resume() called'); assert.equal(t.said.at(-1)[0], 'Buna dinginlikle karşılık verdi.');
assert.equal(t.said.at(-1)[2], 'Yelda');
await p.waitForTimeout(700);

// utterance vanishes without any event → retried once, automatically
await p.evaluate(() => { window.__tts.swallow = 1; });
await card.locator('.exline[data-lg="de"] .spk').click();
await p.waitForTimeout(2000);
t = await T();
assert.equal(t.said.at(-1)[0], 'Sie begegnete dem mit Gelassenheit.', 'retried after a swallowed utterance');
await p.waitForTimeout(700);

// engine completely silent → the app says so instead of doing nothing
await p.evaluate(() => { window.__tts.dead = true; });
await card.locator('.top .spk').click();
await p.waitForFunction(() => /Couldn't play the sound/.test(document.querySelector('#toast').textContent), null, { timeout: 5000 });
assert.equal(await p.locator('.spk.on').count(), 0);
await p.evaluate(() => { window.__tts.dead = false; window.__tts.swallow = 0; });

// ---- review: speaker on the card front and on the answer rows
await p.goto(BASE + '/#tekrar', { waitUntil: 'networkidle' });
await p.click('#startBtn');
await p.waitForSelector('.rcard .front .spk');
await p.click('.rcard .front .spk');
await p.waitForTimeout(150);
assert.equal((await T()).said.at(-1)[0], 'die Gelassenheit', 'review card reads the word');
await p.click('#revealBtn');
await p.waitForSelector('#missBtn');
assert.ok(await p.locator('#rev .spk').count() >= 2, 'speakers on the answer side');

// ---- add-word result: speaker reads the (editable) example sentence
await p.goto(BASE + '/', { waitUntil: 'networkidle' });
await p.fill('#term', 'Gelassenheit'); await p.click('#translateBtn');
await p.waitForSelector('#result:not([hidden])', { timeout: 15000 });
await p.waitForTimeout(700);
await p.fill('#rEx-de', 'Ich wünsche dir Gelassenheit.');
await p.click('#rExRows .spk[data-lang="de"]');
await p.waitForTimeout(150);
assert.deepEqual((await T()).said.at(-1).slice(0, 2), ['Ich wünsche dir Gelassenheit.', 'de-DE'], 'reads what is in the box now');

await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('tts OK');
