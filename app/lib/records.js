// Read-only access to the authoritative research collection (/research.json).
// The app keeps no second, hand-maintained collection: everything here derives
// from the records that scripts/publish.py writes.

export const RECORDS_URL = '/research.json';
const WORD = /^[a-z][a-z-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isText = (v) => typeof v === 'string' && v.trim().length > 0;

/** Check one record; returns a reason string for rejection, or null when usable. */
export function recordProblem(r) {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) return 'record must be an object';
  for (const k of ['id', 'title', 'subject', 'url']) if (!isText(r[k])) return `missing ${k}`;
  try { new URL(r.url); } catch { return 'url must be absolute'; }
  if (r.collection !== undefined && !['daily', 'beyond'].includes(r.collection)) return 'unknown collection';
  if (r.subjects !== undefined && !(Array.isArray(r.subjects) && r.subjects.length && r.subjects.every(isText))) return 'invalid subjects';
  if (r.subject === 'Language' || r.collection === 'beyond') {
    if (!(typeof r.word === 'string' && WORD.test(r.word))) return 'invalid word';
    if (!(typeof r.date === 'string' && DATE.test(r.date) && !Number.isNaN(Date.parse(r.date + 'T00:00:00Z')))) return 'invalid date';
    if (r.pairs !== undefined && !(Array.isArray(r.pairs) && r.pairs.every((p) => Array.isArray(p) && p.length === 2 && p.every(isText)))) return 'invalid pairs';
    if (r.math !== undefined && !(Array.isArray(r.math) && r.math.every((m) => m && isText(m.title) && isText(m.tex)))) return 'invalid math';
  }
  return null;
}

/** Accepts parsed JSON; throws when the collection itself is unusable. */
export function normalizeRecords(data) {
  if (!Array.isArray(data)) throw new TypeError('research collection must be a JSON array');
  const records = [];
  const rejected = [];
  const seen = new Set();
  data.forEach((r, index) => {
    const problem = recordProblem(r) ?? (seen.has(r.id) ? 'duplicate id' : null);
    if (problem) rejected.push({ index, id: r?.id ?? null, reason: problem });
    else { seen.add(r.id); records.push(r); }
  });
  if (!records.some(isDaily)) throw new TypeError('research collection holds no usable Language records');
  return { records, rejected };
}

// Collections (collections.json): daily = Daily #vss365 (default for Language words),
// beyond = Beyond #vss365 (independent research). Other records (Literacy, Verification) have no word.
export const origin = (r) => (r.collection === 'beyond' ? 'beyond' : r.subject === 'Language' && r.word ? 'daily' : 'other');
export const isDaily = (r) => origin(r) === 'daily';
export const isBeyond = (r) => origin(r) === 'beyond';
export const subjectsOf = (r) => (Array.isArray(r.subjects) && r.subjects.length ? r.subjects : [r.subject]);
export const ORIGIN_NAMES = Object.freeze({ daily: 'Daily #vss365', beyond: 'Beyond #vss365', other: 'Research' });
const byDate = (a, b) => b.date.localeCompare(a.date) || a.word.localeCompare(b.word);

/** All published words (daily and beyond), newest first. */
export const words = (records) => records.filter((r) => origin(r) !== 'other').sort(byDate);
export const dailyWords = (records) => records.filter(isDaily).sort(byDate);
export const beyondWords = (records) => records.filter(isBeyond).sort(byDate);
/** Today: the latest Daily #vss365 word; independent research never replaces it. */
export const latest = (records) => dailyWords(records)[0] ?? null;
export const findWord = (records, word) => records.find((r) => origin(r) !== 'other' && r.word === word) ?? null;
export const otherResearch = (records) => records.filter((r) => origin(r) === 'other');

/** Library filtering: collection (all|daily|beyond|other), subject, free-text query, order. */
export function filterLibrary(records, { collection = 'all', subject = '', query = '', order = 'chronological' } = {}) {
  let list = collection === 'daily' ? dailyWords(records) : collection === 'beyond' ? beyondWords(records)
    : collection === 'other' ? otherResearch(records) : [...words(records), ...otherResearch(records)];
  if (subject) list = list.filter((r) => subjectsOf(r).includes(subject));
  if (query.trim()) { const found = new Set(search(records, query)); list = list.filter((r) => found.has(r)); }
  const key = (r) => (r.word || r.title).toLowerCase();
  if (order === 'alphabetical') return [...list].sort((a, b) => key(a).localeCompare(key(b)));
  return [...list].sort((a, b) => (b.date || '').localeCompare(a.date || '') || key(a).localeCompare(key(b)));
}

export function sortWords(records, order) {
  return filterLibrary(records, { collection: 'daily', order });
}

/** Path on the current origin for a record's canonical URL (keeps local/VPS hosts working). */
export const pathOf = (r) => new URL(r.url).pathname;

function haystack(r) {
  const parts = [r.word, r.title, r.description, r.etymology, r.date, r.subject, ...subjectsOf(r), ORIGIN_NAMES[origin(r)], r.zodiac, r.status];
  for (const p of r.pairs || []) parts.push(...p);
  for (const u of r.usage || []) parts.push(u.label, u.text);
  for (const s of r.shortIdeas || []) parts.push(s);
  for (const m of r.math || []) parts.push(m.title, m.description, m.note);
  return parts.filter(isText).join(' \n ').toLowerCase();
}

/** Ranked search: exact word, word prefix, title/description, full text. */
export function search(records, query) {
  const q = String(query ?? '').trim().toLowerCase().replace(/^#/, '');
  if (!q) return words(records);
  const terms = q.split(/\s+/);
  const scored = [];
  for (const r of records) {
    const text = haystack(r);
    if (!terms.every((t) => text.includes(t))) continue;
    const w = (r.word || r.title).toLowerCase();
    const score = w === q ? 0 : w.startsWith(q) ? 1 : `${r.title} ${r.description}`.toLowerCase().includes(q) ? 2 : 3;
    scored.push([score, r]);
  }
  return scored.sort((a, b) => a[0] - b[0] || (b[1].date || '').localeCompare(a[1].date || '')).map((x) => x[1]);
}

/** Normalise a typed word ("#Veil " → "veil"). */
export function parseWordInput(input) {
  const word = String(input ?? '').trim().replace(/^#/, '').toLowerCase();
  if (!word) return { ok: false, word, reason: 'Enter a word.' };
  if (word.length > 40) return { ok: false, word, reason: 'Use 40 letters or fewer.' };
  if (!WORD.test(word)) return { ok: false, word, reason: 'Use lowercase letters and hyphens, starting with a letter.' };
  return { ok: true, word };
}

/** Publications present now and absent from a previous set of ids. */
export function newPublications(previousIds, records) {
  const prev = new Set(previousIds);
  return words(records).filter((r) => !prev.has(r.id));
}
