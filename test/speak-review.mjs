// Speak-aloud review: a mic next to each answer field fills it from speech recognition, and the normal
// lenient check judges it (any recognizer alternative may match). Blocked or missing recognition hides the mic.
import assert from 'node:assert/strict';
import { chromium } from './pw.mjs';

const BASE = 'http://127.0.0.1:8787';
const b = await chromium.launch(); const errs = [];
const words = [
  { id: 's1', term: 'die Gelassenheit', lang: 'de', de: 'die Gelassenheit', en: 'serenity', tr: 'dinginlik', pos: 'noun',
    example: { de: 'Sie begegnete dem mit Gelassenheit.', en: 'She met it with serenity.', tr: 'Buna dinginlikle karşılık verdi.' },
    createdAt: '2020-01-01T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 1, reps: 1, ease: 2.5, status: 'review' },
  { id: 's2', term: 'verlassen', lang: 'de', de: 'verlassen', en: 'to leave', tr: 'terk etmek', pos: 'verb',
    example: { de: 'Er hat das Haus verlassen.', en: 'He left the house.', tr: 'Evi terk etti.' },
    createdAt: '2020-01-02T10:00:00Z', updatedAt: '2099-01-01T10:00:00Z', due: '2020-01-01', interval: 1, reps: 1, ease: 2.5, status: 'review' },
];
const page = async ({ sr = true, quiz = 'card' } = {}) => {
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'tr-TR' })).newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.addInitScript(([ws, sr, quiz]) => {
    localStorage.setItem('kd.token', 'test-sifre');
    localStorage.setItem('kd.settings', JSON.stringify({ v: 2, quiz, mode: 'word', limit: 20 }));
    localStorage.setItem('kd.data', JSON.stringify({ days: {}, words: ws }));
    delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
    if (!sr) return;
    // fake recognizer: the test decides what is "heard" through window.__sr.next
    const S = window.__sr = { started: [], next: null };
    class Fake {
      start() {
        S.started.push(this.lang); S.cur = this;
        const n = S.next; S.next = null;
        setTimeout(() => {
          if (!n) { this.onend && this.onend(); return; }
          if (n.error) { this.onerror && this.onerror({ error: n.error }); this.onend && this.onend(); return; }
          const mk = (alts, isFinal) => { const r = alts.map((t) => ({ transcript: t, confidence: 0.8 })); r.isFinal = isFinal; return r; };
          this.onresult && this.onresult({ results: [mk([n.alts[0].slice(0, 3)], false)] });   // interim
          setTimeout(() => { this.onresult && this.onresult({ results: [mk(n.alts, true)] }); this.onend && this.onend(); }, 30);
        }, 30);
      }
      abort() { S.aborted = (S.aborted || 0) + 1; }
      stop() {}
    }
    window.webkitSpeechRecognition = Fake;
  }, [words, sr, quiz]);
  await p.goto(BASE + '/#tekrar', { waitUntil: 'networkidle' });
  await p.click('#startBtn');
  return p;
};

// 1) card mode: a mic in every answer row, speaking fills the field, lenient check accepts it
let p = await page();
await p.waitForSelector('#writeBox input');
const front = await p.textContent('.rcard .big');
const w = words.find((x) => x.term === front);
const rows = await p.$$eval('#writeBox input', (xs) => xs.map((x) => x.dataset.l));
assert.equal(await p.locator('#writeBox .mic').count(), rows.length, 'one mic per answer field');
await p.screenshot({ path: 'test/out/speak-1.png' });
// EN: the recognizer's best guess is wrong, a later alternative is right -> counts
await p.evaluate((alt) => { window.__sr.next = { alts: ['Sir Rennie.', alt + '.'] }; }, w.en);
await p.click('#writeBox .mic[data-lang="en"]');
await p.waitForFunction(() => window.__sr.started.length === 1);
assert.equal(await p.evaluate(() => window.__sr.started[0]), 'en-US', 'listens in English');
await p.waitForFunction(() => !document.querySelector('.mic.on'));
assert.equal(await p.inputValue('#writeBox input[data-l="en"]'), 'Sir Rennie', 'field filled, end punctuation dropped');
// TR: heard with capital letter and full stop, no special characters needed
await p.evaluate((t) => { window.__sr.next = { alts: [t[0].toUpperCase() + t.slice(1) + '.'] }; }, w.tr);
await p.click('#writeBox .mic[data-lang="tr"]');
await p.waitForFunction(() => window.__sr.started.length === 2 && !document.querySelector('.mic.on'));
assert.equal(await p.evaluate(() => window.__sr.started[1]), 'tr-TR');
await p.click('#writeBox button[type=submit]');
await p.waitForSelector('.answer');
assert.equal(await p.locator('.arow.no').count(), 0, 'spoken answers accepted');
assert.equal(await p.locator('.arow.ok').count(), rows.length);
assert.ok((await p.textContent('.arow.ok')).includes(w.en), 'shows the alternative that matched');
await p.screenshot({ path: 'test/out/speak-2.png' });
// 2) next card: nothing heard keeps the field as it was; mic blocked -> mics hidden, typing still works
await p.click('#okBtn');
await p.waitForSelector('#writeBox input');
await p.fill('#writeBox input[data-l="en"]', 'abc');
await p.click('#writeBox .mic[data-lang="en"]');
await p.waitForFunction(() => window.__sr.started.length === 3 && !document.querySelector('.mic.on'));
assert.equal(await p.inputValue('#writeBox input[data-l="en"]'), 'abc', 'silence leaves the field alone');
await p.evaluate(() => { window.__sr.next = { error: 'not-allowed' }; });
await p.click('#writeBox .mic[data-lang="tr"]');
await p.waitForFunction(() => [...document.querySelectorAll('.mic')].every((m) => m.hidden));
assert.match(await p.textContent('#toast'), /blocked/i, 'says the mic is blocked');
await p.fill('#writeBox input[data-l="en"]', 'nope');
await p.click('#writeBox button[type=submit]');
await p.waitForSelector('.answer');
assert.ok(await p.locator('.arow.no').count() >= 1, 'wrong typed answer still marked wrong');
await p.click('#missBtn');
await p.context().close();

// 3) "type the word" quiz has a mic too
p = await page({ quiz: 'type' });
await p.waitForSelector('#typeIn');
assert.equal(await p.locator('.typebox .mic').count(), 1);
const front3 = await p.textContent('.rcard .big');
const w3 = words.find((x) => x.term === front3 || x.en === front3 || x.tr === front3 || x.de === front3);
const ansLang = await p.getAttribute('.typebox .mic', 'data-lang');
await p.evaluate((t) => { window.__sr.next = { alts: ['xyz', t] }; }, ansLang === w3.lang ? w3.term : w3[ansLang]);
await p.click('.typebox .mic');
await p.waitForFunction(() => window.__sr.started.length === 1 && !document.querySelector('.mic.on'));
await p.click('#checkBtn');
await p.waitForSelector('.answer');
assert.ok((await p.getAttribute('.rcard .notice', 'class')).includes('good'), 'spoken alternative accepted in type mode');
await p.context().close();

// 4) no speech recognition (e.g. iOS home-screen app without it): no mic, layout unchanged
p = await page({ sr: false });
await p.waitForSelector('#writeBox input');
assert.equal(await p.locator('.mic').count(), 0, 'no mic without recognition');
const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); assert.equal(overflow, 0);
await p.context().close();

await b.close();
if (errs.length) { console.log(errs); process.exit(1); }
console.log('speak-review OK');
