// The pages' own small store, kept apart from the page so that a test can run it.

/**
 * What the pages keep between visits, on top of the browser's storage. A value the browser will not take (the storage
 * is full, or blocked) is held in memory for as long as the page is open, and only that value: everything that was
 * stored before stays readable, so a list too large to keep does not take the settings, the links or the demo space
 * with it. The copy of that value from an earlier visit is removed, so that a reload cannot bring back an older list
 * as if it were the current one.
 * @param {Storage|null} disk  the browser's storage, or null where there is none
 */
export function makeStore(disk, ns) {
  const memory = new Map();
  return {
    /** False where the browser keeps nothing at all (storage is blocked). */
    persistent: () => !!disk,
    /** The names of the values that are only in memory, because the browser would not take them. */
    unsaved: () => [...memory.keys()],
    get(key, fallback) {
      try {
        const raw = memory.has(key) ? memory.get(key) : disk ? disk.getItem(ns + key) : null;
        return raw == null ? fallback : JSON.parse(raw);
      } catch { return fallback; }
    },
    /** @returns {boolean} true when the value will still be there after the page is closed */
    set(key, value) {
      const raw = JSON.stringify(value);
      try {
        if (!disk) throw new Error('no storage');
        disk.setItem(ns + key, raw);
        memory.delete(key);
        return true;
      } catch {
        memory.set(key, raw);
        try { disk?.removeItem(ns + key); } catch { /* nothing to remove */ }
        return false;
      }
    },
    remove(key) {
      memory.delete(key);
      try { disk?.removeItem(ns + key); } catch { /* nothing to remove */ }
    },
    clearAll() {
      memory.clear();
      try { Object.keys(disk ?? {}).filter((k) => k.startsWith(ns)).forEach((k) => disk.removeItem(k)); } catch { /* nothing to clear */ }
    },
  };
}
