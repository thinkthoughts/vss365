// Word-exploration contract (001E): examples validate; policy violations are caught.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateWordExploration, validateAgainstSchema } from '../../app/lib/contract.js';
import { createRegistry } from '../../assets/models/registry.js';

const root = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const schema = read('app/schemas/word-exploration.v1.schema.json');
const veil = read('app/examples/word-exploration.veil.json');
const template = read('app/examples/word-exploration.unpublished-template.json');
const registry = createRegistry(read('assets/models/specs/index.json').specs.map((f) => read('assets/models/specs/' + f)));
const check = (doc) => validateWordExploration(doc, schema, { registry });
const mutate = (doc, fn) => { const d = structuredClone(doc); fn(d); return d; };

test('example documents validate', () => {
  assert.deepEqual(check(veil), []);
  assert.deepEqual(check(template), []);
});

test('the veil example corresponds to the published record', () => {
  const rec = read('research.json').find((r) => r.id === veil.publication.recordId);
  assert.equal(rec.url, veil.publication.url);
  assert.equal(rec.etymology, veil.etymology.text);
  assert.deepEqual(rec.pairs, veil.readingPoints.map((p) => [p.fiction, p.nonfiction]));
  assert.equal(rec.math[0].tex, veil.mathematics[0].tex);
});

test('a word needs no mathematical model', () => {
  assert.deepEqual(template.mathematics, []);
  assert.deepEqual(check(mutate(veil, (d) => { d.mathematics = []; })), []);
});

const invalid = {
  'formally-verified without formal proof': (d) => { d.mathematics[0].verification = { status: 'formally-verified', evidence: [] }; },
  'formally-verified with only numerical evidence': (d) => { d.mathematics[0].verification.status = 'formally-verified'; },
  'numerically-checked without test evidence': (d) => { d.mathematics[0].verification.evidence = []; },
  'physical record without evidence': (d) => { d.observations = [{ text: 'Fog reduced visibility to 50 m.', claimKind: 'physical-record', evidence: [] }]; },
  'observation labelled as convention': (d) => { d.observations = [{ text: 'x', claimKind: 'convention', evidence: [{ title: 't', url: 'https://example.org', reviewStatus: 'checked' }] }]; },
  'etymology without references': (d) => { d.etymology.references = []; },
  'unpublished with url': (d) => { d.publication.state = 'unpublished'; },
  'published with draft review': (d) => { d.review.status = 'draft'; },
  'url mismatching word': (d) => { d.word = 'reveal'; },
  'approved without reviewers': (d) => { d.review.status = 'approved'; d.review.reviewedAt = '2026-12-09T00:00:00Z'; },
  'ai-generated without generator': (d) => { d.generation.method = 'ai-generated'; },
  'unknown model': (d) => { d.mathematics[0].model.id = 'mind-reader'; },
  'model version drift': (d) => { d.mathematics[0].model.version = '2.0.0'; },
  'model parameter out of range': (d) => { d.mathematics[0].model.parameters.tau = 50; },
  'model parameter unknown': (d) => { d.mathematics[0].model.parameters.code = 1; },
  'executable payload field': (d) => { d.mathematics[0].model.render = 'function(){}'; },
  'top-level script field': (d) => { d.script = '<script>alert(1)</script>'; },
  'wrong contract version': (d) => { d.contract = 'vss.word-exploration/2'; },
  'invalid word': (d) => { d.word = 'Veil!'; },
  'claim kind upgrade': (d) => { d.definitions[0].claimKind = 'proved-relationship'; },
  'non-https reference': (d) => { d.etymology.references[0].url = 'javascript:alert(1)'; },
};
for (const [name, fn] of Object.entries(invalid)) {
  test(`rejects: ${name}`, () => { assert.ok(check(mutate(veil, fn)).length > 0); });
}

test('valid formal verification is accepted when evidence exists', () => {
  const d = mutate(veil, (x) => { x.mathematics[0].verification = { status: 'formally-verified', evidence: [{ kind: 'formal-proof', reference: 'https://github.com/thinkthoughts/rlt' }] }; });
  assert.deepEqual(check(d), []);
});

test('schema subset validator handles oneOf, $ref and types', () => {
  const s = { $defs: { n: { type: 'number' } }, type: 'object', properties: { a: { oneOf: [{ type: 'null' }, { $ref: '#/$defs/n' }] } }, additionalProperties: false };
  assert.deepEqual(validateAgainstSchema({ a: null }, s), []);
  assert.deepEqual(validateAgainstSchema({ a: 3 }, s), []);
  assert.ok(validateAgainstSchema({ a: 'x' }, s).length);
  assert.ok(validateAgainstSchema({ b: 1 }, s).length);
});

test('mock-generated drafts from the Python API validate in the browser validator', () => {
  for (const w of ['ripple', 'kindness']) {
    const d = read(`app/examples/word-exploration.generated-${w}.json`);
    assert.deepEqual(check(d), [], w);
    assert.equal(d.generation.method, 'ai-generated');
  }
  assert.equal(read('app/examples/word-exploration.generated-ripple.json').mathematics[0].model.id, 'oscillation');
  assert.deepEqual(read('app/examples/word-exploration.generated-kindness.json').mathematics, []);
});

test('AI drafts may not claim checked references, verified mathematics, physical records or checked pronunciation', () => {
  const g = read('app/examples/word-exploration.generated-ripple.json');
  const bad = {
    'checked reference': (d) => { d.etymology.references[0].reviewStatus = 'checked'; },
    'verified math': (d) => { d.mathematics[0].verification = { status: 'numerically-checked', evidence: [{ kind: 'numerical-test', reference: 'https://x.test' }] }; },
    'proved relationship': (d) => { d.mathematics[0].claimKind = 'proved-relationship'; },
    'physical record': (d) => { d.observations = [{ text: 'x', claimKind: 'physical-record', evidence: [{ title: 't', url: 'https://x.test', reviewStatus: 'suggested' }] }]; },
    'checked pronunciation': (d) => { d.pronunciation = { ipa: '/x/', status: 'checked' }; },
    'published draft': (d) => { d.publication = { state: 'published', recordId: 'X', url: 'https://vss365.now/research/ripple/' }; },
  };
  for (const [name, fn] of Object.entries(bad)) assert.ok(check(mutate(g, fn)).length > 0, name);
});

test('APP-003 testosterone draft: two models, retrieved formula, validates in the browser', () => {
  const d = read('app/examples/word-exploration.generated-testosterone.json');
  assert.deepEqual(check(d), []);
  assert.deepEqual(d.mathematics.map((m) => m.model.id), ['molecular-composition', 'mass-molar-concentration']);
  assert.equal(d.retrievedData[0].reference.reviewStatus, 'retrieved');
  const bad = {
    'retrieved without claim': (x) => { delete x.retrievedData[0].reference.claim; },
    'retrieved data citing a suggestion': (x) => { x.retrievedData[0].reference.reviewStatus = 'suggested'; },
    'malformed formula input': (x) => { x.mathematics[0].model.inputs.formula = 'C19H28O2·H2O'; },
    'unknown model input': (x) => { x.mathematics[0].model.inputs.smiles = 'CC'; },
    'markup in a label input': (x) => { x.mathematics[1].model.inputs.substance = '<img>'; },
    'unknown relationship type': (x) => { x.mathematics[0].relationshipType = 'numerology'; },
  };
  for (const [name, fn] of Object.entries(bad)) assert.ok(check(mutate(d, fn)).length > 0, name);
  // APP-002 drafts saved before this phase stay valid.
  for (const w of ['ripple', 'kindness']) assert.deepEqual(check(read(`app/examples/word-exploration.generated-${w}.json`)), [], w);
});
