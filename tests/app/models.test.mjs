// Numerical regression, parameter boundary and invalid-specification tests
// for the model registry. Run: node --test tests/app/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRegistry, validateModelSpec, resolveParams, formatOutput } from '../../assets/models/registry.js';
import { KERNELS } from '../../assets/models/kernels.js';

const root = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
const index = read('assets/models/specs/index.json');
const specs = index.specs.map((f) => read('assets/models/specs/' + f));
const registry = createRegistry(specs);
const research = read('research.json');
const legacyJs = readFileSync(new URL('assets/research.js', root), 'utf8');
const close = (a, b, eps = 1e-12) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} ≉ ${b}`);
const steps = (min, max, step) => { const out = []; for (let i = 0; min + i * step <= max + 1e-9; i++) out.push(Number((min + i * step).toFixed(10))); return out; };

test('all shipped specifications are valid and registered', () => {
  assert.deepEqual(registry.rejected, []);
  assert.deepEqual(registry.ids().sort(), ['acoustic-beats', 'binary-symmetric-channel', 'bragg-reflection', 'claim-support-fraction', 'coating-thickness', 'constant-hazard-survival', 'electric-field-orientation', 'exponential-attenuation', 'exponential-change', 'feedback-correction', 'gaussian-blur', 'gaussian-diffusion', 'geometric-deviation', 'ideal-gas-carbon', 'inverse-square', 'inverse-square-illumination', 'linear-relationship', 'logistic-map-sensitivity',
    'mass-molar-concentration', 'molecular-composition', 'normal-distribution', 'oscillation', 'polynomial-extrapolation', 'ratio-scaling', 'reflection', 'resource-depletion', 'rotation', 'signal-detection', 'sinusoidal-intensity', 'sleep-homeostasis', 'sound-pressure-level', 'surface-roughness', 'temporal-summation', 'thermal-equilibrium', 'unit-conversion', 'wave-interference', 'weighted-ore-grade']);
  // Every kernel has a spec, and every spec file is listed in the index.
  assert.deepEqual(Object.keys(KERNELS).sort(), specs.map((s) => s.kernel).sort());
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

test('website word pages compute through the shared kernels (one implementation)', () => {
  assert.match(legacyJs, /import\("\/assets\/models\/kernels\.js"\)/);
  for (const k of ['signal-detection@1', 'geometric-deviation@1', 'exponential-attenuation@1', 'sinusoidal-intensity@1']) assert.ok(legacyJs.includes(`vssKernels["${k}"]`), k);
  for (const f of ['Math.exp', 'Math.hypot', 'Math.sqrt', 'Math.sin']) assert.ok(!legacyJs.includes(f), `assets/research.js still computes with ${f}`);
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
      const eps = (b) => (p.integer ? 1 : Math.max(1e-9, p.step / 1000, Math.abs(b) * 1e-9));
      assert.throws(() => registry.compute(spec.id, { [p.id]: p.min - eps(p.min) }), RangeError);
      assert.throws(() => registry.compute(spec.id, { [p.id]: p.max + eps(p.max) }), RangeError);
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
    if (!p) continue;
    const grid = (p.max - p.min) / p.step > 2000 ? Array.from({ length: 201 }, (_, i) => p.min + ((p.max - p.min) * i) / 200) : steps(p.min, p.max, p.step);
    for (const v of grid) {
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
    'parameter unknown to kernel': mutate((s) => { s.parameters.push({ ...s.parameters[1], id: 'extra' }); }),
    'plot x not a parameter': mutate((s) => { s.plot = { x: 'nope', y: 'transmission', from: 0, to: 5, samples: 20 }; }),
    'plot y not an output': mutate((s) => { s.plot = { x: 'tau', y: 'nope', from: 0, to: 5, samples: 20 }; }),
    'plot outside parameter range': mutate((s) => { s.plot = { x: 'tau', y: 'transmission', from: 0, to: 50, samples: 20 }; }),
    'plot too many samples': mutate((s) => { s.plot = { x: 'tau', y: 'transmission', from: 0, to: 5, samples: 5000 }; }),
    'plot executable field': mutate((s) => { s.plot = { x: 'tau', y: 'transmission', from: 0, to: 5, samples: 20, fn: 'x=>x' }; }),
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

// ---------- Additional reusable models (RLT-VSS-APP-002A) ----------
const c = (id, params) => registry.compute(id, params);

test('linear-relationship: y = m x + b', () => {
  for (const m of [-5, -1.5, 0, 2.5, 5]) for (const b of [-10, 0, 3]) for (const x of [-10, -2, 0, 7, 10]) close(c('linear-relationship', { m, b, x }).y, m * x + b);
  assert.equal(c('linear-relationship', { m: 0, b: 4, x: 9 }).y, 4);
});

test('exponential-change: growth, decay and the half-life point', () => {
  close(c('exponential-change', { t: 0 }).n, 100);
  close(c('exponential-change', { k: 0.5, t: 2 }).ratio, Math.E);
  close(c('exponential-change', { k: -Math.LN2 / 5, t: 5 }).n, 50, 1e-2); // k rounded within its step is still accepted as a number
  close(c('exponential-change', { k: -0.2, t: 5 }).n, 100 * Math.exp(-1));
  assert.ok(c('exponential-change', { k: 0.3, t: 10 }).n > c('exponential-change', { k: 0.3, t: 5 }).n);
  assert.ok(c('exponential-change', { k: -0.3, t: 10 }).n < c('exponential-change', { k: -0.3, t: 5 }).n);
  close(c('exponential-change', { k: 0, t: 20 }).ratio, 1);
});

test('oscillation: period, phase and amplitude bounds', () => {
  close(c('oscillation', { t: 0 }).x, 1);
  close(c('oscillation', { t: 0.5, frequency: 1 }).x, -1);
  close(c('oscillation', { t: 0.25, frequency: 1 }).x, 0, 1e-12);
  close(c('oscillation', { t: 0, phaseDeg: 90 }).x, 0, 1e-12);
  close(c('oscillation', { frequency: 4 }).period, 0.25);
  close(c('oscillation', { frequency: 2 }).angularFrequency, 4 * Math.PI);
  for (let t = 0; t <= 4; t += 0.05) assert.ok(Math.abs(c('oscillation', { t, amplitude: 3 }).x) <= 3 + 1e-12);
  close(c('oscillation', { t: 1.3, frequency: 2 }).x, c('oscillation', { t: 1.8, frequency: 2 }).x, 1e-9); // periodic with T = 0.5
});

test('normal-distribution: density peak, symmetry and cumulative values', () => {
  close(c('normal-distribution', { x: 0 }).density, 1 / Math.sqrt(2 * Math.PI));
  close(c('normal-distribution', { x: 0 }).cumulative, 0.5, 1e-7);
  close(c('normal-distribution', { x: 1 }).cumulative, 0.8413447460685429, 2e-7);
  close(c('normal-distribution', { x: -1.96 }).cumulative, 0.024997895148220435, 2e-7);
  close(c('normal-distribution', { x: 2, mu: 1, sigma: 2 }).z, 0.5);
  close(c('normal-distribution', { x: 1.5, mu: 0.5 }).density, c('normal-distribution', { x: -0.5, mu: 0.5 }).density);
  // Density integrates to ≈ 1 across the plotted range.
  const pts = registry.sample('normal-distribution', {});
  let area = 0; for (let i = 1; i < pts.length; i++) area += (pts[i][0] - pts[i - 1][0]) * (pts[i][1] + pts[i - 1][1]) / 2;
  close(area, 1, 1e-3);
});

test('reflection: θr = θi and deviation 180° − 2θi', () => {
  for (let a = 0; a <= 89; a++) { const o = c('reflection', { incidenceDeg: a }); assert.equal(o.reflectionDeg, a); assert.equal(o.deviationDeg, 180 - 2 * a); }
  assert.throws(() => c('reflection', { incidenceDeg: 90 }), RangeError);
});

test('inverse-square: doubling distance quarters intensity', () => {
  close(c('inverse-square', { r: 1, power: 4 * Math.PI }).intensity, 1);
  for (const r of [0.5, 1, 2.5, 10]) close(c('inverse-square', { r: 2 * r }).intensity, c('inverse-square', { r }).intensity / 4);
  close(c('inverse-square', { r: 2 }).relativeToUnit, 0.25);
});

test('ratio-scaling: the ratio is invariant under scaling', () => {
  for (const scale of [0.1, 1, 2.5, 10]) {
    const o = c('ratio-scaling', { a: 3, b: 2, scale });
    close(o.scaledA / o.scaledB, 1.5); close(o.ratio, 1.5); close(o.scaledA, 3 * scale);
  }
  assert.throws(() => c('ratio-scaling', { b: 0 }), RangeError); // b must be positive
});

test('rotation: preserves radius; quarter turns map axes', () => {
  const q = c('rotation', { angleDeg: 90, x0: 1, y0: 0 }); close(q.x, 0, 1e-12); close(q.y, 1);
  const h = c('rotation', { angleDeg: 180, x0: 2, y0: 1 }); close(h.x, -2); close(h.y, -1);
  for (let a = -360; a <= 360; a += 15) { const o = c('rotation', { angleDeg: a, x0: 3, y0: -4 }); close(Math.hypot(o.x, o.y), 5); close(o.radius, 5); }
  const full = c('rotation', { angleDeg: 360, x0: 3, y0: -4 }); close(full.x, 3, 1e-12); close(full.y, -4, 1e-12);
});

test('plot sampling uses the kernel and respects held parameters', () => {
  const pts = registry.sample('linear-relationship', { m: 2, b: 1 });
  assert.equal(pts.length, 41);
  assert.deepEqual(pts[0], [-10, -19]); close(pts[40][1], 21);
  assert.deepEqual(registry.sample('reflection', {}), []); // no plot declared
  assert.throws(() => registry.sample('inverse-square', { power: -1 }), RangeError);
});

// ---------- RLT-VSS-APP-003: composition and conversion ----------
import { parseFormula, molarMass, ELEMENTS, toSubscript } from '../../assets/models/chemistry.js';
import { ELEMENT_DATA } from '../../assets/models/data/elements.js';

const formulaCases = read('tests/fixtures/formulas.json');

test('formula parser and molar mass match the shared fixture (also run by the Python suite)', () => {
  for (const c of formulaCases) {
    const r = parseFormula(c.input);
    assert.equal(r.ok, c.ok, c.input);
    if (!c.ok) { assert.equal(r.error, c.error, c.input); assert.ok(r.message); continue; }
    assert.equal(r.formula, c.formula); assert.equal(r.total, c.total);
    const m = molarMass(r).value;
    if (c.molarMass === null) assert.ok(Number.isNaN(m)); else close(m, c.molarMass, 2e-6);
  }
});

test('element data: 118 elements, pinned CIAAW weights, generated module matches the JSON source', () => {
  assert.deepEqual(ELEMENT_DATA, read('assets/models/data/elements.json'));
  assert.equal(ELEMENT_DATA.elements.length, 118);
  assert.equal(ELEMENTS.Og.z, 118);
  assert.equal(ELEMENTS.C.atomicWeight, 12.011);
  assert.equal(ELEMENTS.H.weightText, '1.0080');
  assert.match(ELEMENT_DATA.source.url, /^https:\/\/ciaaw\.org\//);
  assert.equal(Object.values(ELEMENTS).filter((e) => typeof e.atomicWeight === 'number').length, 35);
  assert.equal(toSubscript('C19H28O2'), 'C₁₉H₂₈O₂');
});

test('molecular-composition: testosterone and the other examples', () => {
  const t = registry.computeDetail('molecular-composition', {}, { formula: 'C19H28O2', substance: 'testosterone' });
  assert.equal(t.totalAtoms, 49);
  assert.equal(t.distinctElements, 3);
  assert.deepEqual(t.detail.map((e) => [e.symbol, e.name, e.count]), [['C', 'carbon', 19], ['H', 'hydrogen', 28], ['O', 'oxygen', 2]]);
  close(t.detail.reduce((s, e) => s + e.atomFraction, 0), 1);
  close(t.detail.reduce((s, e) => s + e.massFraction, 0), 1);
  close(t.molarMass, 288.431, 1e-6);
  close(t.molarMassUncertainty, 0.0456, 1e-6);
  for (const [f, atoms, mm] of [['H2O', 3, 18.0150], ['CO2', 3, 44.009], ['O2', 2, 31.998], ['C6H12O6', 24, 180.156], ['C8H10N4O2', 24, 194.194]]) {
    const r = registry.compute('molecular-composition', {}, { formula: f });
    assert.equal(r.totalAtoms, atoms, f); close(r.molarMass, mm, 1e-6);
  }
  assert.ok(Number.isNaN(registry.compute('molecular-composition', {}, { formula: 'UF6' }).molarMass)); // U weight not pinned
  for (const bad of ['(CH3)2CO', 'CH3COOH', 'Xx', 'C0', 'h2o', '', 42]) assert.throws(() => registry.compute('molecular-composition', {}, { formula: bad }), RangeError, String(bad));
  assert.throws(() => registry.compute('molecular-composition', {}, { formula: 'H2O', smiles: 'O' }), /unknown input/);
  assert.throws(() => registry.compute('molecular-composition', {}, { formula: 'H2O', substance: '<b>x</b>' }), RangeError);
});

test('unit-conversion: forward, inverse and formatting to significant figures', () => {
  const spec = registry.get('unit-conversion');
  const o = registry.compute('unit-conversion', { value: 10 });
  close(o.converted, 25.4); close(o.inverse, 10 / 2.54); close(o.inverseFactor, 1 / 2.54);
  assert.equal(formatOutput(spec.outputs[0], o.converted), '25.4');
  assert.equal(formatOutput(spec.outputs[1], o.inverse), '3.937');
  const t = registry.compute('unit-conversion', { value: 500, factor: 0.0347 }, { fromQuantity: 'mass concentration', fromUnit: 'ng/dL', toQuantity: 'molar concentration', toUnit: 'nmol/L', factorSource: 'Illustrative rounded factor.' });
  close(t.converted, 17.35);
  for (const v of [0.5, 3, 1234.5]) close(registry.compute('unit-conversion', { value: registry.compute('unit-conversion', { value: v }).converted }).inverse, v); // round trip
  assert.throws(() => registry.compute('unit-conversion', { factor: 0 }), RangeError);
  assert.equal(formatOutput(spec.outputs[0], NaN), 'unavailable');
});

test('mass-molar-concentration: general c = ρ/M with substance-specific M (testosterone ≈ 0.0347)', () => {
  const spec = registry.get('mass-molar-concentration');
  const M = registry.compute('molecular-composition', {}, { formula: 'C19H28O2' }).molarMass;
  const o = registry.compute('mass-molar-concentration', { massConcentration: 500, molarMass: Number(M.toFixed(2)) });
  close(o.factor, 10 / 288.43); close(o.inverseFactor, 28.843);
  assert.equal(formatOutput(spec.outputs[1], o.factor), '0.0347');
  close(o.molarConcentration, 5000 / 288.43);
  close(registry.compute('mass-molar-concentration', { massConcentration: 0 }).molarConcentration, 0);
  // The same mass concentration of glucose gives a different molar value: M is substance-specific.
  assert.ok(registry.compute('mass-molar-concentration', { massConcentration: 500, molarMass: 180.16 }).molarConcentration > o.molarConcentration);
});

test('input declarations are validated like parameters', () => {
  const base = registry.get('molecular-composition');
  const m = (fn) => { const s = structuredClone(base); fn(s); return s; };
  for (const [name, spec] of Object.entries({
    'bad kind': m((s) => { s.inputs[0].kind = 'javascript'; }),
    'bad default formula': m((s) => { s.inputs[0].default = '(OH)2'; }),
    'bad example': m((s) => { s.inputs[0].examples = ['Zz9']; }),
    'missing kernel input': m((s) => { s.inputs.pop(); }),
    'extra input': m((s) => { s.inputs.push({ id: 'smiles', kind: 'text', label: 'SMILES', default: 'O' }); }),
    'executable field': m((s) => { s.inputs[0].onchange = 'x'; }),
  })) assert.ok(validateModelSpec(spec).length > 0, name);
});

// ---------- #flicker: sinusoidal-intensity (published 2026-12-10) ----------
test('sinusoidal-intensity: I/I0 = 1 + a sin(2πft), period, extremes and complete-cycle mean', () => {
  const spec = registry.get('sinusoidal-intensity');
  assert.equal(registry.resolve('sinusoidal-intensity').id, 'sinusoidal-intensity');
  for (const f of steps(0.5, 8, 0.5)) for (const a of steps(0, 1, 0.05)) {
    const o = registry.compute('sinusoidal-intensity', { frequency: f, depth: a });
    close(o.period, 1 / f); close(o.minRelative, 1 - a); close(o.maxRelative, 1 + a); assert.equal(o.meanRelative, 1);
    // Published page strings (assets/research.js on main at a16cb52).
    assert.equal(formatOutput(spec.outputs[0], o.period), (1 / f).toFixed(3) + ' s');
    assert.equal(formatOutput(spec.outputs[2], o.minRelative), (1 - a).toFixed(2));
    assert.equal(formatOutput(spec.outputs[3], o.maxRelative), (1 + a).toFixed(2));
    // Numerical mean over one complete period equals 1 (midpoint rule).
    const N = 400; let sum = 0;
    for (let i = 0; i < N; i++) sum += registry.computeDetail('sinusoidal-intensity', { frequency: f, depth: a, t: Math.min(2, ((i + 0.5) / N) / f) }).relativeIntensity;
    if (1 / f <= 2) close(sum / N, 1, 1e-9);
  }
  close(registry.computeDetail('sinusoidal-intensity', { frequency: 2, depth: 0.6, t: 0.125 }).relativeIntensity, 1.6); // quarter period of f = 2 Hz
  close(registry.computeDetail('sinusoidal-intensity', { frequency: 2, depth: 0.6, t: 0.375 }).relativeIntensity, 0.4);
  for (let t = 0; t <= 2; t += 0.01) close(registry.computeDetail('sinusoidal-intensity', { frequency: 3, depth: 0, t }).relativeIntensity, 1); // a = 0: constant
  for (let t = 0; t <= 2; t += 0.01) assert.ok(registry.computeDetail('sinusoidal-intensity', { frequency: 8, depth: 1, t }).relativeIntensity >= -1e-12); // nonnegative for a ≤ 1
  for (const bad of [{ frequency: 0.4 }, { frequency: 8.5 }, { depth: -0.05 }, { depth: 1.05 }, { t: 2.5 }]) assert.throws(() => registry.compute('sinusoidal-intensity', bad), RangeError);
  assert.equal(registry.sample('sinusoidal-intensity', {}).length, 241);
});

test('wisp and lacquer parameter grids',()=>{for(const t of steps(1,20,.5))for(const D of steps(.1,2,.1)){const o=registry.compute('gaussian-diffusion',{t,D,x:0});close(o.variance,2*D*t);close(o.sigma*o.sigma,o.variance);close(o.peak*o.sigma*Math.sqrt(2*Math.PI),1);close(o.mass,1)}for(const wet of steps(20,200,5))for(const solids of steps(10,100,5)){const o=registry.compute('coating-thickness',{wet,solids});close(o.dry,wet*solids/100);close(o.dry+o.reduction,wet);close(o.volume,o.dry)}});

test('smudge Gaussian blur parameter grid and resolution threshold',()=>{for(const sigma of steps(.25,2.5,.05))for(const distance of steps(.5,5,.1)){const o=registry.compute('gaussian-blur',{x:0,sigma,distance});close(o.density,2*Math.exp(-(distance**2)/(8*sigma**2))/(sigma*Math.sqrt(2*Math.PI)));close(o.ratio,distance/sigma);close(o.strength,2);assert.equal(o.peaks,distance-2*sigma>1e-10?2:1);close(registry.compute('gaussian-blur',{x:.7,sigma,distance}).density,registry.compute('gaussian-blur',{x:-.7,sigma,distance}).density)}});

test('hush interference grid and exact cancellation',()=>{for(const phaseDeg of steps(0,360,5))for(const ratio of steps(0,1,.05)){const o=registry.compute('wave-interference',{phaseDeg,ratio,cycle:.25});close(o.amplitude**2,1+ratio**2+2*ratio*Math.cos(phaseDeg*Math.PI/180));assert.ok(Math.abs(o.combined)<=o.amplitude+1e-12)}for(const cycle of steps(0,2,.01)){const o=registry.compute('wave-interference',{phaseDeg:180,ratio:1,cycle});assert.equal(o.amplitude,0);assert.equal(o.combined,0)}assert.equal(registry.compute('wave-interference',{phaseDeg:0,ratio:1,cycle:0}).amplitude,2)});

test('chameleon Bragg reflection parameter grid',()=>{for(const spacing of steps(130,240,1))for(const index of steps(1.3,1.6,.01)){const o=registry.compute('bragg-reflection',{spacing,index});close(o.wavelength,2*spacing*index);close(o.frequency*o.wavelength,299792.458);close(o.energy*o.wavelength,1239.841984)}const o=registry.compute('bragg-reflection',{spacing:195,index:1.4});close(o.wavelength,546)});

test('gormless binary channel grid, reversal symmetry and endpoints',()=>{for(const p of steps(0,1,.01)){const o=registry.compute('binary-symmetric-channel',{p}),rev=registry.compute('binary-symmetric-channel',{p:1-p});close(o.entropy,1);close(o.mutual+o.uncertainty,1);close(o.mutual,rev.mutual);close(o.accuracy,Math.max(p,1-p));assert.ok(o.mutual>=-1e-12&&o.mutual<=1+1e-12)}for(const [p,mutual,accuracy] of [[0,1,1],[.5,0,.5],[1,1,1]]){const o=registry.compute('binary-symmetric-channel',{p});assert.equal(o.mutual,mutual);assert.equal(o.accuracy,accuracy)}});

test('extravagant extrapolation: three matching samples, arbitrary next difference and zero parameter',()=>{for(const a of steps(-3,3,.1)){for(const n of [0,1,2]){const o=registry.compute('polynomial-extrapolation',{n,a});assert.equal(o.reference,n);assert.equal(o.alternative,n);assert.ok(o.difference===0)}for(const n of steps(0,4,.1)){const o=registry.compute('polynomial-extrapolation',{n,a});close(o.difference,a*n*(n-1)*(n-2));close(o.alternative-o.reference,o.difference)}close(registry.compute('polynomial-extrapolation',{n:3,a}).difference,6*a);close(registry.compute('polynomial-extrapolation',{n:4,a}).difference,24*a)}for(const n of steps(0,4,.1))assert.equal(registry.compute('polynomial-extrapolation',{n,a:0}).alternative,n)});

test('bonanza ore grade: mass conservation, mixture bounds and endpoints',()=>{for(const p of steps(0,1,.01)){const o=registry.compute('weighted-ore-grade',{p});const highMass=1000*p,lowMass=1000*(1-p);close(o.grade,(100*highMass+lowMass)/1000);close(o.goldMass,(100*highMass+lowMass)/1000);assert.ok(o.grade>=1&&o.grade<=100)}for(const [p,grade] of [[0,1],[.01,1.99],[.5,50.5],[1,100]]){const o=registry.compute('weighted-ore-grade',{p});close(o.grade,grade);close(o.goldMass,grade)}});

test('spiritualized ideal gas: volume, carbon mass ratio and zero endpoint',()=>{for(const percent of steps(0,5,.01)){const o=registry.compute('ideal-gas-carbon',{percent});close(o.volume,10*percent);close(o.co2Mass,.01*percent*44010/(.082057366*298.15));close(o.carbonMass,o.co2Mass*12.011/44.01);assert.ok(o.co2Mass>=o.carbonMass&&o.carbonMass>=0)}const z=registry.compute('ideal-gas-carbon',{percent:0});assert.deepEqual(z,{volume:0,co2Mass:0,carbonMass:0});const four=registry.compute('ideal-gas-carbon',{percent:4});close(four.volume,40);assert.ok(four.co2Mass>71&&four.co2Mass<73)});

test('stingray electric field orientation grid, perpendicular zero and sign reversal',()=>{for(const field of steps(0,10,.1)){for(const angleDeg of steps(0,180,1)){const o=registry.compute('electric-field-orientation',{field,angleDeg}),rev=registry.compute('electric-field-orientation',{field,angleDeg:180-angleDeg});close(o.difference,-field*Math.cos(angleDeg*Math.PI/180));close(o.magnitude,Math.abs(o.difference));close(o.difference,-rev.difference);assert.ok(o.magnitude<=field+1e-12)}assert.equal(registry.compute('electric-field-orientation',{field,angleDeg:90}).difference,0);close(registry.compute('electric-field-orientation',{field,angleDeg:0}).difference,-field);close(registry.compute('electric-field-orientation',{field,angleDeg:180}).difference,field)}});

test('impolite surface roughness: finite sample calculation and reference translation',()=>{for(const deviation of steps(0,5,.1)){for(const meanHeight of steps(0,8,.1)){const o=registry.compute('surface-roughness',{deviation,meanHeight});const h=Array.from({length:8},(_,i)=>meanHeight+(i%2===0?-deviation:deviation));const mean=h.reduce((s,x)=>s+x,0)/h.length;const rms=Math.sqrt(h.reduce((s,x)=>s+(x-mean)**2,0)/h.length);close(o.mean,mean);close(o.rms,rms);close(o.peakToValley,Math.max(...h)-Math.min(...h));assert.equal(o.rms,deviation);assert.equal(o.peakToValley,2*deviation)}}});

test('thoughtless feedback: recurrence, stability boundaries and error magnitudes',()=>{for(const gain of steps(0,2.2,.05)){let x=0;for(const iteration of steps(0,6,1)){const o=registry.compute('feedback-correction',{gain,iteration});close(o.value,x);close(o.signedError,1-x);close(o.errorMagnitude,Math.abs(1-x));close(o.multiplier,1-gain);if(iteration>0){if(gain>0&&gain<2)assert.ok(o.errorMagnitude<1);if(gain>2)assert.ok(o.errorMagnitude>1)}x+=gain*(1-x)}}for(const [gain,iteration,value] of [[0,6,0],[1,0,0],[1,1,1],[2,1,2],[2,2,0]])assert.equal(registry.compute('feedback-correction',{gain,iteration}).value,value)});

test('candlelight photometry: illuminance, source count and inverse-square distance',()=>{for(const candles of steps(1,5,1)){for(const distance of steps(.5,5,.25)){const o=registry.compute('inverse-square-illumination',{distance,candles});close(o.illuminance*distance**2,candles);assert.equal(o.intensity,candles);if(distance<=2.5)close(registry.compute('inverse-square-illumination',{distance:2*distance,candles}).illuminance,o.illuminance/4);close(o.illuminance,candles*registry.compute('inverse-square-illumination',{distance,candles:1}).illuminance)}}assert.equal(registry.compute('inverse-square-illumination',{distance:.5,candles:5}).illuminance,20);assert.equal(registry.compute('inverse-square-illumination',{distance:5,candles:1}).illuminance,.04)});

test('gifted thermal equilibrium: energy balance, bounds and equal capacities',()=>{for(const coldCapacity of steps(25,500,25)){const o=registry.compute('thermal-equilibrium',{coldCapacity});assert.ok(o.temperature>10&&o.temperature<40);assert.ok(o.given>0&&o.received>0);close(o.given,100*(40-o.temperature));close(o.received,coldCapacity*(o.temperature-10));close(o.given,o.received);close((100+coldCapacity)*o.temperature,4000+coldCapacity*10);close(o.given,3000*coldCapacity/(100+coldCapacity))}const equal=registry.compute('thermal-equilibrium',{coldCapacity:100});assert.equal(equal.temperature,25);assert.equal(equal.given,1500);assert.equal(equal.received,1500);assert.equal(registry.compute('thermal-equilibrium',{coldCapacity:25}).temperature,34);assert.equal(registry.compute('thermal-equilibrium',{coldCapacity:500}).temperature,15)});

test('choir acoustic beats: envelope identity, frequency difference and limiting cases',()=>{for(const difference of steps(0,8,.5)){for(const time of steps(0,2,.01)){const o=registry.compute('acoustic-beats',{difference,time});assert.equal(o.secondFrequency,220+difference);assert.equal(o.beatFrequency,difference);assert.ok(o.envelope>=0&&o.envelope<=2);close(o.envelope**2,2+2*Math.cos(2*Math.PI*difference*time));if(difference===0)assert.equal(o.envelope,2)}}for(const [difference,time,expected] of [[1,.5,0],[2,.25,0],[2,.5,2],[4,.5,2],[8,0,2]])close(registry.compute('acoustic-beats',{difference,time}).envelope,expected)});


test('insomniac sleep homeostasis: bounds, monotonicity, continuity and exponential decay',()=>{for(const wakeTau of steps(6,30,1)){let prev=0;const peak=1-.8*Math.exp(-16/wakeTau);for(const time of steps(0,24,.1)){const o=registry.compute('sleep-homeostasis',{wakeTau,time});close(o.transitionPressure,peak);assert.ok(o.pressure>0&&o.pressure<1);if(time<=16){close(1-o.pressure,.8*Math.exp(-time/wakeTau));assert.ok(o.pressure>prev)}else{close(o.pressure/peak,Math.exp(-(time-16)/4));assert.ok(o.pressure<prev)}prev=o.pressure}close(registry.compute('sleep-homeostasis',{wakeTau,time:0}).pressure,.2);close(registry.compute('sleep-homeostasis',{wakeTau,time:16}).pressure,peak);close(registry.compute('sleep-homeostasis',{wakeTau,time:20}).pressure,peak/Math.E);close(registry.compute('sleep-homeostasis',{wakeTau,time:24}).pressure,peak/Math.E**2)}});

test('plunder resource depletion: bounds, absorbing zero, equilibrium and threshold',()=>{for(const growth of steps(.1,1,.05)){for(const harvest of steps(0,30,1)){for(const initial of [0,1,50,80,100]){let prev=initial;for(const time of steps(0,20,.1)){const o=registry.compute('resource-depletion',{growth,harvest,initial,time});close(o.maxHarvest,25*growth);assert.ok(o.stock>=0&&o.stock<=100);if(time===0)close(o.stock,initial);if(prev===0)assert.equal(o.stock,0);if(harvest>25*growth)assert.ok(o.stock<=prev+1e-10);prev=o.stock}}}}close(registry.compute('resource-depletion',{growth:.4,harvest:10,initial:50,time:20}).stock,50);close(registry.compute('resource-depletion',{growth:.4,harvest:0,initial:100,time:20}).stock,100)});

test('drivel claim-support fraction: exhaustive counts, bounds and monotonicity',()=>{for(const supported of steps(1,100,1)){let prev=2;for(const unsupported of steps(0,100,1)){const o=registry.compute('claim-support-fraction',{supported,unsupported});assert.equal(o.total,supported+unsupported);close(o.fraction*o.total,supported);assert.ok(o.fraction>0&&o.fraction<=1&&o.fraction<prev);if(unsupported===0)assert.equal(o.fraction,1);prev=o.fraction}}});
test('mortality constant hazard: complement, monotonicity, median and semigroup',()=>{for(const hazard of steps(.01,.3,.01)){let prev=2;for(const time of steps(0,30,.1)){const o=registry.compute('constant-hazard-survival',{hazard,time});close(o.survival+o.failure,1);close(o.survival,Math.exp(-hazard*time));close(hazard*o.median,Math.LN2);assert.ok(o.survival>0&&o.survival<=1&&o.survival<prev);assert.ok(o.failure>=0&&o.failure<1);if(time===0){assert.equal(o.survival,1);close(o.failure,0)}if(time<=15)close(registry.compute('constant-hazard-survival',{hazard,time:2*time}).survival,o.survival**2);prev=o.survival;}close(Math.exp(-hazard*registry.compute('constant-hazard-survival',{hazard}).median),.5)}});


test('tingle temporal summation: recurrence, geometric-series limit and interval dependence',()=>{for(const interval of steps(.2,5,.1)){let prev=0;for(const pulses of steps(0,30,1)){const o=registry.compute('temporal-summation',{interval,pulses});close(o.limit*(1-Math.exp(-interval)),1);assert.ok(o.response>=0&&o.response<=o.limit+1e-12);if(pulses===0)close(o.response,0);else{close(o.response,1+prev*Math.exp(-interval));assert.ok(o.response>=prev-1e-12);}if(pulses===1)close(o.response,1);if(interval<4.9&&pulses>1)assert.ok(o.response>=registry.compute('temporal-summation',{interval:interval+.1,pulses}).response-1e-12);prev=o.response;}const pts=registry.sample('temporal-summation',{interval});assert.equal(pts.length,31);close(pts[0][1],0);close(pts[30][1],prev);}});


test('mayhem logistic map: bounds, deterministic recurrence, coincident and separating trajectories',()=>{for(const r of steps(2.5,4,.01)){for(const deltaTicks of [0,1,10,100]){let first=.2,second=.2+deltaTicks/10000;for(let iteration=0;iteration<=30;iteration++){const o=registry.compute('logistic-map-sensitivity',{r,deltaTicks,iteration});close(o.first,first);close(o.second,second);close(o.separation,Math.abs(first-second));assert.ok(o.first>=0&&o.first<=1&&o.second>=0&&o.second<=1);if(deltaTicks===0)assert.equal(o.separation,0);first=r*first*(1-first);second=r*second*(1-second)}}}const o=registry.compute('logistic-map-sensitivity',{r:4,deltaTicks:1,iteration:13});close(o.first,.000246261540989,1e-6);assert.ok(o.separation>.7);const bad=structuredClone(registry.get('exponential-attenuation'));bad.renderer='paired-orbit';assert.ok(validateModelSpec(bad).some(x=>x.includes('paired-orbit')));});

test('whisper: positive pressure, nonzero graph domain, doubling and monotonicity', () => {
  const compute = pressure => registry.compute('sound-pressure-level', {pressure}).level;
  close(compute(100), 13.979400086720377);
  close(compute(200), 20);
  close(compute(1000), 33.979400086720375);
  for (const p of steps(100,1000,10)) {
    const level = compute(p);
    assert.ok(level > 10 && level < 35);
    if (p < 1000) assert.ok(compute(p+10) > level);
    if (p <= 500) close(compute(2*p)-level, 6.020599913279624);
  }
  for (const p of [0,20,90,1010]) assert.throws(() => compute(p));
  const bad = structuredClone(registry.get('exponential-attenuation'));
  bad.renderer = 'sound-pressure-level';
  assert.ok(validateModelSpec(bad).some(x=>x.includes('sound-pressure-level')));
});

test('whisper shared renderer: nonzero axes and live marker', async () => {
  const {renderModel} = await import('../../assets/models/render.js');
  class Element {
    constructor(tag) { this.tag=tag; this.children=[]; this.attributes={}; this.dataset={}; this.events={}; this.classList={add(){}}; }
    append(...nodes) { this.children.push(...nodes); }
    setAttribute(k,v) { this.attributes[k]=String(v); }
    removeAttribute(k) { delete this.attributes[k]; }
    addEventListener(k,v) { this.events[k]=v; }
  }
  const old=globalThis.document;
  globalThis.document={createElement:t=>new Element(t),createElementNS:(_,t)=>new Element(t)};
  try {
    const host=new Element('div');
    assert.ok(renderModel(registry,'sound-pressure-level',host));
    const flatten=n=>[n,...n.children.flatMap(flatten)];
    const all=flatten(host), svg=all.find(n=>n.tag==='svg');
    const labels=svg.children.filter(n=>n.tag==='text').map(n=>n.textContent);
    for(const label of ['100','1000','10','35','RMS acoustic pressure (µPa)','Sound pressure level (dB)']) assert.ok(labels.includes(label));
    assert.ok(!labels.includes('0'));
    const marker=svg.children.find(n=>n.tag==='circle');
    const pressure=all.find(n=>n.dataset.param==='pressure');
    const output=all.find(n=>n.dataset.output==='level');
    close(+marker.attributes.cx,44+278/9);
    assert.match(output.textContent,/20\.00 dB/);
    pressure.value='1000';pressure.events.input();
    close(+marker.attributes.cx,322);
    close(+marker.attributes.cy,174-144*(33.979400086720375-10)/25);
    assert.match(output.textContent,/33\.98 dB/);
  } finally { if(old===undefined) delete globalThis.document; else globalThis.document=old; }
});
