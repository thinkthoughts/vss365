// Local, account-free saved words. Stores a snapshot of each saved record so a
// saved word remains readable offline even before research.json is cached.

export const SAVED_KEY = 'vss-app-saved-v1';

export function createSavedStore(storage, key = SAVED_KEY) {
  function read() {
    try {
      const raw = storage?.getItem(key);
      if (!raw) return [];
      const data = JSON.parse(raw);
      if (data?.version !== 1 || !Array.isArray(data.items)) return [];
      return data.items.filter((i) => i && typeof i.id === 'string' && i.record && typeof i.record === 'object');
    } catch {
      return [];
    }
  }
  function write(items) {
    try {
      storage?.setItem(key, JSON.stringify({ version: 1, items }));
      return true;
    } catch {
      return false; // quota exceeded or storage unavailable (private mode)
    }
  }
  return {
    list: () => read().sort((a, b) => b.savedAt.localeCompare(a.savedAt)),
    has: (id) => read().some((i) => i.id === id),
    save(record, now = new Date()) {
      const items = read().filter((i) => i.id !== record.id);
      items.push({ id: record.id, word: record.word ?? null, savedAt: now.toISOString(), record: JSON.parse(JSON.stringify(record)) });
      return write(items);
    },
    remove: (id) => write(read().filter((i) => i.id !== id)),
    toggle(record, now) {
      if (this.has(record.id)) { this.remove(record.id); return false; }
      return this.save(record, now) ? true : null;
    },
  };
}
