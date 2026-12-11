// One IndexedDB database for personal research, private to this browser.
// v1 (APP-002): drafts. v2 (APP-004): + collections. Upgrades keep existing data.
export const DB_NAME = 'vss-app';
export const DB_VERSION = 2;

const promisify = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

export async function openDb(idb = globalThis.indexedDB) {
  const open = idb.open(DB_NAME, DB_VERSION);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts', { keyPath: 'id' }).createIndex('word', 'word');
    if (!db.objectStoreNames.contains('collections')) db.createObjectStore('collections', { keyPath: 'id' });
  };
  return promisify(open);
}

/** Minimal promise API over one object store. */
export function storeBackend(db, name) {
  const tx = (mode, fn) => {
    const t = db.transaction(name, mode);
    const r = fn(t.objectStore(name));
    return new Promise((resolve, reject) => { t.oncomplete = () => resolve(r?.result); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
  };
  return {
    persistent: true,
    all: () => tx('readonly', (s) => s.getAll()),
    get: async (id) => (await tx('readonly', (s) => s.get(id))) ?? null,
    put: (e) => tx('readwrite', (s) => s.put(e)),
    remove: (id) => tx('readwrite', (s) => s.delete(id)),
  };
}

/** In-memory backend with the same API (tests; browsers that block IndexedDB). */
export function memoryBackend() {
  const m = new Map();
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  return {
    persistent: false,
    all: async () => [...m.values()].map(clone),
    get: async (id) => clone(m.get(id)),
    put: async (e) => { m.set(e.id, clone(e)); },
    remove: async (id) => { m.delete(id); },
  };
}
