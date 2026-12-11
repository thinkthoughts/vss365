// Editorial publishing preparation (browser mirror of scripts/contract_to_record.py).
// Produces the record the repository workflow would publish, for preview and
// download. Publication itself stays an intentional repository action.
import { validateWordExploration } from './contract.js';

export function prepareRecord(doc, { date, collection, zodiac = '', subjects = [], status = '' }, { config, schema, registry }) {
  const fail = (error) => ({ ok: false, error });
  const problems = validateWordExploration(doc, schema, { registry });
  if (problems.length) return fail('document is invalid: ' + problems.slice(0, 5).join('; '));
  const review = doc.review;
  if (review.status !== 'approved' || !review.reviewers.length || !review.reviewedAt) return fail("review.status must be 'approved' with reviewers and reviewedAt");
  if (doc.language !== 'en') return fail('only English records are published at present');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || Number.isNaN(Date.parse(date + 'T00:00:00Z'))) return fail('choose a publication date');
  if (!config.collections.some((c) => c.id === collection)) return fail('choose a destination collection');
  const unknown = subjects.filter((s) => !config.subjects.includes(s));
  if (unknown.length) return fail(`unknown subject(s) ${unknown.join(', ')}`);
  if (collection === 'daily' && !zodiac.trim()) return fail('daily records need a zodiac label');
  const checked = doc.etymology.references.filter((r) => r.reviewStatus === 'checked').map((r) => r.url);
  if ((doc.retrievedData || []).some((x) => x.reference.reviewStatus !== 'checked')) return fail("retrievedData references must be marked 'checked' by the editor before publication");
  if (!checked.length) return fail("etymology needs at least one reference marked 'checked'");
  if (doc.readingPoints.length !== 3) return fail('exactly three reading points are required for a published record');
  const word = doc.word;
  const daily = collection === 'daily';
  const record = {
    id: daily ? `RLT-VSS-L-${date}` : `RLT-VSS-B-${date}-${word}`,
    title: word[0].toUpperCase() + word.slice(1),
    word,
    subject: daily ? 'Language' : (subjects[0] || 'Language'),
    date,
    status: status || 'Editorially reviewed research',
    url: `https://vss365.now/research/${word}/`,
    description: doc.summary || doc.definitions[0].text,
    etymology: doc.etymology.text,
    sources: checked,
    pairs: doc.readingPoints.map((r) => [r.fiction, r.nonfiction]),
    definitions: doc.definitions.map((d) => ({ partOfSpeech: d.partOfSpeech, text: d.text })),
    provenance: { contract: doc.contract, generation: doc.generation.method, generator: doc.generation.generator, reviewers: review.reviewers, reviewedAt: review.reviewedAt },
  };
  if (!daily) record.collection = collection;
  if (zodiac.trim()) record.zodiac = zodiac.trim();
  if (subjects.length) record.subjects = subjects;
  if (doc.pronunciation?.status === 'checked') record.pronunciation = doc.pronunciation.ipa;
  const math = doc.mathematics.map((m) => {
    const notes = [];
    const v = m.verification;
    if (v.status === 'formally-verified') notes.push('Formally verified: ' + v.evidence.filter((e) => e.kind === 'formal-proof').map((e) => e.reference).join(', ') + '.');
    else if (v.status === 'numerically-checked') notes.push('Numerically checked.');
    notes.push(...m.limitations);
    const entry = { title: m.title, description: m.description, tex: m.tex, note: notes.join(' ') || 'Illustrative model.' };
    if (m.model) {
      entry.model = m.model.id;
      if (Object.keys(m.model.parameters).length) entry.modelParameters = m.model.parameters;
      if (m.model.inputs && Object.keys(m.model.inputs).length) entry.modelInputs = m.model.inputs;
    }
    if (m.correspondence) entry.note = (m.correspondence + ' ' + entry.note).trim();
    return entry;
  });
  if (math.length) record.math = math;
  if (doc.retrievedData?.length) record.dataSources = doc.retrievedData.map((x) => ({ kind: x.kind, subject: x.subject, value: x.value, url: x.reference.url, identifier: x.reference.identifier ?? null }));
  return { ok: true, record };
}

/** Approve explicitly: reviewer, time, and the references the editor marked as checked. */
export function approveDocument(doc, { reviewer, notes = null, checkedUrls = [] }, now = new Date()) {
  const d = structuredClone(doc);
  const mark = (r) => { if (checkedUrls.includes(r.url)) r.reviewStatus = 'checked'; };
  d.etymology.references.forEach(mark);
  d.definitions.forEach((x) => x.references.forEach(mark));
  (d.retrievedData || []).forEach((x) => mark(x.reference));
  d.review = { status: 'approved', reviewers: [reviewer.trim()], reviewedAt: now.toISOString().replace(/\.\d{3}Z$/, 'Z'), notes: notes || null };
  return d;
}

/** The repository command that publishes the prepared record (shown to the editor). */
export function publishCommand(word, { date, collection, zodiac = '', subjects = [] }) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  const parts = ['python3 scripts/contract_to_record.py', q(`approved-${word}.json`), `--collection ${collection}`, `--date ${date}`];
  if (collection === 'daily') parts.push(`--zodiac ${q(zodiac)}`);
  if (subjects.length) parts.push(`--subjects ${q(subjects.join(','))}`);
  parts.push(`-o ${q(`record-${word}.json`)}`, '--publish');
  return parts.join(' ');
}
