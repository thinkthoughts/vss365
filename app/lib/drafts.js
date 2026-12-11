// Generated research drafts, private to this browser (IndexedDB).
// Entries: { id, word, createdAt, saved, savedAt, document }.
// Unsaved drafts form a recent history (pruned); saved drafts are kept until deleted.

import { openDb, storeBackend, memoryBackend } from './db.js';

export const STORE = 'drafts';
export const HISTORY_LIMIT = 30;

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

/** In-memory store: tests, and browsers that block IndexedDB (drafts last for this session only). */
export function createMemoryDraftStore() {
  return api(memoryBackend());
}

export async function openDraftStore(idb = globalThis.indexedDB) {
  if (!idb) return createMemoryDraftStore();
  try {
    return api(storeBackend(await openDb(idb), STORE));
  } catch {
    return createMemoryDraftStore();
  }
}
