// Browser-side generation client and draft storage (memory backend).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requestDraft, checkHealth } from '../../app/lib/generate.js';
import { createMemoryDraftStore, HISTORY_LIMIT } from '../../app/lib/drafts.js';
import { createRegistry } from '../../assets/models/registry.js';

const root = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const schema = read('app/schemas/word-exploration.v1.schema.json');
const registry = createRegistry(read('assets/models/specs/index.json').specs.map((f) => read('assets/models/specs/' + f)));
const ripple = read('app/examples/word-exploration.generated-ripple.json');

const response = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300, status,
  headers: { get: (k) => headers[k] ?? null },
  json: async () => { if (typeof body === 'string') throw new SyntaxError('not json'); return structuredClone(body); },
});
const opts = (fetchImpl, extra = {}) => ({ fetchImpl, schema, registry, ...extra });

test('success returns the validated document and sends the access code', async () => {
  let seen;
  const r = await requestDraft('ripple', opts(async (url, init) => { seen = { url, init }; return response(200, { requestId: 'abc123', cached: false, document: ripple }); }, { code: 'reader-1', fresh: true }));
  assert.equal(r.ok, true);
  assert.equal(r.document.word, 'ripple');
  assert.equal(seen.url, '/api/generate');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers.Authorization, 'Bearer reader-1');
  assert.deepEqual(JSON.parse(seen.init.body), { word: 'ripple', language: 'en', fresh: true });
});

test('HTTP errors surface the server code and message, never a document', async () => {
  for (const [status, code, retry] of [[401, 'access_required', null], [429, 'rate_limited', '30'], [503, 'generation_disabled', null], [504, 'upstream_timeout', null], [502, 'invalid_response', null]]) {
    const r = await requestDraft('ripple', opts(async () => response(status, { error: { code, message: `server says ${code}` } }, retry ? { 'Retry-After': retry } : {})));
    assert.equal(r.ok, false);
    assert.equal(r.code, code);
    assert.equal(r.message, `server says ${code}`);
    assert.equal(r.document, undefined);
    if (retry) assert.equal(r.retryAfter, 30);
  }
  const r = await requestDraft('ripple', opts(async () => response(502, '<html>Bad gateway</html>')));
  assert.deepEqual([r.ok, r.code], [false, 'http_502']);
});

test('invalid or mismatched documents are rejected in the browser', async () => {
  const bad = [
    { requestId: 'a1', document: { ...ripple, mathematics: 'oops' } },
    { requestId: 'a1', document: { ...ripple, word: 'other' } },
    { requestId: 'a1', document: { ...ripple, script: '<script>' } },
    { requestId: 'a1', document: { ...ripple, observations: [{ text: 'x', claimKind: 'physical-record', evidence: [{ title: 't', url: 'https://x.test', reviewStatus: 'suggested' }] }] } },
    { requestId: '../../etc', document: ripple },
    { document: ripple },
    {},
  ];
  for (const body of bad) {
    const r = await requestDraft('ripple', opts(async () => response(200, body)));
    assert.equal(r.ok, false);
    assert.equal(r.code, 'invalid');
  }
});

test('network failure, timeout and cancellation are distinct', async () => {
  const offline = await requestDraft('ripple', opts(async () => { throw new TypeError('Failed to fetch'); }));
  assert.equal(offline.ok, false);
  assert.ok(['offline', 'unavailable'].includes(offline.code));
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  const timeout = await requestDraft('ripple', opts(hang, { timeoutMs: 30 }));
  assert.equal(timeout.code, 'timeout');
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), 20);
  const cancelled = await requestDraft('ripple', opts(hang, { signal: ctrl.signal }));
  assert.equal(cancelled.code, 'aborted');
});

test('health check', async () => {
  assert.deepEqual(await checkHealth({ fetchImpl: async () => response(200, { generation: 'enabled', accessRequired: true, provider: 'mock' }) }),
    { ok: true, generation: 'enabled', accessRequired: true, provider: 'mock' });
  assert.equal((await checkHealth({ fetchImpl: async () => response(404, {}) })).generation, 'unavailable');
  assert.equal((await checkHealth({ fetchImpl: async () => { throw new TypeError('x'); } })).generation, 'unavailable');
});

test('draft store: save, delete, per-word lookup and history pruning', async () => {
  const s = createMemoryDraftStore();
  await s.put({ id: 'r1', word: 'ripple', createdAt: '2026-12-09T01:00:00Z', document: ripple });
  await s.put({ id: 'r2', word: 'ripple', createdAt: '2026-12-09T02:00:00Z', document: ripple });
  assert.deepEqual((await s.forWord('ripple')).map((e) => e.id), ['r2', 'r1']);
  assert.equal(await s.setSaved('r1', true, new Date('2026-12-09T03:00:00Z')), true);
  assert.equal((await s.get('r1')).savedAt, '2026-12-09T03:00:00.000Z');
  assert.equal(await s.setSaved('missing', true), false);
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) await s.put({ id: `h${i}`, word: 'w', createdAt: `2026-12-10T00:00:${String(i).padStart(2, '0')}Z`, document: ripple });
  const all = await s.list();
  assert.equal(all.filter((e) => !e.saved).length, HISTORY_LIMIT);
  assert.ok(all.some((e) => e.id === 'r1'), 'saved drafts survive pruning');
  await s.remove('r1');
  assert.equal(await s.get('r1'), null);
  await assert.rejects(() => s.put({ id: 5 }), TypeError);
  // Stored copies are isolated from caller mutation.
  const e = await s.get('r2'); if (e) { e.document.word = 'x'; assert.equal((await s.get('r2'))?.document.word ?? 'ripple', 'ripple'); }
});
