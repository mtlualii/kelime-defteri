// Tiny stand-in for api.anthropic.com used by the local end-to-end test.
// Answers /v1/messages with JSON shaped like the app's prompts expect.
import http from 'node:http';

const port = Number(process.argv[2] || 9797);
const seen = [];

function answerFor(prompt) {
  const out = answerFor0(prompt);
  // fill any extra target languages the prompt asks for ("Target languages: en, es, tr")
  const m = prompt.match(/Target languages: ([a-z, ]+)/);
  const langs = m ? m[1].split(/,\s*/).filter(Boolean) : [];
  const fill = (o) => { if (!o || typeof o !== 'object' || !o.en) return o; langs.forEach((l) => { if (!o[l]) o[l] = l + ':' + o.en; if (o.example && typeof o.example === 'object' && !o.example[l]) o.example[l] = l + ': example.'; }); return o; };
  return Array.isArray(out) ? out.map(fill) : (/Reply with ONLY one JSON object \{/.test(prompt) ? out : fill(out));
}
function answerFor0(prompt) {
  if (/Words for word families \(JSON\): /.test(prompt)) {
    // word family: known roots get relatives (the word itself and a duplicate are dropped by the app), others none
    const fam = { entscheiden: [{ term: 'die Entscheidung', pos: 'noun', mean: 'decision' }, { term: 'entschieden', pos: 'adjective', mean: 'determined' }, { term: 'entscheiden', pos: 'verb', mean: 'decide' }, { term: 'Die Entscheidung', pos: 'noun', mean: 'dup' }],
      decide: [{ term: 'decision', pos: 'noun', mean: 'die Entscheidung' }, { term: 'decisive', pos: 'adjective', mean: 'entscheidend' }],
      // Ali's bad case: an idiom that contains the word, an inflected form and an unrelated word must be dropped
      'düşmek': [{ term: 'peşine düşmek', pos: 'other', mean: 'chase' }, { term: 'düşüş', pos: 'noun', mean: 'fall' }, { term: 'düşmekte', pos: 'verb', mean: 'falling' }, { term: 'düşürmek', pos: 'verb', mean: 'to drop' }, { term: 'yağmur', pos: 'noun', mean: 'rain' }],
      laufen: [{ term: 'der Läufer', pos: 'noun', mean: 'runner' }] };
    const arr = JSON.parse(prompt.match(/Words for word families \(JSON\): (\[.*\])/)[1]);
    return arr.map((w) => ({ id: w.id, family: fam[w.word] || [] }));
  }
  if (/Words the learner keeps forgetting \(JSON\): /.test(prompt)) {
    const arr = JSON.parse(prompt.match(/Words the learner keeps forgetting \(JSON\): (\[.*\])/)[1]);
    return arr.map((w) => ({ id: w.id, tip: 'Think of a ' + w.word + ' tip.' + (w.oldTip ? ' (new angle)' : ''), example: 'Fresh ' + w.word + ' sentence.' }));
  }
  if (/Saved words with a meaning hint \(JSON\): /.test(prompt)) {
    // old English hints come back in the word's own language
    // v38: a hint borrowed from the example ("move a little") on a one-meaning word goes away
    const own = { verlassen: 'weggehen von', 'yüz': 'insanın yüzü', leave: 'to go away from', slightly: null, 'zurücklassen': 'an einem Ort lassen' };
    const arr = JSON.parse(prompt.match(/Saved words with a meaning hint \(JSON\): (\[.*\])/)[1]);
    // v42: a narrow word (schlendern) gets a hint with its manner, and examples that show the nuance
    if (/never gives the plain general word alone/.test(prompt) && /shows exactly that nuance/.test(prompt)) {
      own.schlendern = 'gemächlich gehen (zum Vergnügen)';
      own.stroll = 'walk slowly, for pleasure';
    }
    if (/never to a near-synonym next to it/.test(prompt)) {
      own['düşünmek'] = 'bir konu üzerine kafa yormak';   // Ali: "zihinde tartmak" led him to berücksichtigen / consider
    }
    const nuanceEx = { schlendern: { de: 'Am Sonntag schlendern wir durch die Altstadt.', en: 'On Sunday we stroll through the old town.', tr: 'Pazar günü eski şehirde keyifle geziniyoruz.' } };
    return arr.map((w) => ({ id: w.id, sense: w.word in own ? own[w.word] : w.hint, newExample: nuanceEx[w.word] && /spät|late/.test(JSON.stringify(w.examples)) ? nuanceEx[w.word] : null }));
  }
  if (/its part of speech, and, only when/.test(prompt)) {
    const arr = JSON.parse(prompt.match(/Saved words \(JSON\): (\[.*\])/)[1]);
    return arr.map((w) => /leave|verlassen/i.test(w.word) ? { id: w.id, pos: 'verb', sense: 'to go away from' } : { id: w.id, pos: 'noun', sense: null, newExample: /table/.test(w.word) ? { de: 'Der Tisch ist neu.', en: 'The table is new.', tr: 'Masa yeni.' } : null });
  }
  if (/Saved words \(JSON\): /.test(prompt)) {
    const arr = JSON.parse(prompt.match(/Saved words \(JSON\): (\[.*\])/)[1]);
    return arr.map((w) => Object.assign({ id: w.id, example: Object.fromEntries(w.need.map((l) => [l, l + ' sentence.'])) }, Object.fromEntries(w.need.map((l) => [l, l + ':' + (w.meaning || w.word)]))));
  }
  if (/Collocate cards \(JSON\): /.test(prompt)) {
    // v40 one-time check: bulunmak only means "make" inside "itirafta bulunmak"; stark keeps its meaning alone
    const arr = JSON.parse(prompt.match(/Collocate cards \(JSON\): (\[.*\])/)[1]);
    return arr.map((w) => w.word === 'bulunmak' ? { id: w.id, alone: false, phrase: { de: 'ein Geständnis ablegen', en: 'make a confession', tr: 'itirafta bulunmak' } } : { id: w.id, alone: true, phrase: null });
  }
  if (/strongest collocate/.test(prompt) && /known this word for a while: itiraf /.test(prompt)) {
    // Ali's case: the collocate only has this meaning inside the phrase, so the card is the whole phrase
    return { lang: 'tr', langName: 'Turkish', source: '', de: 'ablegen', en: 'make', tr: 'bulunmak', plural: null, pos: 'verb', sense: 'bir eylemi gerçekleştirmek', note: null, why: 'itirafta bulunmak', alone: false, phrase: { de: 'ein Geständnis ablegen', en: 'make a confession', tr: 'itirafta bulunmak' }, example: { de: 'Er hat ein Geständnis abgelegt.', en: 'He made a confession.', tr: 'Polise itirafta bulundu.' } };
  }
  if (/strongest collocate/.test(prompt) && /known this word for a while: die Wahl /.test(prompt)) {
    // pair test: the first answer leaves "Wahl" out of the German sentence, the retry puts it in
    const again = /Your last answer missed the learner's word/.test(prompt);
    return { lang: 'de', langName: 'German', source: '', de: 'treffen', en: 'to make (a choice)', tr: '(seçim) yapmak', plural: null, pos: 'verb', note: null, why: 'eine Wahl treffen', example: { de: again ? 'Du musst heute eine Wahl treffen.' : 'Du musst heute etwas treffen.', en: 'You have to make a choice today.', tr: 'Bugün bir seçim yapmalısın.' } };
  }
  if (/strongest collocate/.test(prompt)) {
    return { lang: 'de', langName: 'German', source: '', de: 'treffen', en: 'to make (a decision)', tr: '(karar) vermek', plural: null, pos: 'verb', note: null, why: 'eine Entscheidung treffen', example: { de: 'Wir müssen heute eine Entscheidung treffen.', en: 'We have to make a decision today.', tr: 'Bugün bir karar vermeliyiz.' } };
  }
  if (/Pick ONE new word/.test(prompt)) {
    return { lang: 'en', langName: 'İngilizce', source: '', en: 'castigate', de: 'tadeln', tr: 'şiddetle kınamak', plural: null, pos: 'verb', note: 'Resmî bir kelime.', why: 'ta\'n ve itab gibi kınama anlatıyor', example: { en: 'He was castigated for his remarks.', de: 'Er wurde für seine Worte getadelt.', tr: 'Sözleri yüzünden şiddetle kınandı.' } };
  }
  if (/typed its meaning from memory/.test(prompt)) {
    // answer check: anything containing "yanlis" is wrong, the rest is accepted as a synonym
    const out = {};
    for (const m of prompt.matchAll(/\n- (\w+) \([A-Za-z]+\): "([^"]*)"/g)) out[m[1]] = { ok: !/yanlis/.test(m[2]), note: /yanlis/.test(m[2]) ? 'başka bir anlam' : '' };
    return out;
  }
  if (/JSON array/i.test(prompt) || /"input"/.test(prompt) && /array/i.test(prompt)) {
    // bulk: echo each listed term as an English word
    const ja = prompt.match(/Input words or phrases \(JSON array\): (\[.*\])/);
    const m = prompt.match(/\n- (.+)/g) || [];
    const terms = ja ? JSON.parse(ja[1]) : m.map((s) => s.replace(/^\n- /, '').trim());
    return terms.map((t) => ({ input: t, lang: 'en', langName: 'İngilizce', source: '', en: t, de: 'der Test', tr: 'deneme', plural: '', pos: 'noun', note: '', example: { en: `${t} example.`, de: 'Beispiel.', tr: 'Örnek.' } }));
  }
  if (/example sentence/i.test(prompt) && !/"lang"/.test(prompt)) {
    return { en: 'A fresh example.', de: 'Ein frisches Beispiel.', tr: 'Taze bir örnek.' };
  }
  if (/kaldıraç/.test(prompt)) {
    // first answer puts the German word into the English field; the re-ask (it names the clash) gets it right
    const fixed = /gave the same word "(der )?Hebel" for German \(de\) and English \(en\)/.test(prompt);
    return { lang: 'tr', langName: 'Turkish', source: '', en: fixed ? 'lever' : 'Hebel', de: 'der Hebel', tr: 'kaldıraç', plural: 'die Hebel', pos: 'noun', note: '', example: { de: 'Er zog am Hebel.', en: fixed ? 'He pulled the lever.' : 'Er zog am Hebel.', tr: 'Kaldıracı çekti.' }, alternatives: [] };
  }
  if (/Hotel/.test(prompt) && /Input word/.test(prompt)) {
    return { lang: 'de', langName: 'German', source: '', en: 'hotel', de: 'das Hotel', tr: 'otel', plural: 'die Hotels', pos: 'noun', note: '', example: { de: 'Das Hotel ist neu.', en: 'The hotel is new.', tr: 'Otel yeni.' }, alternatives: [] };
  }
  if (/Gelassenheit/.test(prompt)) {
    return { lang: 'de', langName: 'Almanca', source: '', en: 'serenity', de: 'die Gelassenheit', tr: 'sükûnet', plural: '', pos: 'noun', note: '', example: { en: 'She faced it with serenity.', de: 'Sie begegnete dem mit Gelassenheit.', tr: 'Onu sükûnetle karşıladı.' }, alternatives: [] };
  }
  if (/memer/i.test(prompt)) {
    return { lang: 'ar', langName: 'Arapça', source: 'ممرّ (memer)', en: 'passage, corridor', de: 'der Durchgang', tr: 'geçit, koridor', plural: '', pos: 'noun', note: 'Arapça.', example: { en: 'A long passage.', de: 'Ein langer Durchgang.', tr: 'Uzun bir geçit.' }, alternatives: [] };
  }
  return { lang: 'de', langName: 'Almanca', source: '', en: 'serenity', de: 'die Gelassenheit', tr: 'sükûnet', plural: '', pos: 'noun', note: '', example: { en: 'She faced it with serenity.', de: 'Sie begegnete dem mit Gelassenheit.', tr: 'Onu sükûnetle karşıladı.' }, alternatives: [] };
}

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.url === '/__seen') { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(seen)); return; }
    if (!/\/v1\/messages/.test(req.url || '')) { res.statusCode = 404; res.end('{}'); return; }
    const key = req.headers['x-api-key'] || String(req.headers.authorization || '').replace(/^Bearer /, '');
    if (key !== 'sk-ant-test') { console.log('bad key header:', JSON.stringify(req.headers)); res.statusCode = 401; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } })); return; }
    let j = {}; try { j = JSON.parse(body); } catch (e) { /* ignore */ }
    const prompt = (((j.messages || [])[0] || {}).content) || '';
    seen.push({ model: j.model, betas: req.headers['anthropic-beta'], fallbacks: j.fallbacks, effort: j.output_config && j.output_config.effort, len: String(prompt).length, colloc: /strongest collocate/.test(String(prompt)), family: /Words for word families/.test(String(prompt)) ? JSON.parse(String(prompt).match(/Words for word families \(JSON\): (\[.*\])/)[1]).map((w) => w.word + '>' + w.meaningLang) : undefined, senseOwn: /"sense"/.test(String(prompt)) ? /written in the word's OWN language/.test(String(prompt)) : undefined, pairRetry: /Your last answer missed the learner's word/.test(String(prompt)), input: (String(prompt).match(/Input word or phrase: "([^"]*)"/) || [])[1], sameRetry: /gave the same word/.test(String(prompt)), senseGeneral: /"sense"|meaning hint/.test(String(prompt)) ? /never borrows words or a situation from the example/.test(String(prompt)) : undefined, senseNuance: /"sense"|meaning hint/.test(String(prompt)) ? /never gives the plain general word alone/.test(String(prompt)) && /shows exactly that nuance/.test(String(prompt)) && /never to a near-synonym next to it/.test(String(prompt)) : undefined });
    // a prompt with MOCK_API_ERROR gets an API error (400: the SDK doesn't retry it), MOCK_NOT_JSON an unreadable answer
    if (/MOCK_API_ERROR/.test(String(prompt))) { res.statusCode = 400; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'mock error' } })); return; }
    const text = /MOCK_NOT_JSON/.test(String(prompt)) ? 'Sorry, no JSON here.' : '```json\n' + JSON.stringify(answerFor(String(prompt))) + '\n```';   // fences on purpose: parser must cope
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 'msg_mock', type: 'message', role: 'assistant', model: j.model, stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text }], usage: { input_tokens: 100, output_tokens: 50 } }));
  });
}).listen(port, '127.0.0.1', () => console.log('mock anthropic on', port));
