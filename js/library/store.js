/* Library persistence in IndexedDB. Everything stays on this device.
   Falls back to memory when IndexedDB is unavailable (some private windows). */
(function (root) {
  'use strict';

  const DB = 'filecraft-library';
  const STORES = ['sources', 'items', 'covers', 'state'];
  const memory = Object.fromEntries(STORES.map((s) => [s, new Map()]));
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      let req;
      try { req = indexedDB.open(DB, 1); } catch (e) { resolve(null); return; }
      req.onupgradeneeded = () => {
        for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) {
          const store = req.result.createObjectStore(s);
          if (s === 'items') store.createIndex('source', 'source');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    });
    return dbPromise;
  }

  async function run(name, mode, fn) {
    const db = await open();
    if (!db) return undefined;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(name, mode);
      const req = fn(tx.objectStore(name));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  }

  async function get(name, key) {
    const v = await run(name, 'readonly', (s) => s.get(key));
    return v === undefined ? memory[name].get(key) : v;
  }
  async function all(name) {
    const db = await open();
    return db ? run(name, 'readonly', (s) => s.getAll()) : Array.from(memory[name].values());
  }
  async function put(name, key, value) {
    if (!(await open())) { memory[name].set(key, value); return; }
    await run(name, 'readwrite', (s) => s.put(value, key));
  }
  async function del(name, key) {
    memory[name].delete(key);
    await run(name, 'readwrite', (s) => s.delete(key));
  }
  async function putItems(items) {
    if (!(await open())) { for (const i of items) memory.items.set(i.id, i); return; }
    await run('items', 'readwrite', (s) => { for (const i of items) s.put(i, i.id); });
  }
  async function removeSource(id) {
    const items = (await all('items')).filter((i) => i.source === id);
    for (const i of items) { memory.items.delete(i.id); memory.covers.delete(i.id); }
    await run('items', 'readwrite', (s) => { for (const i of items) s.delete(i.id); });
    await run('covers', 'readwrite', (s) => { for (const i of items) s.delete(i.id); });
    await del('sources', id);
  }

  root.FileCraftLibStore = { get, all, put, del, putItems, removeSource };
})(window);
