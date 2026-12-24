// Small helpers shared by the Worker and its tests (no Workers-only imports here).

/** Pulls the first JSON value out of a model reply (tolerates code fences and stray prose). */
export function parseJSON(text) {
  const t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch (e) { /* fall through */ }
  const starts = [t.indexOf('{'), t.indexOf('[')].filter((i) => i >= 0);
  if (!starts.length) return undefined;
  const start = Math.min(...starts);
  const close = t[start] === '{' ? '}' : ']';
  const end = t.lastIndexOf(close);
  if (end <= start) return undefined;
  try { return JSON.parse(t.slice(start, end + 1)); } catch (e) { return undefined; }
}

/**
 * Words shared from another app (iOS Shortcut → POST /api/inbox). Takes the shared text, drops links,
 * splits on new lines / commas / semicolons and keeps up to 5 short pieces (a word or short phrase each).
 */
export function inboxTerms(text) {
  return String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .split(/[\n\r,;]+/)
    .map((t) => t.replace(/\s+/g, ' ').replace(/^[\s"'“”‘’„«»(\[]+|[\s"'“”‘’«».,:!?)\]]+$/g, '').trim())
    .filter((t) => t && t.length <= 60 && t.split(' ').length <= 5)
    .filter((t, i, a) => a.findIndex((x) => x.toLowerCase() === t.toLowerCase()) === i)
    .slice(0, 5);
}
