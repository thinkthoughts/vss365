// Export and import of personal research (saved words, drafts, collections).
// Stays on the reader's device unless the reader shares the exported file.
import { recordProblem } from './records.js';
import { nameProblem, itemProblem } from './personal.js';

export const FORMAT = 'vss365.personal/1';
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export async function exportPersonal({ saved, drafts, collections }, now = new Date()) {
  return { format: FORMAT, exportedAt: now.toISOString(), savedWords: saved.list(), drafts: await drafts.list(), collections: await collections.list() };
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const ISO = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/**
 * Merge an export into local stores. validateDraft(doc) returns a list of problems.
 * Returns counts; invalid entries are skipped, never partially imported.
 */
export async function importPersonal(data, { saved, drafts, collections }, { validateDraft }) {
  if (!data || typeof data !== 'object' || data.format !== FORMAT) throw new TypeError('This file is not a vss365 personal research export.');
  const out = { savedWords: { added: 0, skipped: 0, rejected: 0 }, drafts: { added: 0, skipped: 0, rejected: 0 }, collections: { added: 0, merged: 0, rejected: 0 } };
  for (const s of Array.isArray(data.savedWords) ? data.savedWords : []) {
    if (!s || typeof s.id !== 'string' || !s.record || recordProblem(s.record) || s.record.id !== s.id || !ISO(s.savedAt)) { out.savedWords.rejected++; continue; }
    if (saved.has(s.id)) { out.savedWords.skipped++; continue; }
    if (saved.save(s.record, new Date(s.savedAt))) out.savedWords.added++; else out.savedWords.rejected++;
  }
  for (const d of Array.isArray(data.drafts) ? data.drafts : []) {
    if (!d || typeof d.id !== 'string' || !ID.test(d.id) || !d.document || d.document.word !== d.word || !ISO(d.createdAt) || validateDraft(d.document).length) { out.drafts.rejected++; continue; }
    if (await drafts.get(d.id)) { out.drafts.skipped++; continue; }
    await drafts.put({ id: d.id, word: d.word, createdAt: d.createdAt, saved: d.saved === true, savedAt: d.saved === true && ISO(d.savedAt) ? d.savedAt : null, document: d.document });
    out.drafts.added++;
  }
  for (const c of Array.isArray(data.collections) ? data.collections : []) {
    const items = Array.isArray(c?.items) ? c.items : null;
    if (!c || typeof c.id !== 'string' || !ID.test(c.id) || nameProblem(c.name) || !items || items.some((x) => itemProblem(x)) || !ISO(c.createdAt) || !ISO(c.updatedAt)) { out.collections.rejected++; continue; }
    const clean = { id: c.id, name: c.name.trim(), createdAt: c.createdAt, updatedAt: c.updatedAt, items: items.map((x) => ({ kind: x.kind, ref: x.ref, word: x.word, addedAt: ISO(x.addedAt) ? x.addedAt : c.updatedAt })) };
    out.collections[await collections.merge(clean)]++;
  }
  return out;
}
