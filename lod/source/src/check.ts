// Finds out which part of the browser's storage does not answer. It reads, and writes only to a small database of its own, which it deletes again.
export type Answer = 'yes' | 'no' | 'error' | 'skipped';
export interface StorageCheck { fresh: Answer; open: Answer; read: Answer; count: number | null; used: number | null; names: number | null }
const WAIT = 5000;
async function within<T>(job: Promise<T>): Promise<{ a: Answer; v?: T }> {
  let t = 0; try { return await Promise.race([job.then(v => ({ a: 'yes' as const, v })), new Promise<{ a: Answer }>(r => { t = window.setTimeout(() => r({ a: 'no' }), WAIT); })]); } catch { return { a: 'error' }; } finally { clearTimeout(t); }
}
const open = (name: string, store?: string) => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(name, store ? 1 : undefined); if (store) r.onupgradeneeded = () => { r.result.createObjectStore(store); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const ask = <T,>(d: IDBDatabase, store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => new Promise<T>((res, rej) => { const t = d.transaction(store, mode), q = f(t.objectStore(store)); t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error ?? q.error); });
export async function checkStorage(): Promise<StorageCheck> {
  const [fresh, main, used, names] = await Promise.all([
    within((async () => { const n = `lod-check-${Date.now()}`, d = await open(n, 'x'); await ask(d, 'x', 'readwrite', s => s.put(1, 1)); d.close(); indexedDB.deleteDatabase(n); })()),
    (async () => { const o = await within(open('lod')); if (!o.v) return { open: o.a, read: 'skipped' as Answer, count: null }; const r = await within(ask(o.v, 'cases', 'readonly', s => s.count())); o.v.close(); return { open: o.a, read: r.a, count: r.v ?? null }; })(),
    within((async () => (await navigator.storage.estimate()).usage ?? null)()), within((async () => (await indexedDB.databases()).length)()),
  ]);
  return { fresh: fresh.a, ...main, used: used.v ?? null, names: names.v ?? null };
}
/** What the answers mean, and what helps. */
export function verdict(c: StorageCheck): 'well' | 'lod' | 'all' { return c.open === 'yes' && c.read === 'yes' ? 'well' : c.fresh === 'yes' ? 'lod' : 'all'; }
