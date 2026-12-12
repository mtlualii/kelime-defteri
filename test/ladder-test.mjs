// Fixed review ladder (Ali, v29): 1, 3, 7, 15, 30, 60, 120, 365 days. Replaces the FSRS gaps of v26-v28.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const ladderLine = html.match(/const LADDER = \[[^\]]*\];/)[0];
const block = html.slice(html.indexOf('// ---- LADDER start'), html.indexOf('// ---- LADDER end'));
assert.ok(block.length > 100, 'ladder block found');
const nextGap = new Function(ladderLine + '\n' + block + '\nreturn nextGap;')();
const STEPS = [1, 3, 7, 15, 30, 60, 120, 365];

// a new word known every time walks the ladder, then stays at 365
let w = {}, gaps = [];
for (let i = 0; i < 10; i++) { const g = nextGap(w); gaps.push(g); w = { reps: i + 1, interval: g, lastReview: '2026-12-12', lastResult: 'ok' }; }
console.log('gaps when always known:', gaps.join(', '));
assert.deepEqual(gaps, [...STEPS, 365, 365]);
assert.ok(gaps.includes(15), 'passes the 15-day step (collocate needs interval >= 14)');

// a miss (interval 0, already reviewed) comes back tomorrow; the next "Knew it" is 3 days, then 7, 15 ...
// however many misses and however far the word had got before
for (const lapses of [1, 5]) {
  let m = { reps: 0, interval: 0, lapses, lastReview: '2026-12-11', lastResult: 'miss' }, g = [];
  for (let i = 0; i < 4; i++) { const x = nextGap(m); g.push(x); m = { reps: i + 1, lapses, interval: x, lastReview: '2026-12-12', lastResult: 'ok' }; }
  assert.deepEqual(g, [3, 7, 15, 30], 'after ' + lapses + ' misses');
}
// words left between steps by FSRS (v26-v28) move to the next step above their gap
assert.equal(nextGap({ reps: 2, interval: 11 }), 15);
assert.equal(nextGap({ reps: 3, interval: 35 }), 60);
assert.equal(nextGap({ reps: 4, interval: 101 }), 120);
assert.equal(nextGap({ reps: 5, interval: 269 }), 365);
assert.equal(nextGap({ reps: 2, interval: 14 }), 15, 'old 14-day ladder step');
console.log('ladder OK');
