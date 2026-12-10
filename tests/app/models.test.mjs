// Numerical regression, parameter boundary and invalid-specification tests
// for the model registry. Run: node --test tests/app/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRegistry, validateModelSpec, resolveParams, formatOutput } from '../../app/models/registry.js';
import { KERNELS } from '../../app/models/kernels.js';

const root = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const index = read('app/models/specs/index.json');
const specs = index.specs.map((f) => read('app/models/specs/' + f));
const registry = createRegistry(specs);
const research = read('research.json');
const legacyJs = readFileSync(new URL('assets/research.js', root), 'utf8');
const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);
const steps = (min, max, step) => { const out = []; for (let i = 0; min + i * step <= max + 1e-9; i++) out.push(Number((min + i * step).toFixed(10))); return out; };

test('all shipped specifications are valid and registered', () => {
  assert.deepEqual(registry.rejected, []);
  assert.deepEqual(registry.ids().sort(), ['exponential-attenuation', 'geometric-deviation', 'signal-detection']);
});

test('every model key used in research.json resolves through the registry', () => {
  const keys = research.flatMap((r) => (r.math || []).map((m) => m.model)).filter(Boolean);
  assert.ok(keys.length >= 3);
  for (const k of keys) assert.ok(registry.resolve(k), `unresolved model key ${k}`);
});

test('specification correspondence matches the published records', () => {
  for (const spec of specs) {
    for (const c of spec.correspondence) {
      const r = research.find((x) => x.id === c.recordId);
      assert.ok(r, `record ${c.recordId} missing`);
      assert.equal(r.word, c.word);
      assert.equal(new URL(r.url).pathname, c.path);
      const m = r.math.find((x) => x.model === c.legacyModelKey);
      assert.ok(m, `${c.recordId} has no math entry with model ${c.legacyModelKey}`);
      assert.equal(m.title, c.mathTitle);
      assert.equal(m.tex, spec.expression.tex, `${spec.id} expression differs from the published TeX`);
    }
  }
});

test('legacy page formulas are unchanged (registry mirrors them)', () => {
  for (const f of ['Math.exp(-tau)', '2*Math.hypot(5,h)', '100/Math.sqrt(k)', 'Math.sqrt(k).toFixed(2)']) assert.ok(legacyJs.includes(f), `assets/research.js no longer contains ${f}`);
});

test('signal-detection matches σ/√n and the published page output strings at every slider value', () => {
  const spec = registry.get('signal-detection');
  for (const n of steps(1, 100, 1)) {
    const out = registry.compute('signal-detection', { n });
    close(out.relativeNoise, 1 / Math.sqrt(n));
    close(out.snrGain, Math.sqrt(n));
    close(out.standardError, 1 / Math.sqrt(n));
    // Published page: (100/Math.sqrt(k)).toFixed(1) + '%', Math.sqrt(k).toFixed(2) + '×'
    assert.equal(formatOutput(spec.outputs[0], out.relativeNoise), (100 / Math.sqrt(n)).toFixed(1) + '%');
    assert.equal(formatOutput(spec.outputs[1], out.snrGain), Math.sqrt(n).toFixed(2) + '×');
  }
  close(registry.compute('signal-detection', { n: 16, sigma: 2 }).standardError, 0.5);
  close(registry.compute('signal-detection', { n: 1 }).relativeNoise, 1);
  close(registry.compute('signal-detection', { n: 100 }).relativeNoise, 0.1);
});

test('geometric-deviation matches 2√(25+h²) and the published page strings', () => {
  const spec = registry.get('geometric-deviation');
  for (const h of steps(0, 6, 0.1)) {
    const out = registry.compute('geometric-deviation', { h });
    const L = 2 * Math.hypot(5, h);
    close(out.length, 2 * Math.sqrt(25 + h * h), 1e-12);
    assert.ok(out.length >= 10 - 1e-12, 'L(h) ≥ 10');
    assert.equal(formatOutput(spec.outputs[1], out.length), L.toFixed(2) + ' units');
    assert.equal(formatOutput(spec.outputs[2], out.additional), (L - 10).toFixed(2) + ' units');
    assert.equal(formatOutput(spec.outputs[3], out.relativeIncrease), ((L / 10 - 1) * 100).toFixed(2) + '%');
  }
  const flat = registry.compute('geometric-deviation', { h: 0 });
  assert.equal(flat.length, 10); assert.equal(flat.additional, 0); assert.equal(flat.relativeIncrease, 0);
  close(registry.compute('geometric-deviation', { h: 3 }).length, 2 * Math.sqrt(34));
  close(registry.compute('geometric-deviation', { h: 6 }).length, 2 * Math.sqrt(61));
});

test('exponential-attenuation matches e^{-τ} and the published page strings', () => {
  const spec = registry.get('exponential-attenuation');
  for (const tau of steps(0, 5, 0.1)) {
    const out = registry.compute('exponential-attenuation', { tau });
    const T = Math.exp(-tau);
    close(out.transmission, T); close(out.removed, 1 - T); close(out.transmitted, T);
    assert.equal(formatOutput(spec.outputs[0], out.transmission), (100 * T).toFixed(2) + '%');
    assert.equal(formatOutput(spec.outputs[1], out.removed), (100 * (1 - T)).toFixed(2) + '%');
    if (tau > 0) assert.ok(out.transmission < registry.compute('exponential-attenuation', { tau: tau - 0.1 }).transmission, 'strictly decreasing');
  }
  assert.equal(registry.compute('exponential-attenuation', { tau: 0 }).transmission, 1);
  close(registry.compute('exponential-attenuation', { tau: 1 }).transmission, 0.36787944117144233);
  close(registry.compute('exponential-attenuation', { tau: 5 }).transmission, 0.006737946999085467);
  close(registry.compute('exponential-attenuation', { tau: 2, incident: 50 }).transmitted, 50 * Math.exp(-2));
});

test('parameter boundaries: inclusive limits accepted, outside values rejected', () => {
  for (const spec of specs) {
    for (const p of spec.parameters) {
      assert.doesNotThrow(() => registry.compute(spec.id, { [p.id]: p.min }));
      assert.doesNotThrow(() => registry.compute(spec.id, { [p.id]: p.max }));
      const eps = p.integer ? 1 : Math.max(1e-9, p.step / 1000);
      assert.throws(() => registry.compute(spec.id, { [p.id]: p.min - eps }), RangeError);
      assert.throws(() => registry.compute(spec.id, { [p.id]: p.max + eps }), RangeError);
      for (const bad of [NaN, Infinity, -Infinity, '1', null]) assert.throws(() => registry.compute(spec.id, { [p.id]: bad }), RangeError);
    }
  }
  assert.throws(() => registry.compute('signal-detection', { n: 2.5 }), /integer/);
  assert.throws(() => registry.compute('signal-detection', { mystery: 1 }), /unknown parameter/);
  assert.throws(() => registry.compute('no-such-model', {}), /unknown model/);
  assert.deepEqual(resolveParams(registry.get('exponential-attenuation')), { tau: 1, incident: 1 });
});

test('every kernel output is finite across the full declared parameter grid', () => {
  for (const spec of specs) {
    const [p] = spec.parameters.filter((x) => x.interactive);
    for (const v of steps(p.min, p.max, p.step)) {
      for (const [k, val] of Object.entries(registry.compute(spec.id, { [p.id]: v }))) assert.ok(Number.isFinite(val), `${spec.id}.${k} at ${p.id}=${v}`);
    }
  }
});

test('invalid specifications are rejected with reasons', () => {
  const base = specs[2];
  const mutate = (fn) => { const s = structuredClone(base); fn(s); return s; };
  const cases = {
    'unknown kernel': mutate((s) => { s.kernel = 'eval@1'; }),
    'unknown renderer': mutate((s) => { s.renderer = 'custom-html'; }),
    'executable property': mutate((s) => { s.script = 'alert(1)'; }),
    'executable parameter property': mutate((s) => { s.parameters[0].onchange = 'alert(1)'; }),
    'wrong spec version': mutate((s) => { s.specVersion = 'vss.model-spec/0'; }),
    'bad id': mutate((s) => { s.id = 'Bad Id'; }),
    'bad semver': mutate((s) => { s.version = '1.0'; }),
    'default out of range': mutate((s) => { s.parameters[0].default = 9; }),
    'min not below max': mutate((s) => { s.parameters[0].min = 5; }),
    'non-positive step': mutate((s) => { s.parameters[0].step = 0; }),
    'non-finite bound': mutate((s) => { s.parameters[0].max = null; }),
    'duplicate parameter': mutate((s) => { s.parameters[1].id = 'tau'; }),
    'missing kernel parameter': mutate((s) => { s.parameters.pop(); }),
    'output not produced by kernel': mutate((s) => { s.outputs[0].id = 'magic'; }),
    'empty assumptions': mutate((s) => { s.assumptions = []; }),
    'missing limitations': mutate((s) => { delete s.limitations; }),
    'bad claim kind': mutate((s) => { s.claimKind = 'verified'; }),
    'bad correspondence path': mutate((s) => { s.correspondence[0].path = 'javascript:alert(1)'; }),
    'not an object': 'spec',
  };
  for (const [name, spec] of Object.entries(cases)) {
    assert.ok(validateModelSpec(spec).length > 0, `${name} accepted`);
  }
  const reg = createRegistry([base, cases['unknown kernel'], base]);
  assert.equal(reg.ids().length, 1);
  assert.equal(reg.rejected.length, 2);
  assert.match(reg.rejected[1].problems[0], /duplicate/);
});

test('registered specifications are immutable', () => {
  const spec = registry.get('exponential-attenuation');
  assert.throws(() => { spec.parameters[0].max = 100; }, TypeError);
  assert.equal(Object.isFrozen(KERNELS), true);
});
