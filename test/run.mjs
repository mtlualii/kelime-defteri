// Regression suite: `npm test` (all) or `npm test -- tts e2e` (only files whose name contains a word).
// Unit tests run directly; app tests each get a fresh `wrangler dev` (empty storage) on 8787 plus the
// mock Anthropic server on 9797, so no test depends on what an earlier one left behind.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Every feature that was ever added has a test here. A new feature adds its test to one of these lists.
const UNIT = [
  'remind-test',      // daily reminder: local time zones, due words, push text
  'push-test',        // Web Push payload encryption + VAPID signature
  'autoword-test',    // auto word docs + merge rules; the word of the day stays removed
  'colloc-test',      // collocates at the 14-day step
  'arabic-test',      // auto-added words are never Arabic, level rules, cleanup
  'pair-test',        // collocate example sentences use both words together
  'phrase-test',      // collocate that only means this inside the phrase (itirafta bulunmak) = phrase card; old cards fixed once
  'ladder-test',      // fixed review ladder 1, 3, 7, 15, 30, 60, 120, 365; miss restarts (replaced fsrs-test, v30)
];
const APP = [
  'e2e',              // password, add word + translate, save, sync, review, delete, settings screen, 2nd device, push plumbing
  'langs-test',       // translation languages (12, default DE·EN·TR), fill missing, reset asks first, auto-detect only
  'write-review',     // typed-meaning review, Didn't know / Knew it only, typing only (no mic)
  'miss-reset-test',  // Didn't know starts the word over, back tomorrow
  'review-edit-e2e',  // Edit this word from the review card's answer side
  'leech-badge-e2e',  // tricky words (4 misses) get a memory tip; due count on the app icon
  'review-day-test',  // review card shows "Day N review" next to the word
  'ladder-e2e',       // ladder in the real review: button + saved gap, miss restarts, 5 misses then 3 days, old FSRS words (replaced fsrs-e2e, v30)
  'inbox-art-e2e',    // share sheet inbox (iOS Shortcut) + German article colors
  'evening-e2e',      // evening review push (own time, on/off, once a day) + #aksam practice round
  'autoword-e2e',     // morning run adds no word of the day; reminder time once a day
  'colloc-e2e',       // collocate added at the 14-day step, linked by `from`
  'pair-e2e',         // collocate examples use both words; one retry when one is missing
  'phrase-e2e',       // phrase-only collocates saved as the whole phrase; old cards rewritten once by the cron
  'ar-cleanup-e2e',   // one-time removal of auto-added Arabic words
  'pos-e2e',          // part of speech + sense notes, examples match the sense, backfill
  'family-e2e',       // word family (same-root words) on the review answer + list, backfill once, new + edited words
  'sense-e2e',        // meaning hint in the word's own language (no answer give-away), old hints rewritten once; narrow words (schlendern) get their manner + matching examples
  'tree-shot',        // "Connected words" tree in the list
  'note-shot',        // note field + one-line inputs
  'fold-test',        // collapsible "Recent" stays as left
  'update-test',      // app updates itself (service worker version)
  'tts-test',         // Read-aloud buttons everywhere + iOS speech quirks
  'same-word-e2e',    // two languages with the same word (kaldıraç → EN "Hebel"): asked once more
  'invite-e2e',       // invite codes: own notebook per guest, daily limit, revoke, Share in Settings; owner unchanged
  'review-fixes-e2e', // full review v43: ladder text, header fits, background sync keeps open cards + Edit form, hint brackets, hyphenation, bulk >20, guest refund (in invite-e2e)
];

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const only = process.argv.slice(2);
const pick = (xs) => (only.length ? xs.filter((x) => only.some((o) => x.includes(o))) : xs);
const env = { ...process.env };
for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy', 'ALL_PROXY', 'all_proxy']) delete env[k];   // local only
env.NO_PROXY = env.no_proxy = '127.0.0.1,localhost';

const run = (cmd, args, opts = {}) => new Promise((res) => {
  const c = spawn(cmd, args, { cwd: root, env, ...opts });
  let out = '';
  c.stdout && c.stdout.on('data', (d) => { out += d; }); c.stderr && c.stderr.on('data', (d) => { out += d; });
  const timer = opts.timeout ? setTimeout(() => { out += '\n[timed out after ' + opts.timeout / 1000 + 's]'; c.kill('SIGKILL'); }, opts.timeout) : null;
  c.on('close', (code) => { clearTimeout(timer); res({ code, out }); });
});
const up = async (url, ms = 60000) => { const end = Date.now() + ms; while (Date.now() < end) { try { const r = await fetch(url); if (r.status < 500) return true; } catch (e) {} await new Promise((r) => setTimeout(r, 300)); } return false; };
const down = async (url, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { await fetch(url); } catch (e) { return true; } await new Promise((r) => setTimeout(r, 200)); } return false; };
const kill = (c) => new Promise((res) => { if (!c || c.exitCode !== null) return res(); c.on('close', res); try { process.kill(-c.pid, 'SIGTERM'); } catch (e) { c.kill('SIGTERM'); } setTimeout(() => { try { process.kill(-c.pid, 'SIGKILL'); } catch (e) {} res(); }, 5000); });

const results = [];
const t0 = Date.now();
fs.mkdirSync(path.join(root, 'test/out'), { recursive: true });

for (const name of pick(UNIT)) {
  const r = await run(process.execPath, ['test/' + name + '.mjs'], { timeout: 60000 });
  results.push({ name, ok: r.code === 0, out: r.out }); console.log((r.code === 0 ? '✓ ' : '✗ ') + name);
}

const apps = pick(APP);
if (apps.length) {
  if (!(await down('http://127.0.0.1:8787/api/health', 3000))) { console.error('port 8787 is busy: stop your own `npm run dev` first'); process.exit(1); }
  const mock = spawn(process.execPath, ['test/mock-anthropic.mjs', '9797'], { cwd: root, env, detached: true, stdio: 'ignore' });
  if (!(await up('http://127.0.0.1:9797/__seen', 10000))) { console.error('mock Anthropic server did not start'); process.exit(1); }
  const wrangler = path.join(root, 'node_modules/.bin/wrangler');
  for (const name of apps) {
    const state = fs.mkdtempSync(path.join(os.tmpdir(), 'kd-state-'));
    let log = '';
    const w = spawn(wrangler, ['dev', '--port', '8787', '--ip', '127.0.0.1', '--test-scheduled', '--persist-to', state, '--show-interactive-dev-session=false',
      '--var', 'APP_TOKEN:test-sifre', '--var', 'ANTHROPIC_API_KEY:sk-ant-test', '--var', 'ANTHROPIC_BASE_URL:http://127.0.0.1:9797'],
    { cwd: root, env: { ...env, CI: '1', WRANGLER_SEND_METRICS: 'false' }, detached: true });
    w.stdout.on('data', (d) => { log += d; }); w.stderr.on('data', (d) => { log += d; });
    let r;
    if (!(await up('http://127.0.0.1:8787/api/health'))) r = { code: 1, out: 'wrangler dev did not start\n' + log };
    else r = await run(process.execPath, ['test/' + name + '.mjs'], { timeout: 180000 });
    await kill(w); await down('http://127.0.0.1:8787/api/health');
    fs.rmSync(state, { recursive: true, force: true });
    results.push({ name, ok: r.code === 0, out: r.out }); console.log((r.code === 0 ? '✓ ' : '✗ ') + name);
  }
  await kill(mock);
}

const bad = results.filter((r) => !r.ok);
for (const r of bad) console.log('\n──── ' + r.name + ' ────\n' + r.out.trim().split('\n').slice(-40).join('\n'));
console.log(`\n${results.length - bad.length}/${results.length} passed in ${Math.round((Date.now() - t0) / 1000)}s`);
process.exit(bad.length ? 1 : 0);
