// Versioned, declarative model registry.
// A specification is JSON data: identifier, expression, parameters, outputs,
// assumptions, limitations and correspondence to published research. It names
// a trusted kernel and a trusted renderer by identifier; it carries no code.

import { KERNELS } from './kernels.js';
import { parseFormula } from './chemistry.js';

export const SPEC_VERSION = 'vss.model-spec/1';
export const RENDERERS = Object.freeze(['signal-noise', 'bent-path', 'attenuation', 'plot', 'reflection', 'rotation', 'composition', 'conversion', 'sinusoid', 'paired-orbit', 'sound-pressure-level', 'generic']);
export const INPUT_KINDS = Object.freeze(['chemical-formula', 'label', 'text']);
export const CLAIM_KINDS = Object.freeze(['convention', 'written-expression', 'proved-relationship', 'physical-record']);

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const TOP_KEYS = ['specVersion', 'id', 'version', 'title', 'kernel', 'renderer', 'claimKind', 'expression', 'parameters', 'outputs', 'plot', 'inputs', 'assumptions', 'limitations', 'correspondence'];
const INPUT_KEYS = ['id', 'kind', 'label', 'default', 'maxLength', 'examples'];
const PLOT_KEYS = ['x', 'y', 'from', 'to', 'samples'];
const PARAM_KEYS = ['id', 'symbol', 'label', 'unit', 'integer', 'min', 'max', 'step', 'default', 'interactive', 'control'];
const OUTPUT_KEYS = ['id', 'label', 'unit', 'scale', 'digits', 'significant'];
const CORR_KEYS = ['recordId', 'word', 'path', 'mathTitle', 'legacyModelKey'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function extraKeys(obj, allowed, where, errors) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) errors.push(`${where}: unknown property "${k}"`);
}

/** Returns a list of problems; an empty list means the specification is valid. */
export function validateModelSpec(spec) {
  const e = [];
  if (!isObj(spec)) return ['specification must be an object'];
  extraKeys(spec, TOP_KEYS, 'spec', e);
  if (spec.specVersion !== SPEC_VERSION) e.push(`specVersion must be "${SPEC_VERSION}"`);
  if (!(typeof spec.id === 'string' && ID.test(spec.id))) e.push('id must be a lowercase kebab-case identifier');
  if (!(typeof spec.version === 'string' && SEMVER.test(spec.version))) e.push('version must be semantic (x.y.z)');
  if (!isText(spec.title)) e.push('title required');
  if (!Object.hasOwn(KERNELS, spec.kernel)) e.push(`kernel "${spec.kernel}" is not a trusted kernel`);
  if (!RENDERERS.includes(spec.renderer)) e.push(`renderer "${spec.renderer}" is not a trusted renderer`);
  if (spec.renderer === 'paired-orbit' && spec.kernel !== 'logistic-map-sensitivity@1') e.push('paired-orbit requires the logistic-map-sensitivity kernel');
  if (spec.renderer === 'sound-pressure-level' && spec.kernel !== 'sound-pressure-level@1') e.push('sound-pressure-level renderer requires the sound-pressure-level kernel');
  if (spec.renderer === 'sound-pressure-level' && (!Array.isArray(spec.parameters) || !spec.parameters.some(p => p?.id === 'pressure' && p.min === 100 && p.max === 1000))) e.push('sound-pressure-level renderer requires pressure bounds 100–1000 µPa');
  if (!CLAIM_KINDS.includes(spec.claimKind)) e.push('claimKind must be one of ' + CLAIM_KINDS.join(', '));
  if (!isObj(spec.expression) || !isText(spec.expression.tex) || !isText(spec.expression.plain)) e.push('expression requires tex and plain text');
  else extraKeys(spec.expression, ['tex', 'plain'], 'expression', e);

  const paramIds = new Set();
  const hasInputs = Array.isArray(spec.inputs) && spec.inputs.length > 0;
  if (!Array.isArray(spec.parameters) || (spec.parameters.length === 0 && !hasInputs)) e.push('parameters must be an array (non-empty unless inputs are declared)');
  else spec.parameters.forEach((p, i) => {
    const w = `parameters[${i}]`;
    if (!isObj(p)) { e.push(`${w} must be an object`); return; }
    extraKeys(p, PARAM_KEYS, w, e);
    if (!(typeof p.id === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(p.id))) e.push(`${w}.id invalid`);
    else if (paramIds.has(p.id)) e.push(`${w}.id duplicated`);
    else paramIds.add(p.id);
    if (!isText(p.symbol) || !isText(p.label)) e.push(`${w} requires symbol and label`);
    if (!(p.unit === null || isText(p.unit))) e.push(`${w}.unit must be text or null (dimensionless)`);
    if (typeof p.integer !== 'boolean' || typeof p.interactive !== 'boolean') e.push(`${w} requires boolean integer and interactive`);
    if (p.control !== undefined && !['range', 'number'].includes(p.control)) e.push(`${w}.control must be range or number`);
    if (![p.min, p.max, p.step, p.default].every(isNum)) e.push(`${w} requires finite min, max, step and default`);
    else {
      if (!(p.min < p.max)) e.push(`${w}: min must be less than max`);
      if (!(p.step > 0)) e.push(`${w}: step must be positive`);
      if (p.default < p.min || p.default > p.max) e.push(`${w}: default outside [min, max]`);
      if (p.integer && ![p.min, p.max, p.default, p.step].every(Number.isInteger)) e.push(`${w}: integer parameter requires integer bounds, step and default`);
    }
  });

  const outIds = new Set();
  if (!Array.isArray(spec.outputs) || spec.outputs.length === 0) e.push('outputs must be a non-empty array');
  else spec.outputs.forEach((o, i) => {
    const w = `outputs[${i}]`;
    if (!isObj(o)) { e.push(`${w} must be an object`); return; }
    extraKeys(o, OUTPUT_KEYS, w, e);
    if (typeof o.id !== 'string' || outIds.has(o.id)) e.push(`${w}.id invalid or duplicated`);
    outIds.add(o.id);
    if (!isText(o.label)) e.push(`${w}.label required`);
    if (!(o.unit === null || isText(o.unit))) e.push(`${w}.unit must be text or null`);
    if (!isNum(o.scale) || !(Number.isInteger(o.digits) && o.digits >= 0 && o.digits <= 10)) e.push(`${w} requires numeric scale and digits 0–10`);
    if (o.significant !== undefined && !(Number.isInteger(o.significant) && o.significant >= 1 && o.significant <= 12)) e.push(`${w}.significant must be 1–12`);
  });

  for (const k of ['assumptions', 'limitations']) {
    if (!Array.isArray(spec[k]) || spec[k].length === 0 || !spec[k].every(isText)) e.push(`${k} must be a non-empty array of text`);
  }
  if (!Array.isArray(spec.correspondence)) e.push('correspondence must be an array');
  else spec.correspondence.forEach((c, i) => {
    const w = `correspondence[${i}]`;
    if (!isObj(c)) { e.push(`${w} must be an object`); return; }
    extraKeys(c, CORR_KEYS, w, e);
    if (!isText(c.recordId) || !isText(c.word) || !(typeof c.path === 'string' && /^\/research\/[a-z][a-z-]*\/$/.test(c.path))) e.push(`${w} requires recordId, word and /research/<word>/ path`);
    if (c.legacyModelKey !== undefined && !(typeof c.legacyModelKey === 'string' && ID.test(c.legacyModelKey))) e.push(`${w}.legacyModelKey invalid`);
  });

  if (spec.inputs !== undefined) {
    if (!Array.isArray(spec.inputs)) e.push('inputs must be an array');
    else spec.inputs.forEach((x, i) => {
      const w = `inputs[${i}]`;
      if (!isObj(x)) { e.push(`${w} must be an object`); return; }
      extraKeys(x, INPUT_KEYS, w, e);
      if (!(typeof x.id === 'string' && /^[A-Za-z][A-Za-z0-9]*$/.test(x.id))) e.push(`${w}.id invalid`);
      if (!INPUT_KINDS.includes(x.kind)) e.push(`${w}.kind must be one of ${INPUT_KINDS.join(', ')}`);
      if (!isText(x.label)) e.push(`${w}.label required`);
      if (x.examples !== undefined && !(Array.isArray(x.examples) && x.examples.every(isText))) e.push(`${w}.examples must be text`);
      if (x.maxLength !== undefined && !(Number.isInteger(x.maxLength) && x.maxLength >= 1 && x.maxLength <= 200)) e.push(`${w}.maxLength must be 1–200`);
      if (INPUT_KINDS.includes(x.kind) && inputProblem(x, x.default)) e.push(`${w}.default: ${inputProblem(x, x.default)}`);
      for (const ex of x.examples || []) if (inputProblem(x, ex)) e.push(`${w}.examples: ${inputProblem(x, ex)}`);
    });
  }

  if (spec.plot !== undefined) {
    const pl = spec.plot;
    if (!isObj(pl)) e.push('plot must be an object');
    else {
      extraKeys(pl, PLOT_KEYS, 'plot', e);
      const px = Array.isArray(spec.parameters) ? spec.parameters.find((p) => p.id === pl.x) : null;
      if (!px) e.push('plot.x must name a parameter');
      if (!Array.isArray(spec.outputs) || !spec.outputs.some((o) => o.id === pl.y)) e.push('plot.y must name an output');
      if (![pl.from, pl.to].every(isNum) || !(pl.from < pl.to)) e.push('plot requires finite from < to');
      else if (px && (pl.from < px.min || pl.to > px.max)) e.push('plot range must lie within the x parameter range');
      if (!(Number.isInteger(pl.samples) && pl.samples >= 10 && pl.samples <= 400)) e.push('plot.samples must be an integer 10–400');
    }
  }

  // Kernel contract: parameters match the kernel exactly; outputs are produced by it.
  if (e.length === 0) {
    const k = KERNELS[spec.kernel];
    const ids = spec.parameters.map((p) => p.id);
    for (const n of k.params) if (!ids.includes(n)) e.push(`kernel ${spec.kernel} requires parameter "${n}"`);
    for (const n of ids) if (!k.params.includes(n)) e.push(`kernel ${spec.kernel} has no parameter "${n}"`);
    const inIds = (spec.inputs || []).map((x) => x.id);
    for (const n of k.inputs) if (!inIds.includes(n)) e.push(`kernel ${spec.kernel} requires input "${n}"`);
    for (const n of inIds) if (!k.inputs.includes(n)) e.push(`kernel ${spec.kernel} has no input "${n}"`);
    if (e.length === 0) {
      const out = k.compute(defaults(spec), resolveInputs(spec).parsed);
      for (const o of spec.outputs) if (!k.outputs.includes(o.id) || !isNum(out[o.id])) e.push(`output "${o.id}" is not produced by kernel ${spec.kernel}`);
    }
  }
  return e;
}

function defaults(spec) {
  return Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
}

/** Reason a text input value is unacceptable, or null. */
export function inputProblem(def, value) {
  if (typeof value !== 'string') return 'must be text';
  if (/[\u0000-\u001f\u007f<>]/.test(value)) return 'contains disallowed characters';
  if (def.kind === 'chemical-formula') { const f = parseFormula(value); return f.ok ? null : f.message; }
  const max = def.maxLength ?? (def.kind === 'label' ? 60 : 200);
  if (!value.trim()) return 'must not be empty';
  if (value.length > max) return `must be ${max} characters or fewer`;
  return null;
}

/** Fill input defaults and validate. Returns { values, parsed } (formulas parsed). Throws RangeError. */
export function resolveInputs(spec, given = {}) {
  const defs = spec.inputs || [];
  for (const k of Object.keys(given || {})) if (!defs.some((d) => d.id === k)) throw new RangeError(`unknown input "${k}" for ${spec.id}`);
  const values = {}, parsed = {};
  for (const d of defs) {
    const v = given && Object.hasOwn(given, d.id) ? given[d.id] : d.default;
    const problem = inputProblem(d, v);
    if (problem) throw new RangeError(`${spec.id}.${d.id}: ${problem}`);
    values[d.id] = d.kind === 'chemical-formula' ? v : v.trim();
    parsed[d.id] = d.kind === 'chemical-formula' ? parseFormula(v) : v.trim();
  }
  return { values, parsed };
}

/** Fill defaults and check every value against the declared ranges. Throws RangeError. */
export function resolveParams(spec, given = {}) {
  const out = {};
  for (const k of Object.keys(given)) {
    if (!spec.parameters.some((p) => p.id === k)) throw new RangeError(`unknown parameter "${k}" for ${spec.id}`);
  }
  for (const p of spec.parameters) {
    const v = Object.hasOwn(given, p.id) ? given[p.id] : p.default;
    if (!isNum(v)) throw new RangeError(`${spec.id}.${p.id} must be a finite number`);
    if (v < p.min || v > p.max) throw new RangeError(`${spec.id}.${p.id}=${v} outside [${p.min}, ${p.max}]`);
    if (p.integer && !Number.isInteger(v)) throw new RangeError(`${spec.id}.${p.id} must be an integer`);
    out[p.id] = v;
  }
  return out;
}

export function formatOutput(o, value) {
  if (!Number.isFinite(value)) return 'unavailable';
  const v = value * o.scale;
  const text = o.significant ? Number(v.toPrecision(o.significant)).toString() : v.toFixed(o.digits);
  if (['%', '×', '°'].includes(o.unit)) return text + o.unit;
  return o.unit ? `${text} ${o.unit}` : text;
}

/** Build a registry from specification objects. Invalid specs are reported, never registered. */
export function createRegistry(specs) {
  const byId = new Map();
  const byLegacy = new Map();
  const rejected = [];
  for (const spec of specs) {
    const problems = validateModelSpec(spec);
    if (problems.length) { rejected.push({ id: spec?.id ?? null, problems }); continue; }
    if (byId.has(spec.id)) { rejected.push({ id: spec.id, problems: ['duplicate model id'] }); continue; }
    const frozen = deepFreeze(structuredClone(spec));
    byId.set(spec.id, frozen);
    for (const c of frozen.correspondence) if (c.legacyModelKey) byLegacy.set(c.legacyModelKey, frozen);
  }
  return {
    rejected,
    ids: () => [...byId.keys()],
    get: (id) => byId.get(id) ?? null,
    /** Resolve a model key used in research.json ("optical-depth") or a registry id. */
    resolve: (key) => byId.get(key) ?? byLegacy.get(key) ?? null,
    compute(id, params, inputs) {
      const raw = this.computeDetail(id, params, inputs);
      const spec = byId.get(id) ?? byLegacy.get(id);
      return Object.fromEntries(spec.outputs.map((o) => [o.id, raw[o.id]]));
    },
    /** Full kernel result, including structured detail used by trusted renderers. */
    computeDetail(id, params, inputs) {
      const spec = byId.get(id) ?? byLegacy.get(id);
      if (!spec) throw new RangeError(`unknown model "${id}"`);
      const values = resolveParams(spec, params);
      return KERNELS[spec.kernel].compute(values, resolveInputs(spec, inputs).parsed);
    },
    /** Sample the declared plot: [[x, y], ...] with other parameters held at `params`. */
    sample(id, params = {}) {
      const spec = byId.get(id) ?? byLegacy.get(id);
      if (!spec?.plot) return [];
      const base = resolveParams(spec, params);
      const ins = resolveInputs(spec).parsed;
      const { x, y, from, to, samples } = spec.plot;
      const pts = [];
      for (let i = 0; i < samples; i++) {
        const xv = from + ((to - from) * i) / (samples - 1);
        const v = KERNELS[spec.kernel].compute({ ...base, [x]: xv }, ins)[y];
        if (Number.isFinite(v)) pts.push([xv, v]);
      }
      return pts;
    },
  };
}

function deepFreeze(o) {
  if (o && typeof o === 'object') { Object.values(o).forEach(deepFreeze); Object.freeze(o); }
  return o;
}

/** Browser loader: reads the spec index relative to this module. */
export async function loadRegistry(base = new URL('./specs/', import.meta.url)) {
  const index = await (await fetch(new URL('index.json', base))).json();
  const specs = await Promise.all(index.specs.map(async (f) => (await fetch(new URL(f, base))).json()));
  return createRegistry(specs);
}
