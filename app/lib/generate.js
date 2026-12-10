// Client for the same-origin word-generation API (/api/). A result is shown
// only when the server answered 200 and the document passes the contract
// validator in the browser as well.
import { validateWordExploration } from './contract.js';

export const API_BASE = '/api';
export const CLIENT_TIMEOUT_MS = 90_000;

const FALLBACK = {
  offline: 'You appear to be offline. New drafts need a connection; saved drafts stay readable.',
  timeout: 'The request took too long. Nothing was saved.',
  invalid: 'The server returned a draft that failed validation in this app. Nothing was saved.',
  unavailable: 'The research draft service is unavailable right now.',
  aborted: 'Generation cancelled.',
};

export async function checkHealth({ fetchImpl = fetch } = {}) {
  try {
    const res = await fetchImpl(`${API_BASE}/health`, { cache: 'no-store' });
    if (!res.ok) return { ok: false, generation: 'unavailable', accessRequired: false };
    const h = await res.json();
    return { ok: true, generation: h.generation, accessRequired: !!h.accessRequired, provider: h.provider ?? null };
  } catch {
    return { ok: false, generation: 'unavailable', accessRequired: false, offline: globalThis.navigator?.onLine === false };
  }
}

/**
 * Request a draft. Resolves to { ok: true, requestId, cached, document }
 * or { ok: false, kind, code, message, retryAfter }.
 */
export async function requestDraft(word, { code, fresh = false, signal, fetchImpl = fetch, schema, registry, timeoutMs = CLIENT_TIMEOUT_MS } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort('timeout'), timeoutMs);
  const relay = () => ctrl.abort('cancelled');
  signal?.addEventListener('abort', relay);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (code) headers.Authorization = `Bearer ${code}`;
    let res;
    try {
      res = await fetchImpl(`${API_BASE}/generate`, { method: 'POST', headers, body: JSON.stringify({ word, language: 'en', fresh }), signal: ctrl.signal, cache: 'no-store' });
    } catch {
      if (ctrl.signal.aborted) return fail(ctrl.signal.reason === 'timeout' ? 'timeout' : 'aborted');
      return fail(globalThis.navigator?.onLine === false ? 'offline' : 'unavailable');
    }
    let body = null;
    try { body = await res.json(); } catch { /* non-JSON (e.g. proxy error page) */ }
    if (!res.ok) {
      const err = body?.error;
      return { ok: false, kind: 'http', status: res.status, code: err?.code ?? `http_${res.status}`, message: typeof err?.message === 'string' ? err.message : FALLBACK.unavailable, retryAfter: Number(res.headers.get('Retry-After')) || null };
    }
    const doc = body?.document;
    if (!doc || typeof body.requestId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(body.requestId)) return fail('invalid');
    if (schema) {
      const problems = validateWordExploration(doc, schema, { registry });
      if (problems.length || doc.word !== word) return { ...fail('invalid'), problems };
    }
    return { ok: true, requestId: body.requestId, cached: !!body.cached, document: doc };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', relay);
  }
}

function fail(kind) {
  return { ok: false, kind, code: kind, message: FALLBACK[kind], retryAfter: null };
}
