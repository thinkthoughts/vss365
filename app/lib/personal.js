// Reader-created collections of published words and private drafts (IndexedDB).
// Items reference research by id; nothing is copied or published.
import { openDb, storeBackend, memoryBackend } from './db.js';

export const NAME_MAX = 60;
const KINDS = ['published', 'draft'];

export function nameProblem(name) {
  if (typeof name !== 'string' || !name.trim()) return 'Enter a collection name.';
  if (name.trim().length > NAME_MAX) return `Use ${NAME_MAX} characters or fewer.`;
  if (/[\u0000-\u001f\u007f<>]/.test(name)) return 'Use letters, numbers and punctuation only.';
  return null;
}

export function itemProblem(item) {
  if (!item || !KINDS.includes(item.kind)) return 'unknown item kind';
  if (typeof item.ref !== 'string' || !item.ref || item.ref.length > 80) return 'invalid reference';
  if (typeof item.word !== 'string' || !/^[a-z][a-z-]*$/.test(item.word)) return 'invalid word';
  return null;
}

const newId = () => 'c-' + (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36));

function api(backend) {
  const touch = (c, now) => ({ ...c, updatedAt: now.toISOString() });
  return {
    persistent: backend.persistent,
    async list() { return (await backend.all()).sort((a, b) => a.name.localeCompare(b.name)); },
    get: (id) => backend.get(id),
    async create(name, now = new Date()) {
      const p = nameProblem(name); if (p) throw new RangeError(p);
      const c = { id: newId(), name: name.trim(), createdAt: now.toISOString(), updatedAt: now.toISOString(), items: [] };
      await backend.put(c);
      return c;
    },
    async rename(id, name, now = new Date()) {
      const p = nameProblem(name); if (p) throw new RangeError(p);
      const c = await backend.get(id); if (!c) return false;
      await backend.put(touch({ ...c, name: name.trim() }, now));
      return true;
    },
    remove: (id) => backend.remove(id),
    async add(id, item, now = new Date()) {
      const p = itemProblem(item); if (p) throw new RangeError(p);
      const c = await backend.get(id); if (!c) return false;
      if (!c.items.some((x) => x.kind === item.kind && x.ref === item.ref)) c.items.push({ kind: item.kind, ref: item.ref, word: item.word, addedAt: now.toISOString() });
      await backend.put(touch(c, now));
      return true;
    },
    async removeItem(id, kind, ref, now = new Date()) {
      const c = await backend.get(id); if (!c) return false;
      await backend.put(touch({ ...c, items: c.items.filter((x) => !(x.kind === kind && x.ref === ref)) }, now));
      return true;
    },
    async containing(kind, ref) { return (await this.list()).filter((c) => c.items.some((x) => x.kind === kind && x.ref === ref)); },
    /** Import support: insert or merge (item union) a validated collection. */
    async merge(c) {
      const existing = await backend.get(c.id);
      if (!existing) { await backend.put(c); return 'added'; }
      const items = [...existing.items];
      for (const x of c.items) if (!items.some((y) => y.kind === x.kind && y.ref === x.ref)) items.push(x);
      await backend.put({ ...existing, items, updatedAt: [existing.updatedAt, c.updatedAt].sort().at(-1) });
      return 'merged';
    },
  };
}

export function createMemoryCollectionsStore() { return api(memoryBackend()); }

export async function openCollectionsStore(idb = globalThis.indexedDB) {
  if (!idb) return createMemoryCollectionsStore();
  try { return api(storeBackend(await openDb(idb), 'collections')); } catch { return createMemoryCollectionsStore(); }
}
