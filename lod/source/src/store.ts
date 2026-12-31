// Local-only persistence (IndexedDB in this browser) and the in-memory store.
import { useSyncExternalStore } from 'react';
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

interface State { ready: boolean; cases: Record<string, Case>; storageError: string; undo: { label: string; prev: Case } | null }
let state: State = { ready: false, cases: {}, storageError: '', undo: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
const set = (s: Partial<State>) => { state = { ...state, ...s }; emit(); };
export const useStore = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => state);

export async function load() {
  try {
    const all = await tx<Case[]>('readonly', s => s.getAll() as IDBRequest<Case[]>);
    set({ ready: true, cases: Object.fromEntries(all.map(c => [c.id, normalise(c)])) });
  } catch (e) {
    set({ ready: true, storageError: 'This browser does not allow local storage here (private window?). Work is kept only until the tab closes — export the case to keep it.' });
  }
}
const timers: Record<string, number> = {}, waiting = new Set<string>();
const write = (id: string) => { waiting.delete(id); const c = state.cases[id]; if (c) tx('readwrite', s => s.put(c)).catch(() => set({ storageError: 'Saving failed. Export the case to keep your work.' })); };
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
if (typeof document !== 'undefined') { addEventListener('pagehide', flushNow); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); }); }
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
  await tx('readwrite', s => s.delete(id)).catch(() => undefined);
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
  const f = JSON.parse(text);
  if (f?.lod !== 1) throw new Error('This is not a Lod case file.');
  if (!f.encrypted) return normalise(f.case);
  if (!pass) throw new Error('This file is encrypted. Enter its passphrase.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(f.iv) as BufferSource }, await key(pass, unb64(f.salt)), unb64(f.data) as BufferSource);
    return normalise(JSON.parse(new TextDecoder().decode(plain)));
  } catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
}
export function download(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const fileName = (c: Case) => `${(c.partner.acronym || c.partner.name || 'case').replace(/[^\w-]+/g, '_').slice(0, 40)}_${c.engagement.type || 'case'}_${c.engagement.date || ''}.lod.json`;
