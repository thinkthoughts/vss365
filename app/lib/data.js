// Loading published research with offline fallbacks and staleness information.
import { RECORDS_URL, normalizeRecords } from './records.js';

export const SNAPSHOT_KEY = 'vss-app-research-snapshot-v1';
export const CACHE_HEADER = 'X-VSS-Cached-At'; // set by the service worker on cache fallback
export const STALE_AFTER_MS = 36 * 3600 * 1000; // a daily publication normally arrives within this

function readSnapshot(storage) {
  try {
    const s = JSON.parse(storage?.getItem(SNAPSHOT_KEY) ?? 'null');
    return s && typeof s.fetchedAt === 'string' && Array.isArray(s.data) ? s : null;
  } catch { return null; }
}

/**
 * Fetch research.json. Sources, in order: network, service-worker cache
 * (reported through CACHE_HEADER), then the app's local snapshot.
 */
export async function loadResearch({ fetchImpl = fetch, storage = globalThis.localStorage, now = () => new Date(), url = RECORDS_URL } = {}) {
  let networkError = null;
  try {
    const res = await fetchImpl(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const { records, rejected } = normalizeRecords(data);
    const cachedAt = res.headers?.get?.(CACHE_HEADER) ?? null;
    if (cachedAt) {
      return { records, rejected, source: 'service-worker-cache', fetchedAt: cachedAt, error: null };
    }
    const fetchedAt = now().toISOString();
    try { storage?.setItem(SNAPSHOT_KEY, JSON.stringify({ fetchedAt, data })); } catch { /* storage full or disabled */ }
    return { records, rejected, source: 'network', fetchedAt, error: null };
  } catch (e) {
    networkError = e;
  }
  const snap = readSnapshot(storage);
  if (snap) {
    try {
      const { records, rejected } = normalizeRecords(snap.data);
      return { records, rejected, source: 'local-snapshot', fetchedAt: snap.fetchedAt, error: String(networkError?.message ?? networkError) };
    } catch { /* snapshot unusable */ }
  }
  return { records: [], rejected: [], source: 'none', fetchedAt: null, error: String(networkError?.message ?? networkError) };
}

/** Describe freshness for the status line. */
export function freshness(result, now = new Date()) {
  if (result.source === 'none') return { level: 'error', stale: true };
  const age = now - new Date(result.fetchedAt);
  const fromCache = result.source !== 'network';
  return { level: fromCache ? 'cached' : 'live', stale: fromCache || age > STALE_AFTER_MS, ageMs: age };
}
