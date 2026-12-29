// Everything the player owns lives in this browser's IndexedDB. Nothing is ever sent anywhere.
let dbp;
const open = () => dbp ||= new Promise((ok, no) => {
  const r = indexedDB.open('chord-charts', 1);
  r.onupgradeneeded = () => { for (const s of ['songs', 'files', 'sets', 'kv']) r.result.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
  r.onerror = () => { dbp = null; no(r.error); };
});
async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(stores, mode);
    const req = fn(t);
    t.oncomplete = () => ok(req?.result);
    t.onerror = t.onabort = () => no(t.error || new Error('Storage was interrupted'));
  });
}
export const all = s => tx(s, 'readonly', t => t.objectStore(s).getAll());
export const keys = s => tx(s, 'readonly', t => t.objectStore(s).getAllKeys());
export const get = (s, id) => tx(s, 'readonly', t => t.objectStore(s).get(id));
export const put = (s, v) => tx(s, 'readwrite', t => t.objectStore(s).put(v));
// Writes and deletes that must succeed or fail together: [['put', store, value], ['delete', store, id]]
export const batch = ops => ops.length ? tx([...new Set(ops.map(o => o[1]))], 'readwrite', t => { for (const [op, s, v] of ops) t.objectStore(s)[op](v); }) : Promise.resolve();
