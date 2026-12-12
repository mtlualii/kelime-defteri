// "Word of the day": when the owner added no word yesterday, the morning run adds one new word
// close to one saved word picked at random. Pure helpers, unit tested in Node.
import { todayIn } from './remind.js';

export const ALL_LANGS = ['de', 'en', 'zh', 'hi', 'es', 'ar', 'fr', 'bn', 'pt', 'ru', 'id', 'tr'];
const LANG_EN = { en: 'English', zh: 'Mandarin Chinese (simplified characters, then pinyin in parentheses)', hi: 'Hindi (Devanagari, then Latin transliteration in parentheses)', es: 'Spanish', ar: 'Arabic (Arabic script, then Latin transliteration in parentheses)', fr: 'French', bn: 'Bengali (Bengali script, then Latin transliteration in parentheses)', pt: 'Portuguese', ru: 'Russian (Cyrillic, then Latin transliteration in parentheses)', id: 'Indonesian', de: 'German', tr: 'Turkish' };
export const DEFAULT_LANGS = ['de', 'en', 'tr'];
const pickLangs = (langs) => { const v = ALL_LANGS.filter((l) => (langs || []).includes(l)); return v.length ? v : DEFAULT_LANGS; };
const str = (v) => (v === null || v === undefined || v === 'null') ? '' : String(v).trim();

// Ali's rule: words the app adds by itself are never Arabic. Arabic words only come from him, by hand.
const NO_AUTO = new Set(['ar']);
export const isArabic = (w) => !!w && (str(w.lang).toLowerCase() === 'ar' || /^arabic$/i.test(str(w.langName)));
/** Language an auto word should be in, starting from `lang`: the same one, unless it is Arabic; then his first non-Arabic language. */
export function autoLang(lang, langs) {
  lang = str(lang).toLowerCase();
  if (lang && !NO_AUTO.has(lang)) return lang;
  return pickLangs(langs).find((l) => !NO_AUTO.has(l)) || 'de';
}
// Ali, 2026-12-07: no very easy words, even frequent ones. Shared by both prompts.
const LEVEL_RULE = 'Level: B1 or higher. NEVER give a very easy A1/A2 noun, adjective or adverb, however common it is (e.g. the noun die Adresse, rechts/links/right/left, gut, groß); if the obvious choice is that easy, pick the next one that is at least B1. Verbs are the exception: a verb is always fine, even an easy one (e.g. treffen, machen), though prefer a less basic verb when one fits as well.';
const langNameOf = (l) => (LANG_EN[l] || l).split(' (')[0];
/** Words the app added by itself (word of the day or collocate) that are Arabic: removed once, on Ali's request. */
export function arabicAutoWords(words) {
  return (words || []).filter((w) => w && w.id && isArabic(w) && (w.auto || w.from || w.link));
}

/** Local calendar day before `today` (YYYY-MM-DD). */
export function dayBefore(today) {
  const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** True when the owner added nothing on `day` (auto words don't count). */
export function addedNothingOn(data, day, tz) {
  if ((((data.days || {})[day]) || {}).added > 0) return false;
  return !(data.words || []).some((w) => w && !w.auto && w.createdAt && todayIn(tz, new Date(w.createdAt)) === day);
}

/** Decide whether this morning's run should add a word. Returns { add, today, reason }. */
export function shouldAutoAdd({ data, settings, lastAuto, tz, now = Date.now() }) {
  const today = todayIn(tz, new Date(now));
  if (settings && settings.autoWord === false) return { add: false, today, reason: 'off' };
  if (!data || !(data.words || []).length) return { add: false, today, reason: 'no_words' };
  if (lastAuto === today) return { add: false, today, reason: 'already_today' };
  if (!addedNothingOn(data, dayBefore(today), tz)) return { add: false, today, reason: 'owner_added' };
  return { add: true, today, reason: 'ok' };
}

// Same rule as the app (public/index.html): the hint is in the word's own language so it does not give the answer away.
export const SENSE_RULE = 'written in the word\'s OWN language (the language of "lang", never English or another target language unless the word itself is in it), 2 to 6 words, like a short gloss in a monolingual dictionary that tells the meanings apart. It must not contain the word itself or any of its translations, so it does not give the answer away. E.g. English leave: to go away from; German verlassen: weggehen von; Turkish yüz: insanın yüzü';

const fieldsFor = (langs) => [
  '"lang": "two-letter ISO 639-1 code of the word\'s language, e.g. en, de, ar",',
  ' "langName": "English name of that language, e.g. Arabic",',
  ' "source": "only when lang is not one of ' + langs.join(', ') + ': the word in its own script followed by the Latin spelling in parentheses, e.g. ممرّ (memer); otherwise empty",',
  ...langs.map((l) => ' "' + l + '": "' + LANG_EN[l] + ' equivalent in dictionary form' + (l === 'de' ? '; for a noun include its article, e.g. der Tisch' : '') + '",'),
  langs.includes('de') ? ' "plural": "for a German noun its plural with article; otherwise null",' : ' "plural": null,',
  ' "pos": "noun" | "verb" | "adjective" | "adverb" | "preposition" | "conjunction" | "pronoun" | "interjection" | "phrase" | "other": the part of speech; every translation must be that same part of speech",',
  ' "sense": "only when the word has more than one common meaning (e.g. leave = to go away / to let something stay behind): which one you mean, ' + SENSE_RULE + '; otherwise null",',
  ' "note": "one short note in English (at most 12 words) about usage or register; or null",',
  ' "why": "in English, at most 12 words: how this word relates to the learner\'s words",',
  ' "example": {' + langs.map((l, i) => '"' + l + '": "' + (i ? 'the same sentence in ' + LANG_EN[l].split(' (')[0] + ', using the ' + LANG_EN[l].split(' (')[0] + ' word' : 'one natural ' + LANG_EN[l].split(' (')[0] + ' sentence using the word') + '"').join(', ') + '}',
].join('\n');


const seedKey = (w) => str(w.term || w.typed).toLocaleLowerCase('tr-TR');

/**
 * Picks one of the owner's own saved words at random as today's starting point, so the word of the
 * day wanders across the notebook instead of drifting to its overall (often abstract) theme.
 * Auto-added words are never seeds; seeds used recently are skipped while others remain.
 */
export function pickSeed(words, recent = [], rand = Math.random) {
  const own = (words || []).filter((w) => w && !w.auto && seedKey(w));
  const pool = own.length ? own : (words || []).filter((w) => w && seedKey(w));
  if (!pool.length) return null;
  const skip = new Set((recent || []).map((t) => String(t).toLocaleLowerCase('tr-TR')));
  const fresh = pool.filter((w) => !skip.has(seedKey(w)));
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(rand() * from.length) % from.length];
}

/** Prompt asking for one new word close to `seed` (one saved word), not to the notebook as a whole. */
export function autoWordPrompt(words, langs, seed) {
  langs = pickLangs(langs);
  const line = (w) => str(w.term || w.typed) + ' [' + str(w.lang) + '] = ' + str(w.en || w.tr || w[langs.find((l) => w[l])]);
  const list = words.slice(0, 300).map((w) => '- ' + line(w));
  seed = seed || pickSeed(words);
  return [
    'You are a precise multilingual dictionary for a language learner. Write notes and explanations in English.',
    'Today\'s starting word, picked at random from the learner\'s notebook: ' + (seed ? line(seed) : '(none)'),
    '',
    'Pick ONE new word for them to learn today that is close to that starting word: the same topic or everyday situation, a word that often appears next to it, or a near neighbour in meaning. Stay with the starting word\'s own subject; do not drift to abstract or philosophical concepts unless the starting word itself is one.',
    ...(seed && isArabic(seed)
      ? ['The starting word is Arabic, but NEVER give an Arabic word: give a ' + langNameOf(autoLang('ar', langs)) + ' word (lang ' + autoLang('ar', langs) + ') close to its meaning' + (seed[autoLang('ar', langs)] ? ' (' + str(seed[autoLang('ar', langs)]) + ')' : '') + '.']
      : ['Use the same language as the starting word (' + str(seed && seed.lang) + '). Never give an Arabic word.']),
    LEVEL_RULE,
    '',
    'For reference only, so you do not repeat them, these are all the words they have saved (word [language] = meaning):',
    list.join('\n'),
    'The new word must NOT be any saved word, a form of one, or a translation of one. Prefer a genuinely useful word.',
    '',
    'Reply with ONLY one JSON object and no other text, with exactly these keys:',
    '{' + fieldsFor(langs).replace('how this word relates to the learner\'s words', 'how this word relates to the starting word') + '}',
    '',
    'Target languages: ' + langs.join(', ') + '. Rules: every target language field must be filled. Every example sentence must contain the word itself in that language (its translation there, an inflected form is fine). Use natural, modern wording.',
  ].join('\n');
}

const norm = (s) => str(s).toLocaleLowerCase('tr-TR').replace(/^(der|die|das|to|the|a|an)\s+/, '').replace(/\s*\(.*\)\s*$/, '');

/** Turns the model's JSON into a word document like the app saves. Returns null when unusable or a duplicate. */
export function autoDoc(r, words, today, nowISO, langs, seed) {
  langs = pickLangs(langs);
  if (!r || typeof r !== 'object') return null;
  const lang = str(r.lang).toLowerCase().slice(0, 3) || 'en';
  if (NO_AUTO.has(lang) || isArabic(r)) return null;   // never add an Arabic word by itself
  const vals = Object.fromEntries(langs.map((l) => [l, str(r[l])]));
  if (langs.some((l) => !vals[l])) return null;
  const en = vals.en || vals[langs[0]];
  const target = langs.includes(lang);
  const source = target ? '' : str(r.source);
  const term = target ? vals[lang] : source;
  if (!term) return null;
  const seen = new Set();
  words.forEach((w) => [w.term, w.typed, w.source, ...ALL_LANGS.map((l) => w[l])].forEach((t) => { const n = norm(t); if (n) seen.add(n); }));
  if (seen.has(norm(term)) || (!target && seen.has(norm(en)))) return null;
  const ex = r.example && typeof r.example === 'object' ? r.example : {};
  const why = str(r.why);
  return {
    id: 'auto-' + today + '-' + Math.random().toString(36).slice(2, 8),
    term, lang, langName: str(r.langName), typed: term, source,
    ...vals, plural: str(r.plural), pos: str(r.pos) || 'other', sense: str(r.sense), senseNative: true, posChecked: true,
    note: [why && ('Word of the day' + (seed ? ' (from \u201c' + str(seed.term || seed.typed) + '\u201d)' : '') + ': ' + why), str(r.note)].filter(Boolean).join(' · '),
    example: Object.fromEntries(langs.map((l) => [l, str(ex[l])])),
    createdAt: nowISO, updatedAt: nowISO,
    due: today, interval: 0, reps: 0, lapses: 0, ease: 2.5, status: 'new', auto: true,
    ...(seed && seed.id ? { from: seed.id, link: 'related' } : {}),
  };
}

// ---------- collocations: a word that reaches the two-week step brings its strongest partner word ----------

/** Review interval (days) at which a word earns its collocate: reached when it moves up to the 15-day ladder step (v29). */
export const COLLOC_AT = 14;

/**
 * Words that have reached COLLOC_AT and have not had their collocate yet. `done` maps word id → record
 * kept on the server; a word that already has a collocate child counts as done too.
 */
export function collocCandidates(words, done = {}) {
  const parents = new Set((words || []).filter((w) => w && w.link === 'colloc' && w.from).map((w) => w.from));
  return (words || []).filter((w) => w && w.id && seedKey(w) && (Number(w.interval) || 0) >= COLLOC_AT && !(done && done[w.id] && !done[w.id].retry) && !parents.has(w.id));
}

/** Prompt asking for the verb, adjective or adverb most often used together with `source`. */
export function collocPrompt(words, langs, source, retry) {
  langs = pickLangs(langs);
  const line = (w) => str(w.term || w.typed) + ' [' + str(w.lang) + '] = ' + str(w.en || w.tr || w[langs.find((l) => w[l])]);
  const out = autoLang(source.lang, langs);
  const ar = isArabic(source);
  return [
    'You are a precise multilingual dictionary for a language learner. Write notes and explanations in English.',
    'The learner has now known this word for a while: ' + line(source) + (source.pos ? ' (' + str(source.pos) + ')' : ''),
    ...(ar ? ['It is an Arabic word. NEVER give an Arabic word: work with its ' + langNameOf(out) + ' equivalent' + (source[out] ? ' "' + str(source[out]) + '"' : '') + ' instead.'] : []),
    '',
    'Give its strongest collocate: the ONE verb, adjective or adverb that is most commonly and most naturally used together with it in everyday ' + (LANG_EN[out] ? langNameOf(out) : 'use') + '.',
    'Pick whichever of the three is the most frequent and most sensible partner for this particular word (e.g. Entscheidung → treffen, decision → make, Regen → stark, sprechen → fließend).',
    'Use ' + (ar ? langNameOf(out) + ' (' + out + ')' : 'the same language as that word (' + str(source.lang) + ')') + '. Give the collocate on its own in dictionary form, not the whole phrase.',
    LEVEL_RULE,
    '',
    'These words are already saved, so do not pick any of them, a form of one, or a translation of one; if the strongest collocate is already saved, give the next strongest:',
    words.slice(0, 300).map((w) => '- ' + line(w)).join('\n'),
    '',
    'Reply with ONLY one JSON object and no other text, with exactly these keys:',
    '{' + fieldsFor(langs)
      .replace('how this word relates to the learner\'s words', 'the typical phrase with both words, in the word\'s language, e.g. eine Entscheidung treffen')
      .replace(/"example": \{.*\}$/m, () => '"example": {' + langs.map((l, i) => '"' + l + '": "' + (i ? 'the same sentence in ' + langNameOf(l) + ', with both the ' + langNameOf(l) + ' collocate and ' + partnerIn(source, l) : 'one natural ' + langNameOf(l) + ' sentence that uses BOTH the collocate and ' + partnerIn(source, l) + ' together, as they are typically combined') + '"').join(', ') + '}') + '}',
    '',
    'Target languages: ' + langs.join(', ') + '. Rules: every target language field must be filled. Every example sentence must contain the collocate itself in that language (its translation there, an inflected form is fine) AND the learner\'s word in that language (' + langs.map((l) => l + ': ' + (str(source[l]) || str(source.term || source.typed))).join('; ') + '), in the same sentence, so the two words are learned together. Use natural, modern wording.',
    ...(retry && retry.length ? ['Your last answer missed the learner\'s word in the ' + retry.map(langNameOf).join(', ') + ' sentence. Put both words in every sentence this time.'] : []),
  ].join('\n');
}

const partnerIn = (w, l) => (str(w[l]) ? '\u201c' + str(w[l]) + '\u201d' : 'the ' + langNameOf(l) + ' word for \u201c' + str(w.term || w.typed) + '\u201d');
const LATIN = new Set(['de', 'en', 'es', 'fr', 'pt', 'id', 'tr']);
const low = (s, l) => (l === 'tr' ? s.toLocaleLowerCase('tr-TR') : s.toLowerCase());
const STOP = /^(der|die|das|den|dem|ein|eine|to|the|a|an|el|la|los|las|le|les|un|une|o|os|as|sich|se|s')$/i;
/**
 * Languages whose example sentence seems to lack `partner` (the learner's own word). A loose stem match on
 * Latin-script languages only, so an inflected form still counts; other scripts are not checked.
 */
export function pairMissing(example, langs, partner) {
  if (!partner) return [];
  example = example && typeof example === 'object' ? example : {};
  return pickLangs(langs).filter((l) => {
    if (!LATIN.has(l)) return false;
    const core = str(partner[l]).replace(/\(.*?\)/g, ' ').split(/[,;/]/)[0];
    const parts = core.split(/\s+/).filter((x) => x && !STOP.test(x));
    const head = parts.sort((a, b) => b.length - a.length)[0];
    if (!head) return false;
    const stem = low(head, l).slice(0, Math.min(4, head.length));
    return !low(str(example[l]), l).includes(stem);
  });
}

/** Turns the model's collocate JSON into a word doc linked to `source`. Null when unusable or a duplicate. */
export function collocDoc(r, words, today, nowISO, langs, source) {
  const d = autoDoc(r, words, today, nowISO, langs, null);
  if (!d) return null;
  const phrase = str(r.why);
  return Object.assign(d, {
    id: 'col-' + today + '-' + Math.random().toString(36).slice(2, 8),
    from: source.id, link: 'colloc',
    note: ['Goes with \u201c' + str(source.term || source.typed) + '\u201d' + (phrase ? ': ' + phrase : ''), str(r.note)].filter(Boolean).join(' · '),
  });
}

const stamp = (w) => String(w.updatedAt || w.createdAt || '');

/**
 * Server-side merge for POST /api/sync, the same rules as the phone's merge: union by id, the newer
 * copy wins, tombstones beat older copies, day counters take the max. Keeps words the server added
 * (the word of the day) that the phone has not pulled yet.
 */
export function mergeData(server, incoming) {
  const deleted = Object.assign({}, (server && server.deleted) || {});
  Object.entries(incoming.deleted || {}).forEach(([id, t]) => { if (!deleted[id] || t > deleted[id]) deleted[id] = t; });
  const byId = new Map();
  [...((server && server.words) || []), ...(incoming.words || [])].forEach((w) => {
    if (!w || !w.id) return;
    const cur = byId.get(w.id);
    if (!cur || stamp(w) >= stamp(cur)) byId.set(w.id, w);
  });
  // keep the phone's order, then anything only the server had
  const order = [...(incoming.words || []).map((w) => w && w.id), ...((server && server.words) || []).map((w) => w && w.id)];
  const words = [];
  const used = new Set();
  order.forEach((id) => {
    if (!id || used.has(id)) return; used.add(id);
    const w = byId.get(id);
    if (w && !(deleted[id] && deleted[id] >= stamp(w))) words.push(w);
  });
  const days = Object.assign({}, (server && server.days) || {});
  Object.entries(incoming.days || {}).forEach(([k, d]) => {
    const cur = days[k] || { date: k };
    const out = Object.assign({}, cur, d);
    ['reviewed', 'ok', 'hard', 'miss', 'added'].forEach((f) => { out[f] = Math.max(cur[f] || 0, (d && d[f]) || 0); });
    days[k] = out;
  });
  return { words, days, deleted };
}
