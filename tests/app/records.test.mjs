// Research schema compatibility, selection, search, data loading and saved words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeRecords, words, latest, findWord, sortWords, search, parseWordInput, newPublications, pathOf, otherResearch } from '../../app/lib/records.js';
import { loadResearch, freshness, SNAPSHOT_KEY, CACHE_HEADER } from '../../app/lib/data.js';
import { createSavedStore, SAVED_KEY } from '../../app/lib/saved.js';

const raw = JSON.parse(readFileSync(new URL('../../research.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(raw);

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), map: m };
}
const response = (body, { status = 200, headers = {} } = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (k) => headers[k] ?? null },
  json: async () => (typeof body === 'string' ? JSON.parse(body) : structuredClone(body)),
});

test('current research.json is fully compatible', () => {
  const { records, rejected } = normalizeRecords(clone());
  assert.deepEqual(rejected, []);
  assert.equal(records.length, raw.length);
  assert.equal(words(records).length, raw.filter((r) => r.subject === 'Language').length);
  assert.deepEqual(otherResearch(records).map((r) => r.subject).sort(), ['Literacy', 'Verification']);
});

test('daily word selection: latest date wins regardless of file order', () => {
  const { records } = normalizeRecords(clone());
  const expected = raw.filter((r) => r.subject === 'Language').sort((a, b) => b.date.localeCompare(a.date))[0];
  assert.equal(latest(records).id, expected.id);
  const shuffled = normalizeRecords(clone().reverse()).records;
  assert.equal(latest(shuffled).id, expected.id);
});

test('new publication discovery', () => {
  const before = normalizeRecords(clone()).records;
  const seen = words(before).map((r) => r.id);
  const next = clone();
  const newest = structuredClone(raw[0]);
  Object.assign(newest, { id: 'RLT-VSS-L-2026-12-10', word: 'lantern', title: 'Lantern', date: '2026-12-10', url: 'https://vss365.now/research/lantern/' });
  next.unshift(newest);
  const after = normalizeRecords(next).records;
  assert.equal(latest(after).word, 'lantern');
  assert.deepEqual(newPublications(seen, after).map((r) => r.word), ['lantern']);
  assert.deepEqual(newPublications(words(after).map((r) => r.id), after), []);
});

test('malformed data: collection-level errors throw, record-level errors are skipped', () => {
  for (const bad of [null, {}, 'text', 42]) assert.throws(() => normalizeRecords(bad), TypeError);
  assert.throws(() => normalizeRecords([]), /no usable Language/);
  assert.throws(() => normalizeRecords([{ id: 'x', title: 'X', subject: 'Literacy', url: 'https://vss365.now/x/' }]), /no usable Language/);
  const data = clone();
  data.push(null, { id: 'bad-1' }, { ...raw[0], id: 'bad-2', date: '2026-13-45' }, { ...raw[0], id: 'bad-3', word: 'Bad Word' },
    { ...raw[0], id: 'bad-4', pairs: [['only one']] }, { ...raw[0], id: 'bad-5', url: '/relative/' }, { ...raw[0], id: 'bad-6', math: [{ title: 'x' }] }, structuredClone(raw[1]));
  const { records, rejected } = normalizeRecords(data);
  assert.equal(records.length, raw.length);
  assert.deepEqual(rejected.map((r) => r.reason), ['record must be an object', 'missing title', 'invalid date', 'invalid word', 'invalid pairs', 'url must be absolute', 'invalid math', 'duplicate id']);
});

test('search ranks exact word, then prefix, then text', () => {
  const { records } = normalizeRecords(clone());
  assert.equal(search(records, 'veil')[0].word, 'veil');
  assert.equal(search(records, '#VEIL')[0].word, 'veil');
  assert.equal(search(records, 'glim')[0].word, 'glimmer');
  const latin = search(records, 'latin velum');
  assert.ok(latin.some((r) => r.word === 'veil'));
  assert.ok(search(records, 'attenuate').some((r) => r.word === 'veil'));
  assert.ok(search(records, '2026-12-08').some((r) => r.word === 'crooked'));
  assert.deepEqual(search(records, 'zzzzqqq'), []);
  assert.equal(search(records, '   ').length, words(records).length);
});

test('library orders: chronological and alphabetical', () => {
  const { records } = normalizeRecords(clone());
  const chrono = sortWords(records, 'chronological').map((r) => r.date);
  assert.deepEqual(chrono, [...chrono].sort().reverse());
  const alpha = sortWords(records, 'alphabetical').map((r) => r.word);
  assert.deepEqual(alpha, [...alpha].sort((a, b) => a.localeCompare(b)));
});

test('word input parsing and lookup', () => {
  const { records } = normalizeRecords(clone());
  assert.deepEqual(parseWordInput('  #Veil '), { ok: true, word: 'veil' });
  for (const bad of ['', '  ', '1abc', 'two words', '<script>', 'a'.repeat(41)]) assert.equal(parseWordInput(bad).ok, false, bad);
  assert.equal(findWord(records, 'veil').id, 'RLT-VSS-L-2026-12-09');
  assert.equal(findWord(records, 'lantern'), null);
  assert.equal(pathOf(findWord(records, 'veil')), '/research/veil/');
});

test('loadResearch: network success stores a snapshot', async () => {
  const storage = memoryStorage();
  const r = await loadResearch({ fetchImpl: async () => response(raw), storage, now: () => new Date('2026-12-09T12:00:00Z') });
  assert.equal(r.source, 'network');
  assert.equal(r.fetchedAt, '2026-12-09T12:00:00.000Z');
  assert.equal(JSON.parse(storage.getItem(SNAPSHOT_KEY)).data.length, raw.length);
  assert.deepEqual(freshness(r, new Date('2026-12-09T13:00:00Z')), { level: 'live', stale: false, ageMs: 3600000 });
  assert.equal(freshness(r, new Date('2026-12-11T13:00:00Z')).stale, true);
});

test('loadResearch: service-worker cache fallback is reported as cached', async () => {
  const r = await loadResearch({ fetchImpl: async () => response(raw, { headers: { [CACHE_HEADER]: '2026-12-08T10:00:00.000Z' } }), storage: memoryStorage() });
  assert.equal(r.source, 'service-worker-cache');
  assert.equal(r.fetchedAt, '2026-12-08T10:00:00.000Z');
  assert.equal(freshness(r).stale, true);
});

test('loadResearch: offline, HTTP errors and malformed JSON fall back to the snapshot', async () => {
  const storage = memoryStorage({ [SNAPSHOT_KEY]: JSON.stringify({ fetchedAt: '2026-12-01T00:00:00.000Z', data: raw }) });
  const failures = [
    async () => { throw new TypeError('Failed to fetch'); },
    async () => response(raw, { status: 503 }),
    async () => response('{ not json'),
    async () => response({ unexpected: true }),
  ];
  for (const fetchImpl of failures) {
    const r = await loadResearch({ fetchImpl, storage });
    assert.equal(r.source, 'local-snapshot');
    assert.equal(r.records.length, raw.length);
    assert.ok(r.error);
    assert.equal(freshness(r).level, 'cached');
  }
  // A malformed response never overwrites the good snapshot.
  assert.equal(JSON.parse(storage.getItem(SNAPSHOT_KEY)).fetchedAt, '2026-12-01T00:00:00.000Z');
});

test('loadResearch: nothing available reports an error state', async () => {
  for (const storage of [memoryStorage(), memoryStorage({ [SNAPSHOT_KEY]: 'garbage' }), null]) {
    const r = await loadResearch({ fetchImpl: async () => { throw new Error('offline'); }, storage });
    assert.equal(r.source, 'none');
    assert.deepEqual(r.records, []);
    assert.equal(freshness(r).level, 'error');
  }
});

test('saved words persist, toggle and survive corrupted or blocked storage', () => {
  const storage = memoryStorage();
  const s = createSavedStore(storage);
  const [a, b] = raw;
  assert.deepEqual(s.list(), []);
  assert.equal(s.save(a, new Date('2026-12-09T01:00:00Z')), true);
  assert.equal(s.save(b, new Date('2026-12-09T02:00:00Z')), true);
  assert.equal(s.save(a, new Date('2026-12-09T03:00:00Z')), true); // re-save moves to top, no duplicate
  assert.deepEqual(s.list().map((i) => i.id), [a.id, b.id]);
  // A second store instance (new page load) reads the same data.
  const reopened = createSavedStore(storage);
  assert.equal(reopened.has(b.id), true);
  assert.deepEqual(reopened.list()[0].record, a);
  assert.equal(reopened.toggle(b), false);
  assert.equal(reopened.has(b.id), false);
  assert.equal(reopened.toggle(b), true);
  for (const junk of ['{', '[]', '{"version":2,"items":[]}', '{"version":1,"items":[null,{"id":1}]}']) {
    assert.deepEqual(createSavedStore(memoryStorage({ [SAVED_KEY]: junk })).list(), [], junk);
  }
  const blocked = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };
  const sb = createSavedStore(blocked);
  assert.deepEqual(sb.list(), []);
  assert.equal(sb.save(a), false);
  assert.equal(sb.toggle(a), null);
});
