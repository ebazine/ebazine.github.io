// Local-only persistence (IndexedDB in this browser) and the in-memory store.
import { useSyncExternalStore } from 'react';
import { evaluate } from './engine/decide';
import { normalise, now } from './engine/newCase';
import type { Case } from './engine/types';

const DB = 'lod', STORE = 'cases';
let dbp: Promise<IDBDatabase> | null = null, conn: IDBDatabase | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'id' }); };
    r.onsuccess = () => { conn = r.result; res(r.result); }; r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(STORE, mode); const q = fn(t.objectStore(STORE)); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}

interface State { ready: boolean; cases: Record<string, Case>; storageError: string; /** Stored assessments that cannot be opened, as they are. */ broken: { id: string; raw: unknown }[]; undo: { label: string; prev: Case } | null }
let state: State = { ready: false, cases: {}, storageError: '', broken: [], undo: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
const set = (s: Partial<State>) => { state = { ...state, ...s }; emit(); };
export const useStore = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => state);

/** Brings a stored or saved assessment up to date, and makes sure that Lod can work with it. */
function sound(raw: unknown): Case { const c = normalise(raw as Case); evaluate(c); return c; }
export async function load() {
  try {
    const all = await tx<Case[]>('readonly', s => s.getAll() as IDBRequest<Case[]>), cases: Record<string, Case> = {}, broken: State['broken'] = [];
    // One damaged assessment must not stand in the way of the others.
    for (const raw of all) try { cases[raw.id] = { ...sound(raw), id: raw.id }; } catch { broken.push({ id: raw.id, raw }); }
    set({ ready: true, cases, broken });
  } catch (e) {
    set({ ready: true, storageError: 'This browser does not allow local storage here (private window?). Work is kept only until the tab closes — export the case to keep it.' });
  }
}
const timers: Record<string, number> = {}, waiting = new Set<string>();
const write = (id: string) => { waiting.delete(id); const c = state.cases[id]; if (c) tx('readwrite', s => s.put(c)).then(() => tell(id)).catch(() => set({ storageError: 'Saving failed. Export the case to keep your work.' })); };
// The same assessment may be open in two tabs. Each tab tells the others what it has saved, so that none works on old answers.
const line = typeof document !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lod') : null;
const tell = (id: string) => line?.postMessage(id);
if (line) line.onmessage = async e => {
  const id = String(e.data); if (waiting.has(id)) return;
  try { const raw = await tx<Case | undefined>('readonly', s => s.get(id) as IDBRequest<Case | undefined>); if (waiting.has(id)) return;
    const { [id]: old, ...rest } = state.cases; if (!raw && !old) return;
    set({ cases: raw ? { ...rest, [id]: sound(raw) } : rest, undo: state.undo?.prev.id === id ? null : state.undo });
  } catch { /* the other tab keeps what it has */ }
};
/** The first change is saved at once. While someone types, the rest is saved every 0.3 seconds. */
function persist(id: string) {
  if (timers[id]) { waiting.add(id); return; }
  write(id); timers[id] = window.setTimeout(() => { delete timers[id]; if (waiting.has(id)) persist(id); }, 300);
}
/** Saves at once what is waiting to be saved, before the browser goes to another page. */
export async function flush() { await Promise.all([...waiting].map(id => { waiting.delete(id); const c = state.cases[id]; return c && tx('readwrite', s => s.put(c)); })).catch(() => undefined); }
// Closing or reloading the page must not lose the last change.
// The browser drops writes that are not under way when the page goes, so nothing here waits for a promise.
function flushNow() { if (!conn || !waiting.size) return; try { const t = conn.transaction(STORE, 'readwrite'); for (const id of waiting) if (state.cases[id]) t.objectStore(STORE).put(state.cases[id]); t.commit?.(); waiting.clear(); } catch { /* the page is closing */ } }
if (typeof document !== 'undefined') { addEventListener('pagehide', flushNow); addEventListener('pageshow', e => { if (e.persisted) load(); }); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); }); }
export function putCase(c: Case) { set({ cases: { ...state.cases, [c.id]: c } }); persist(c.id); }
export function updateCase(id: string, fn: (c: Case) => void, logWhat?: string, undoLabel?: string) {
  const cur = state.cases[id]; if (!cur) return;
  if (cur.status === 'final' && !logWhat?.startsWith('Reopened')) return;
  const next = structuredClone(cur);
  fn(next);
  next.updatedAt = now();
  if (logWhat) next.log.push({ at: now(), who: next.engagement.controller, what: logWhat });
  putCase(next);
  // Undo is offered only until the next change, so it can never discard later work.
  set({ undo: undoLabel ? { label: undoLabel, prev: cur } : null });
}
export function undoLast() { const u = state.undo; if (u) { putCase(u.prev); set({ undo: null }); } }
export const clearUndo = () => set({ undo: null });
export async function deleteCase(id: string) {
  const { [id]: _, ...rest } = state.cases; void _; waiting.delete(id);
  set({ cases: rest });
  set({ broken: state.broken.filter(b => b.id !== id) });
  await tx('readwrite', s => s.delete(id)).then(() => tell(id)).catch(() => undefined);
}

// ── Export / import, optionally encrypted with a passphrase (AES-GCM, PBKDF2) ──
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
async function key(pass: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 310000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
function chunkedB64(u: Uint8Array) { let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }
export async function exportCase(c: Case, pass: string): Promise<Blob> {
  const json = JSON.stringify(c);
  if (!pass) return new Blob([JSON.stringify({ lod: 1, encrypted: false, case: c }, null, 1)], { type: 'application/json' });
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(pass, salt), new TextEncoder().encode(json)));
  return new Blob([JSON.stringify({ lod: 1, encrypted: true, kdf: 'PBKDF2-SHA256-310000', cipher: 'AES-256-GCM', salt: b64(salt), iv: b64(iv), data: chunkedB64(data) })], { type: 'application/json' });
}
export async function readFile(text: string, pass: string): Promise<Case> {
  let f; try { f = JSON.parse(text); } catch { f = null; }
  if (f?.lod !== 1) throw new Error('This is not a Lod file.');
  const open = (x: unknown) => { try { return sound(x); } catch { throw new Error('The file is damaged, and Lod cannot open it. Use another copy if you have one.'); } };
  if (!f.encrypted) return open(f.case);
  if (!pass) throw new Error('This file is encrypted. Enter its passphrase.');
  let plainText: string;
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) as BufferSource }, await key(pass, unb64(f.salt)), unb64(f.data) as BufferSource);
    plainText = new TextDecoder().decode(plain);
  } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
  return open(JSON.parse(plainText));
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const fileName = (c: Case) => `${(c.partner.acronym || c.partner.name || 'case').replace(/[^\w-]+/g, '_').slice(0, 40)}_${c.engagement.type || 'case'}_${c.engagement.date || ''}.lod.json`;
