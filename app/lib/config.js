// Application mode: one codebase, two configurations.
//   public    — published research, personal collections, offline reading; no generation API requests.
//   editorial — adds word generation, draft history and publishing preparation.
// UI configuration only: the generation API authorizes every request itself (access codes, limits).
//
// A deployment may provide /app/config.json (not committed), e.g. {"mode": "editorial"}.
// Without it, dev.* hosts and localhost default to editorial; every other host to public.

export const DEFAULTS = Object.freeze({
  mode: 'public',
  researchUrl: '/research.json',
  collectionsUrl: '/collections.json',
  apiBase: '/api',
  canonicalBase: 'https://vss365.now',
});

export function defaultMode(hostname = '') {
  return /^(dev\.|localhost$|127\.0\.0\.1$|\[::1\]$)/.test(hostname) ? 'editorial' : 'public';
}

const URLISH = (v) => typeof v === 'string' && (/^\/[^/]/.test(v) || /^https:\/\/[^\s]+$/.test(v));

/** Merge a deployment override onto defaults; unknown or invalid keys are ignored. */
export function resolveConfig(override, hostname) {
  const out = { ...DEFAULTS, mode: defaultMode(hostname) };
  if (override && typeof override === 'object' && !Array.isArray(override)) {
    if (['public', 'editorial'].includes(override.mode)) out.mode = override.mode;
    for (const k of ['researchUrl', 'collectionsUrl', 'apiBase', 'canonicalBase']) if (URLISH(override[k])) out[k] = override[k].replace(/\/$/, k === 'apiBase' || k === 'canonicalBase' ? '' : '$&');
  }
  out.generation = out.mode === 'editorial';
  return Object.freeze(out);
}

export async function loadConfig({ fetchImpl = fetch, hostname = globalThis.location?.hostname ?? '' } = {}) {
  let override = null;
  try {
    const res = await fetchImpl('/app/config.json', { cache: 'no-cache' });
    if (res.ok) override = await res.json();
  } catch { /* optional file */ }
  return resolveConfig(override, hostname);
}
