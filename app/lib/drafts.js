// Generated research drafts, private to this browser (IndexedDB).
// Entries: { id, word, createdAt, saved, savedAt, document }.
// Unsaved drafts form a recent history (pruned); saved drafts are kept until deleted.

export const DB_NAME = 'vss-app';
export const STORE = 'drafts';
export const HISTORY_LIMIT = 30;

function promisify(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function api(backend) {
  const sortNewest = (list) => list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    persistent: backend.persistent,
    async list() { return sortNewest(await backend.all()); },
    get: (id) => backend.get(id),
    async put(entry) {
      if (!entry || typeof entry.id !== 'string' || !entry.document) throw new TypeError('invalid draft entry');
      await backend.put({ saved: false, savedAt: null, ...entry });
      await this.prune();
      return entry.id;
    },
    remove: (id) => backend.remove(id),
    async setSaved(id, saved, now = new Date()) {
      const e = await backend.get(id);
      if (!e) return false;
      await backend.put({ ...e, saved, savedAt: saved ? now.toISOString() : null });
      return true;
    },
    async forWord(word) { return (await this.list()).filter((e) => e.word === word); },
    async prune(limit = HISTORY_LIMIT) {
      const unsaved = (await this.list()).filter((e) => !e.saved);
      for (const e of unsaved.slice(limit)) await backend.remove(e.id);
    },
  };
}

/** In-memory backend: tests, and browsers that block IndexedDB (drafts last for this session only). */
export function createMemoryDraftStore() {
  const m = new Map();
  const clone = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  return api({
    persistent: false,
    all: async () => [...m.values()].map(clone),
    get: async (id) => clone(m.get(id)),
    put: async (e) => { m.set(e.id, clone(e)); },
    remove: async (id) => { m.delete(id); },
  });
}

export async function openDraftStore(idb = globalThis.indexedDB) {
  if (!idb) return createMemoryDraftStore();
  try {
    const open = idb.open(DB_NAME, 1);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }).createIndex('word', 'word');
    };
    const db = await promisify(open);
    const tx = (mode, fn) => {
      const t = db.transaction(STORE, mode);
      const r = fn(t.objectStore(STORE));
      return new Promise((resolve, reject) => {
        t.oncomplete = () => resolve(r?.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error);
      });
    };
    return api({
      persistent: true,
      all: () => tx('readonly', (s) => s.getAll()),
      get: async (id) => (await tx('readonly', (s) => s.get(id))) ?? null,
      put: (e) => tx('readwrite', (s) => s.put(e)),
      remove: (id) => tx('readwrite', (s) => s.delete(id)),
    });
  } catch {
    return createMemoryDraftStore();
  }
}
