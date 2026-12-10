// Versioned, declarative model registry.
// A specification is JSON data: identifier, expression, parameters, outputs,
// assumptions, limitations and correspondence to published research. It names
// a trusted kernel and a trusted renderer by identifier; it carries no code.

import { KERNELS } from './kernels.js';

export const SPEC_VERSION = 'vss.model-spec/1';
export const RENDERERS = Object.freeze(['signal-noise', 'bent-path', 'attenuation', 'generic']);
export const CLAIM_KINDS = Object.freeze(['convention', 'written-expression', 'proved-relationship', 'physical-record']);

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const SEMVER = /^\d+\.\d+\.\d+$/;
const TOP_KEYS = ['specVersion', 'id', 'version', 'title', 'kernel', 'renderer', 'claimKind', 'expression', 'parameters', 'outputs', 'assumptions', 'limitations', 'correspondence'];
const PARAM_KEYS = ['id', 'symbol', 'label', 'unit', 'integer', 'min', 'max', 'step', 'default', 'interactive'];
const OUTPUT_KEYS = ['id', 'label', 'unit', 'scale', 'digits'];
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
  if (!CLAIM_KINDS.includes(spec.claimKind)) e.push('claimKind must be one of ' + CLAIM_KINDS.join(', '));
  if (!isObj(spec.expression) || !isText(spec.expression.tex) || !isText(spec.expression.plain)) e.push('expression requires tex and plain text');
  else extraKeys(spec.expression, ['tex', 'plain'], 'expression', e);

  const paramIds = new Set();
  if (!Array.isArray(spec.parameters) || spec.parameters.length === 0) e.push('parameters must be a non-empty array');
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

  // Kernel output check: every declared output must be produced by the kernel at defaults.
  if (e.length === 0) {
    const out = KERNELS[spec.kernel](defaults(spec));
    for (const o of spec.outputs) if (!isNum(out[o.id])) e.push(`output "${o.id}" is not produced by kernel ${spec.kernel}`);
    const accepted = new Set(Object.keys(defaults(spec)));
    const needed = KERNEL_PARAMS[spec.kernel] || [];
    for (const n of needed) if (!accepted.has(n)) e.push(`kernel ${spec.kernel} requires parameter "${n}"`);
  }
  return e;
}

const KERNEL_PARAMS = Object.freeze({
  'signal-detection@1': ['sigma', 'n'],
  'geometric-deviation@1': ['halfSpan', 'h'],
  'exponential-attenuation@1': ['tau', 'incident'],
});

function defaults(spec) {
  return Object.fromEntries(spec.parameters.map((p) => [p.id, p.default]));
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
  const text = (value * o.scale).toFixed(o.digits);
  if (o.unit === '%') return text + '%';
  if (o.unit === '×') return text + '×';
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
    compute(id, params) {
      const spec = byId.get(id) ?? byLegacy.get(id);
      if (!spec) throw new RangeError(`unknown model "${id}"`);
      const values = resolveParams(spec, params);
      const raw = KERNELS[spec.kernel](values);
      return Object.fromEntries(spec.outputs.map((o) => [o.id, raw[o.id]]));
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
