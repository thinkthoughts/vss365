// Deterministic chemical-formula handling for the molecular-composition model.
// Accepts a strict subset: element symbols each followed by an optional positive
// integer count, e.g. C19H28O2 (Unicode subscript digits are accepted).
// Anything else (parentheses, hydrates, charges, repeated symbols, unknown
// elements) is rejected with a reason rather than reinterpreted.
import { ELEMENT_DATA } from './data/elements.js';

export const ELEMENTS = Object.freeze(Object.fromEntries(ELEMENT_DATA.elements.map((e) => [e.symbol, Object.freeze(e)])));
export const ATOMIC_WEIGHT_SOURCE = ELEMENT_DATA.source;
const SUBSCRIPTS = '₀₁₂₃₄₅₆₇₈₉';
const MAX_COUNT = 10000;

export function toSubscript(formula) {
  return formula.replace(/\d/g, (d) => SUBSCRIPTS[Number(d)]);
}

/** Parse a formula. Returns {ok:true, formula, elements:[{symbol,name,count}], total} or {ok:false, error, message}. */
export function parseFormula(input) {
  if (typeof input !== 'string') return fail('not_text', 'Enter a chemical formula as text.');
  const text = input.trim().replace(/[₀-₉]/g, (c) => String(SUBSCRIPTS.indexOf(c)));
  if (!text) return fail('empty', 'Enter a chemical formula, for example H2O.');
  if (text.length > 60) return fail('too_long', 'Use a formula of 60 characters or fewer.');
  if (!/^(?:[A-Z][a-z]?\d*)+$/.test(text)) return fail('unsupported_notation', 'Use element symbols followed by counts, e.g. C19H28O2. Parentheses, dots, charges and spaces are outside the supported notation.');
  const elements = [];
  const seen = new Set();
  for (const [, symbol, digits] of text.matchAll(/([A-Z][a-z]?)(\d*)/g)) {
    const el = ELEMENTS[symbol];
    if (!el) return fail('unknown_element', `“${symbol}” is not an element symbol.`);
    if (seen.has(symbol)) return fail('repeated_element', `${symbol} appears more than once; write each element once with its total count.`);
    seen.add(symbol);
    if (digits && /^0/.test(digits)) return fail('invalid_count', `The count for ${symbol} must be a positive whole number without leading zeros.`);
    const count = digits ? Number(digits) : 1;
    if (!(Number.isInteger(count) && count >= 1 && count <= MAX_COUNT)) return fail('invalid_count', `The count for ${symbol} must be between 1 and ${MAX_COUNT}.`);
    elements.push({ symbol, name: el.name, count });
  }
  const total = elements.reduce((s, e) => s + e.count, 0);
  return { ok: true, formula: elements.map((e) => e.symbol + (e.count > 1 ? e.count : '')).join(''), elements, total };
}

/** Molar mass from pinned abridged atomic weights. value is NaN when any element lacks a pinned weight. */
export function molarMass(parsed) {
  let value = 0, uncertainty = 0;
  const missing = [];
  for (const e of parsed.elements) {
    const w = ELEMENTS[e.symbol].atomicWeight;
    if (typeof w !== 'number') { missing.push(e.symbol); continue; }
    value += e.count * w;
    uncertainty += e.count * ELEMENTS[e.symbol].uncertainty; // conservative linear sum
  }
  return missing.length ? { value: NaN, uncertainty: NaN, missing } : { value, uncertainty, missing };
}

function fail(error, message) { return { ok: false, error, message }; }
