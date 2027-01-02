// RLT-VSS-APP-004: collections, modes, personal collections, import/export, publishing preparation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeRecords, latest, dailyWords, beyondWords, words, findWord, filterLibrary, search, origin, subjectsOf, newPublications } from '../../app/lib/records.js';
import { resolveConfig, defaultMode, loadConfig } from '../../app/lib/config.js';
import { createMemoryCollectionsStore, nameProblem } from '../../app/lib/personal.js';
import { exportPersonal, importPersonal, FORMAT } from '../../app/lib/personal-io.js';
import { createSavedStore } from '../../app/lib/saved.js';
import { createMemoryDraftStore } from '../../app/lib/drafts.js';
import { prepareRecord, approveDocument, publishCommand } from '../../app/lib/publish-prep.js';
import { validateWordExploration } from '../../app/lib/contract.js';
import { createRegistry } from '../../assets/models/registry.js';

const root = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const raw = read('research.json');
const latestDaily = raw.filter(r => r.subject === 'Language' && (r.collection || 'daily') === 'daily').reduce((a,b) => a.date > b.date ? a : b);
const config = read('collections.json');
const schema = read('app/schemas/word-exploration.v1.schema.json');
const registry = createRegistry(read('assets/models/specs/index.json').specs.map((f) => read('assets/models/specs/' + f)));
const testosterone = read('app/examples/word-exploration.generated-testosterone.json');
const memoryStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

const beyond = (word, date, extra = {}) => ({
  id: `RLT-VSS-B-${date}-${word}`, title: word[0].toUpperCase() + word.slice(1), word, subject: 'Physics', subjects: ['Physics', 'Mathematics'], collection: 'beyond', date,
  status: 'Editorially reviewed research', url: `https://vss365.now/research/${word}/`, description: `${word} description`, etymology: 'e', sources: [],
  pairs: [['a', 'b'], ['c', 'd'], ['e', 'f']], ...extra,
});
const withBeyond = () => [...structuredClone(raw), beyond('resonance', '2099-01-01'), beyond('imagination', '2099-01-01', { subject: 'Language', subjects: ['Language'] }), beyond('geometry', '2026-12-11', { subject: 'Geometry', subjects: ['Geometry', 'Mathematics'] })];

test('backward compatibility: existing records keep their origin and the daily word', () => {
  const { records, rejected } = normalizeRecords(structuredClone(raw));
  assert.deepEqual(rejected, []);
  assert.equal(latest(records).word, latestDaily.word);
  assert.ok(records.filter((r) => r.subject === 'Language').every((r) => origin(r) === 'daily'));
  assert.deepEqual(records.filter((r) => origin(r) === 'other').map((r) => r.subject).sort(), ['Literacy', 'Verification']);
  assert.deepEqual(subjectsOf(records[0]), ['Language']);
});

test('daily word selection ignores newer independent research, including Language-subject Beyond words', () => {
  const { records } = normalizeRecords(withBeyond());
  assert.equal(latest(records).word, latestDaily.word);
  assert.ok(dailyWords(records).every((r) => origin(r) === 'daily'));
  assert.deepEqual(beyondWords(records).map((r) => r.word), ['imagination', 'resonance', 'geometry']); // same date: alphabetical
  assert.equal(words(records).length, dailyWords(records).length + 3);
  assert.equal(findWord(records, 'resonance').collection, 'beyond');
  assert.deepEqual(newPublications(words(normalizeRecords(raw).records).map((r) => r.id), records).map((r) => r.word).sort(), ['geometry', 'imagination', 'resonance']);
});

test('library filtering by collection, subject, query and order; search covers all published research', () => {
  const { records } = normalizeRecords(withBeyond());
  assert.deepEqual(filterLibrary(records, { collection: 'beyond', subject: 'Mathematics' }).map((r) => r.word), ['resonance', 'geometry']);
  assert.deepEqual(filterLibrary(records, { collection: 'beyond', order: 'alphabetical' }).map((r) => r.word), ['geometry', 'imagination', 'resonance']);
  assert.equal(filterLibrary(records, { collection: 'daily' }).length, dailyWords(records).length);
  assert.deepEqual(filterLibrary(records, { collection: 'other' }).map((r) => r.subject).sort(), ['Literacy', 'Verification']);
  assert.equal(filterLibrary(records).length, records.length);
  assert.deepEqual(filterLibrary(records, { subject: 'Geometry' }).map((r) => r.word), ['geometry']);
  assert.deepEqual(filterLibrary(records, { query: 'resonance' }).map((r) => r.word), ['resonance', 'hollow']); // #hollow mentions resonance (full text)
  assert.deepEqual(filterLibrary(records, { collection: 'beyond', query: 'resonance' }).map((r) => r.word), ['resonance']);
  assert.ok(search(records, 'beyond #vss365').length >= 3);
  assert.ok(search(records, 'mathematics').some((r) => r.word === 'geometry'));
});

test('record validation for collections and subjects', () => {
  const bad = [beyond('x', '2099-01-02', { collection: 'weekly' }), beyond('y', '2099-01-02', { subjects: [] }), beyond('z', 'nope')];
  const { rejected } = normalizeRecords([...structuredClone(raw), ...bad]);
  assert.deepEqual(rejected.map((r) => r.reason), ['unknown collection', 'invalid subjects', 'invalid date']);
});

test('modes: hostname defaults, deployment override, generation flag', () => {
  assert.equal(defaultMode('dev.vss365.now'), 'editorial');
  assert.equal(defaultMode('localhost'), 'editorial');
  assert.equal(defaultMode('vss365.now'), 'public');
  assert.equal(defaultMode('devious.example'), 'public');
  assert.deepEqual([resolveConfig(null, 'vss365.now').mode, resolveConfig(null, 'vss365.now').generation], ['public', false]);
  assert.equal(resolveConfig({ mode: 'public' }, 'dev.vss365.now').mode, 'public');
  assert.equal(resolveConfig({ mode: 'editorial' }, 'vss365.now').generation, true);
  const c = resolveConfig({ mode: 'root', researchUrl: 'javascript:alert(1)', apiBase: '//evil.test', canonicalBase: 'https://vss365.now/' }, 'vss365.now');
  assert.deepEqual([c.mode, c.researchUrl, c.apiBase, c.canonicalBase], ['public', '/research.json', '/api', 'https://vss365.now']);
  assert.equal(resolveConfig({ researchUrl: 'https://vss365.now/research.json' }, 'app').researchUrl, 'https://vss365.now/research.json');
});

test('loadConfig: optional file, invalid content and network failure', async () => {
  const res = (status, body) => ({ ok: status === 200, status, json: async () => body });
  assert.equal((await loadConfig({ fetchImpl: async () => res(404), hostname: 'vss365.now' })).mode, 'public');
  assert.equal((await loadConfig({ fetchImpl: async () => res(200, { mode: 'editorial' }), hostname: 'vss365.now' })).mode, 'editorial');
  assert.equal((await loadConfig({ fetchImpl: async () => res(200, ['x']), hostname: 'dev.vss365.now' })).mode, 'editorial');
  assert.equal((await loadConfig({ fetchImpl: async () => { throw new TypeError('offline'); }, hostname: 'vss365.now' })).mode, 'public');
});

test('personal collections: create, rename, add, dedupe, remove, delete', async () => {
  const s = createMemoryCollectionsStore();
  for (const bad of ['', '   ', 'x'.repeat(61), '<b>', 5]) assert.ok(nameProblem(bad), String(bad));
  await assert.rejects(() => s.create(''), RangeError);
  const light = await s.create('  Light  ');
  const chem = await s.create('Chemistry notes');
  assert.equal(light.name, 'Light');
  await s.add(light.id, { kind: 'published', ref: 'RLT-VSS-L-2026-12-09', word: 'veil' });
  await s.add(light.id, { kind: 'published', ref: 'RLT-VSS-L-2026-12-09', word: 'veil' });
  await s.add(light.id, { kind: 'draft', ref: 'abc123', word: 'ripple' });
  await s.add(chem.id, { kind: 'published', ref: 'RLT-VSS-L-2026-12-09', word: 'veil' }); // a word may be in several collections
  await assert.rejects(() => s.add(light.id, { kind: 'url', ref: 'x', word: 'x' }), RangeError);
  assert.equal((await s.get(light.id)).items.length, 2);
  assert.deepEqual((await s.containing('published', 'RLT-VSS-L-2026-12-09')).map((c) => c.name), ['Chemistry notes', 'Light']);
  assert.equal(await s.rename(light.id, 'Light and visibility'), true);
  await s.removeItem(light.id, 'draft', 'abc123');
  assert.deepEqual((await s.get(light.id)).items.map((x) => x.word), ['veil']);
  await s.remove(chem.id);
  assert.deepEqual((await s.list()).map((c) => c.name), ['Light and visibility']);
  assert.equal(await s.add('missing', { kind: 'draft', ref: 'a', word: 'a' }), false);
});

test('personal export → import round trip into a fresh device; invalid entries rejected', async () => {
  const src = { saved: createSavedStore(memoryStorage()), drafts: createMemoryDraftStore(), collections: createMemoryCollectionsStore() };
  src.saved.save(raw[0], new Date('2026-12-10T01:00:00Z'));
  await src.drafts.put({ id: 'd1', word: 'testosterone', createdAt: '2026-12-10T02:00:00Z', document: testosterone });
  await src.drafts.setSaved('d1', true);
  const c = await src.collections.create('Hormones');
  await src.collections.add(c.id, { kind: 'draft', ref: 'd1', word: 'testosterone' });
  const exported = JSON.parse(JSON.stringify(await exportPersonal(src, new Date('2026-12-10T03:00:00Z'))));
  assert.equal(exported.format, FORMAT);

  const dst = { saved: createSavedStore(memoryStorage()), drafts: createMemoryDraftStore(), collections: createMemoryCollectionsStore() };
  const validateDraft = (doc) => validateWordExploration(doc, schema, { registry });
  const summary = await importPersonal(exported, dst, { validateDraft });
  assert.deepEqual(summary, { savedWords: { added: 1, skipped: 0, rejected: 0 }, drafts: { added: 1, skipped: 0, rejected: 0 }, collections: { added: 1, merged: 0, rejected: 0 } });
  assert.deepEqual(dst.saved.list(), src.saved.list());
  assert.equal((await dst.drafts.get('d1')).saved, true);
  assert.deepEqual(await dst.collections.list(), await src.collections.list());
  // Importing again skips duplicates and merges collections without duplicating items.
  const again = await importPersonal(exported, dst, { validateDraft });
  assert.deepEqual([again.savedWords.skipped, again.drafts.skipped, again.collections.merged], [1, 1, 1]);
  assert.equal((await dst.collections.list())[0].items.length, 1);
  // Invalid entries are rejected individually.
  const bad = structuredClone(exported);
  bad.drafts[0].id = 'd2'; bad.drafts[0].document.script = 'x';
  bad.savedWords[0].record.id = 'mismatch';
  bad.collections[0].id = 'c-2'; bad.collections[0].name = '<script>';
  const r = await importPersonal(bad, dst, { validateDraft });
  assert.deepEqual([r.drafts.rejected, r.savedWords.rejected, r.collections.rejected], [1, 1, 1]);
  await assert.rejects(() => importPersonal({ format: 'other' }, dst, { validateDraft }), TypeError);
  await assert.rejects(() => importPersonal(null, dst, { validateDraft }), TypeError);
});

test('publishing preparation mirrors scripts/contract_to_record.py exactly', () => {
  const urls = [...testosterone.etymology.references, ...testosterone.retrievedData.map((x) => x.reference)].map((r) => r.url);
  const approved = approveDocument(testosterone, { reviewer: 'thinkthoughts', checkedUrls: urls }, new Date('2026-12-11T09:00:00Z'));
  assert.deepEqual(approved.review, { status: 'approved', reviewers: ['thinkthoughts'], reviewedAt: '2026-12-11T09:00:00Z', notes: null });
  assert.deepEqual(validateWordExploration(approved, schema, { registry }), []);
  const ctx = { config, schema, registry };
  const r = prepareRecord(approved, { date: '2026-12-11', collection: 'beyond', subjects: ['Chemistry', 'Biology'] }, ctx);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.record, read('tests/fixtures/record-testosterone-beyond.json'));
  // Refusals.
  assert.match(prepareRecord(testosterone, { date: '2026-12-11', collection: 'beyond' }, ctx).error, /approved/);
  assert.match(prepareRecord(approved, { date: '2026-12-11', collection: 'daily' }, ctx).error, /zodiac/);
  assert.match(prepareRecord(approved, { date: '', collection: 'beyond' }, ctx).error, /date/);
  assert.match(prepareRecord(approved, { date: '2026-12-11', collection: 'beyond', subjects: ['Alchemy'] }, ctx).error, /unknown subject/);
  const unchecked = approveDocument(testosterone, { reviewer: 'thinkthoughts', checkedUrls: [testosterone.etymology.references[0].url] }, new Date('2026-12-11T09:00:00Z'));
  assert.match(prepareRecord(unchecked, { date: '2026-12-11', collection: 'beyond' }, ctx).error, /retrievedData/);
  const daily = prepareRecord(approved, { date: '2026-12-11', collection: 'daily', zodiac: 'Sagittarius A (2026)' }, ctx).record;
  assert.deepEqual([daily.id, daily.subject, daily.collection, daily.zodiac], ['RLT-VSS-L-2026-12-11', 'Language', undefined, 'Sagittarius A (2026)']);
  assert.equal(publishCommand('testosterone', { date: '2026-12-11', collection: 'beyond', subjects: ['Chemistry', 'Biology'] }),
    "python3 scripts/contract_to_record.py 'approved-testosterone.json' --collection beyond --date 2026-12-11 --subjects 'Chemistry,Biology' -o 'record-testosterone.json' --publish");
});
