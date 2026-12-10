// Validation for the word-exploration contract (vss.word-exploration/1).
// Structural rules come from the JSON Schema file itself, interpreted by a
// small subset validator; cross-field rules below encode editorial policy.
import { resolveParams, resolveInputs } from '../../assets/models/registry.js';

export const CONTRACT = 'vss.word-exploration/1';

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeMatches = (v, t) => t === typeOf(v) || (t === 'number' && typeof v === 'number' && Number.isFinite(v));

/** Subset of JSON Schema 2020-12 used by the contract schema. */
export function validateAgainstSchema(value, schema, root = schema, path = '$', errors = []) {
  if (schema.$ref) {
    const target = schema.$ref.replace(/^#\//, '').split('/').reduce((o, k) => o?.[k], root);
    if (!target) { errors.push(`${path}: unresolved ${schema.$ref}`); return errors; }
    return validateAgainstSchema(value, target, root, path, errors);
  }
  if (schema.oneOf) {
    const passing = schema.oneOf.filter((s) => validateAgainstSchema(value, s, root, path, []).length === 0).length;
    if (passing !== 1) errors.push(`${path}: must match exactly one allowed form`);
    return errors;
  }
  if ('const' in schema && value !== schema.const) errors.push(`${path}: must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path}: must be one of ${schema.enum.join(', ')}`);
  if (schema.type) {
    const types = [].concat(schema.type);
    if (!types.some((t) => typeMatches(value, t))) { errors.push(`${path}: must be ${types.join(' or ')}`); return errors; }
  }
  if (typeof value === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) errors.push(`${path}: too short`);
    if (schema.maxLength != null && value.length > schema.maxLength) errors.push(`${path}: too long`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${path}: does not match ${schema.pattern}`);
    if (schema.format === 'date-time' && Number.isNaN(Date.parse(value))) errors.push(`${path}: invalid date-time`);
    if (schema.format === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) errors.push(`${path}: invalid date`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems != null && value.length < schema.minItems) errors.push(`${path}: needs at least ${schema.minItems} item(s)`);
    if (schema.items) value.forEach((v, i) => validateAgainstSchema(v, schema.items, root, `${path}[${i}]`, errors));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required || []) if (!(k in value)) errors.push(`${path}: missing ${k}`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) validateAgainstSchema(v, schema.properties[k], root, `${path}.${k}`, errors);
      else if (schema.additionalProperties === false) errors.push(`${path}: unknown property ${k}`);
      else if (typeof schema.additionalProperties === 'object') validateAgainstSchema(v, schema.additionalProperties, root, `${path}.${k}`, errors);
    }
  }
  return errors;
}

/** Editorial rules that cross fields. */
export function policyProblems(doc, { registry = null } = {}) {
  const e = [];
  const pub = doc.publication;
  if (pub.state === 'published' && !(pub.recordId && pub.url)) e.push('published entries require recordId and url');
  if (pub.state === 'unpublished' && (pub.recordId !== null || pub.url !== null)) e.push('unpublished entries carry null recordId and url');
  if (pub.url && pub.url !== `https://vss365.now/research/${doc.word}/`) e.push('publication url must match the word');
  if (pub.state === 'published' && !['in-review', 'approved'].includes(doc.review.status)) e.push('publication requires editorial review (in-review or approved)');
  if (doc.review.status === 'approved' && (doc.review.reviewers.length === 0 || !doc.review.reviewedAt)) e.push('approved review requires reviewers and reviewedAt');
  if (doc.generation.method !== 'human-authored' && (!doc.generation.generator || !doc.generation.generatedAt)) e.push('AI-assisted or AI-generated entries record generator and generatedAt');
  if (doc.generation.method !== 'human-authored') {
    // AI output stays an unverified, unreviewed draft until an editor changes it.
    const refs = [...doc.etymology.references, ...doc.definitions.flatMap((d) => d.references)];
    if (refs.some((r) => r.reviewStatus === 'checked') && doc.review.status === 'draft') e.push('AI draft references can be suggested or retrieved; checked requires an editor');
    if (doc.review.status === 'draft' && doc.mathematics.some((m) => m.verification.status !== 'unverified' || m.claimKind === 'proved-relationship')) e.push('AI draft mathematics must be an unverified written expression');
    if (doc.review.status === 'draft' && doc.observations.length) e.push('AI drafts carry no physical records; use measurements for proposed measurable relationships');
    if (doc.review.status === 'draft' && doc.pronunciation && doc.pronunciation.status !== 'unverified') e.push('AI draft pronunciation must be unverified');
  }
  const allRefs = [...doc.etymology.references, ...doc.definitions.flatMap((d) => d.references), ...(doc.retrievedData || []).map((x) => x.reference), ...doc.observations.flatMap((o) => o.evidence)];
  for (const r of allRefs) if (r.reviewStatus === 'retrieved' && !(r.claim && r.identifier && r.retrievedAt)) e.push('retrieved references must state claim, identifier and retrievedAt');
  for (const x of doc.retrievedData || []) if (x.reference.reviewStatus === 'suggested') e.push('retrieved data must cite a retrieved or checked reference');
  doc.mathematics.forEach((m, i) => {
    const v = m.verification;
    const kinds = new Set(v.evidence.map((x) => x.kind));
    if (v.status === 'formally-verified' && !kinds.has('formal-proof')) e.push(`mathematics[${i}]: formally-verified requires formal-proof evidence`);
    if (v.status === 'numerically-checked' && !kinds.has('numerical-test')) e.push(`mathematics[${i}]: numerically-checked requires numerical-test evidence`);
    if (m.claimKind === 'proved-relationship' && v.status === 'unverified' && m.assumptions.length === 0) e.push(`mathematics[${i}]: an unverified proved-relationship claim must state its assumptions`);
    if (m.model && registry) {
      const spec = registry.get(m.model.id);
      if (!spec) e.push(`mathematics[${i}]: model ${m.model.id} is not in the trusted registry`);
      else {
        if (spec.version !== m.model.version) e.push(`mathematics[${i}]: model ${m.model.id} version ${m.model.version} differs from registry ${spec.version}`);
        try { resolveParams(spec, m.model.parameters); } catch (err) { e.push(`mathematics[${i}]: ${err.message}`); }
        try { resolveInputs(spec, m.model.inputs || {}); } catch (err) { e.push(`mathematics[${i}]: ${err.message}`); }
      }
    }
  });
  return e;
}

/** Full validation: structure first, then policy. Returns a list of problems. */
export function validateWordExploration(doc, schema, options) {
  const structural = validateAgainstSchema(doc, schema);
  if (structural.length) return structural;
  return policyProblems(doc, options);
}
