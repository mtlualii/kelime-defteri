// FSRS scheduling (the block between "FSRS start/end" in public/index.html): per-word difficulty-adapted gaps.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const block = html.slice(html.indexOf('// ---- FSRS start'), html.indexOf('// ---- FSRS end'));
assert.ok(block.length > 500, 'FSRS block found');
const FSRS = new Function(block + '\nreturn FSRS;')();
const today = '2026-12-09';
const ago = (n) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);

// a new word: "Knew it" → a few days, "Didn't know" → tomorrow and harder
const okNew = FSRS.schedule({}, 'ok', today), missNew = FSRS.schedule({}, 'miss', today);
assert.equal(okNew.interval, 3); assert.equal(missNew.interval, 1);
assert.ok(missNew.diff > okNew.diff, 'a miss makes the word harder');

// keep knowing it, on time: gaps grow every time and reach the 14-day collocate step
let w = {}, d = today, gaps = [];
for (let i = 0; i < 8; i++) {
  const f = FSRS.schedule(w, 'ok', d); gaps.push(f.interval);
  w = { reps: i + 1, interval: f.interval, stab: f.stab, diff: f.diff, lastReview: d };
  d = new Date(Date.parse(d) + f.interval * 864e5).toISOString().slice(0, 10);
}
console.log('gaps when always known:', gaps.join(', '));
for (let i = 1; i < gaps.length; i++) assert.ok(gaps[i] > gaps[i - 1] || gaps[i] === 365, 'gaps grow (until the 1-year cap)');
assert.ok(gaps.some((g) => g >= 14) && gaps[3] >= 14, 'reaches the 14-day step by the 4th review');
assert.ok(gaps[gaps.length - 1] <= 365, 'capped at a year');

// difficulty matters: same stability and gap, the easy word waits longer than the hard one
const easy = FSRS.schedule({ reps: 3, interval: 10, stab: 10, diff: 2, lastReview: ago(10) }, 'ok', today);
const hard = FSRS.schedule({ reps: 3, interval: 10, stab: 10, diff: 9, lastReview: ago(10) }, 'ok', today);
console.log('easy vs hard word after 10 days:', easy.interval, hard.interval);
assert.ok(easy.interval > hard.interval + 5);

// still known after a long overdue gap → it grows more than when reviewed on time
const late = FSRS.schedule({ reps: 3, interval: 10, stab: 10, diff: 5, lastReview: ago(30) }, 'ok', today);
const onTime = FSRS.schedule({ reps: 3, interval: 10, stab: 10, diff: 5, lastReview: ago(10) }, 'ok', today);
assert.ok(late.stab > onTime.stab);

// words from the old fixed ladder carry on from where they were
const legacy = FSRS.schedule({ reps: 3, interval: 7, lapses: 0, lastReview: ago(7) }, 'ok', today);
assert.ok(legacy.interval > 7, 'old 7-day word moves beyond 7 days: ' + legacy.interval);
// v28 (Ali): a miss must not carry any penalty forward, so old misses no longer count as difficulty
// (this used to assert legacyLapsed < legacy).
const legacyLapsed = FSRS.schedule({ reps: 3, interval: 7, lapses: 3, lastReview: ago(7) }, 'ok', today);
assert.deepEqual(legacyLapsed, legacy, 'old misses carry no extra difficulty');
assert.equal(FSRS.stateOf({ reps: 0, lapses: 0 }), null, 'never reviewed = new');

// a miss lowers the stability, never raises it, and is always tomorrow
const m = FSRS.schedule({ reps: 5, interval: 40, stab: 40, diff: 4, lastReview: ago(40) }, 'miss', today);
assert.equal(m.interval, 1); assert.ok(m.stab < 40 && m.diff > 4);
// v28 (Ali): after "Didn't know" the word is exactly like a new one. The app stores reps 0 and no stab/diff
// (this used to keep the higher diff and assert a harder word restarts with smaller gaps).
const newGaps = (start) => { let w = start, d = today, g = [];
  for (let i = 0; i < 6; i++) { const f = FSRS.schedule(w, 'ok', d); g.push(f.interval);
    w = { reps: i + 1, lapses: start.lapses || 0, interval: f.interval, stab: f.stab, diff: f.diff, lastReview: d };
    d = new Date(Date.parse(d) + f.interval * 864e5).toISOString().slice(0, 10); }
  return g; };
const fresh = newGaps({});
const afterMiss = newGaps({ reps: 0, interval: 0, lapses: 4, stab: null, diff: null, lastReview: ago(1) });
console.log('gaps new word:', fresh.join(', '), '| after a miss:', afterMiss.join(', '));
assert.deepEqual(afterMiss, fresh, 'missed word gets the same gaps as a new word');
// words missed before v28 still hold stab/diff with reps 0: they restart like new as well
const oldMissed = newGaps({ reps: 0, interval: 0, lapses: 2, stab: 0.4, diff: 9.5, lastReview: ago(1) });
assert.deepEqual(oldMissed, fresh, 'words missed under v26/v27 also restart like new');
assert.equal(FSRS.stateOf({ reps: 0, lapses: 3, stab: 5, diff: 8, lastReview: ago(1) }), null, 'missed = new');
console.log('fsrs OK');
