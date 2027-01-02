// Local-only persistence (IndexedDB in this browser) and the in-memory store.
import { useSyncExternalStore } from 'react';
import { evaluate } from './engine/decide';
import { normalise, now } from './engine/newCase';
import type { Case } from './engine/types';
import { copies, copy, dropCopy, markGone, putCopy, reconcile, renew, settled } from './copies';
import { isSealed, keyFor, newKey, seal, unseal, type Key, type Sealed } from './lock';

const DB = 'lod', STORE = 'cases';
let dbp: Promise<IDBDatabase> | null = null, conn: IDBDatabase | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) { const mine: Promise<IDBDatabase> = dbp = new Promise((res, rej) => {
    const gone = () => { if (dbp === mine) { dbp = null; conn = null; } }; // the next use opens it again
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: 'id' }); };
    r.onsuccess = () => { const d = r.result; if (dbp === mine) conn = d; d.onclose = gone; d.onversionchange = () => { d.close(); gone(); }; res(d); }; r.onerror = () => { gone(); rej(r.error); };
  }); }
  return dbp!;
}
/** Lets go of the storage, so that a page the browser has put to sleep does not keep other tabs waiting. What is under way is finished first. */
function letGo() { conn?.close(); conn = null; dbp = null; }
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(STORE, mode); const q = fn(t.objectStore(STORE)); q.onsuccess = () => { if (mode === 'readonly') res(q.result); }; t.oncomplete = () => res(q.result); t.onerror = t.onabort = () => rej(t.error ?? q.error); });
}

interface State { ready: boolean; /** The storage of the browser has not answered for a while. */ slow: boolean; /** Lod works from the copies, because the storage does not answer. */ reserve: boolean; cases: Record<string, Case>; storageError: string; /** Stored assessments that cannot be opened, as they are. */ broken: { id: string; raw: unknown }[]; /** Assessments with a password, by id. They are in "cases" only while they are open. */ guarded: Record<string, { label: string; updatedAt: string }>; undo: { label: string; prev: Case } | null }
let state: State = { ready: false, slow: false, reserve: false, cases: {}, storageError: '', broken: [], guarded: {}, undo: null };
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
const set = (s: Partial<State>) => { state = { ...state, ...s }; emit(); };
export const useStore = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => state);

/** Brings a stored or saved assessment up to date, and makes sure that Lod can work with it. */
function sound(raw: unknown): Case { const c = normalise(raw as Case); evaluate(c); return c; }
/** The browser's storage can stop answering, most often because another tab holds it. Then Lod says so and keeps trying, instead of waiting without a word. */
const SLOW = 4000;
type Stored = (Case | Sealed)[];
const readAll = () => tx<Stored>('readonly', s => s.getAll() as IDBRequest<Stored>);
const SILENT = 'lod-silent';
const noAnswer = () => { try { return localStorage.getItem(SILENT) === '1'; } catch { return false; } };
const setSilent = (v: boolean) => { try { if (v) localStorage.setItem(SILENT, '1'); else localStorage.removeItem(SILENT); } catch { /* then it waits again next time */ } };
function firstAnswer(): Promise<Stored> {
  return new Promise((res, rej) => {
    const end = () => { clearTimeout(again); if (state.slow) set({ slow: false }); };
    // A new connection helps when the old one is stuck. The first answer counts. The waits get longer, so that the questions do not pile up.
    let again = 0, wait = SLOW; const later = () => { again = window.setTimeout(() => { if (!state.ready) { if (copies().length) void openCopies(); else set({ slow: true }); } dbp = null; conn = null; ask(); wait = Math.min(wait * 2, 60_000); later(); }, wait); };
    const ask = () => { readAll().then(x => { end(); res(x); }, e => { end(); rej(e); }); }; ask(); later();
    // It did not answer last time either, so the copies are opened almost at once.
    if (noAnswer()) setTimeout(openCopies, 600);
  });
}
async function sort(all: Stored) {
  const cases: Record<string, Case> = {}, broken: State['broken'] = [], guarded: State['guarded'] = {};
  // One damaged assessment must not stand in the way of the others.
  for (const raw of all) if (isSealed(raw)) { guarded[raw.id] = guardOf(raw); const k = keys.get(raw.id); if (k) try { cases[raw.id] = waiting.has(raw.id) ? state.cases[raw.id] : { ...sound(await unseal(raw, k)), id: raw.id }; } catch { keys.delete(raw.id); } } else try { cases[raw.id] = waiting.has(raw.id) && state.cases[raw.id] ? state.cases[raw.id] : { ...sound(raw), id: raw.id }; } catch { broken.push({ id: raw.id, raw }); }
  return { cases, broken, guarded };
}
/** Starts from the copies. What the database has is not touched, and comes back when it answers. */
export async function openCopies() { if (state.ready) return; const got = await sort(copies() as Stored); if (!state.ready) { setSilent(true); set({ ready: true, slow: false, reserve: true, ...got }); } }
export async function load() {
  try {
    const { all, write, remove } = reconcile(await firstAnswer(), isSealed), got = await sort(all);
    // There was no room for a copy of these, so they are only in this tab.
    const mine = state.reserve ? Object.values(state.cases).filter(c => !got.cases[c.id] && !got.guarded[c.id]) : [];
    for (const c of mine) got.cases[c.id] = c;
    setSilent(false); set({ ready: true, reserve: false, ...got, ...(state.reserve ? { storageError: '' } : {}) });
    renew([...all, ...mine]);
    for (const c of write) tx('readwrite', s => s.put(c)).then(() => settled(c)).catch(() => undefined);
    for (const id of remove) tx('readwrite', s => s.delete(id)).then(() => dropCopy(id)).catch(() => undefined);
    mine.forEach(c => persist(c.id));
  } catch (e) {
    set({ ready: true, storageError: 'This browser does not allow local storage here (private window?). Work is kept only until the tab closes — export the case to keep it.' });
  }
}
const timers: Record<string, number> = {}, waiting = new Set<string>();
// For an assessment with a password, "sealedNow" holds the encrypted form of the latest change, ready to be stored.
const keys = new Map<string, Key>(), sealedNow = new Map<string, Sealed>(), turn: Record<string, number> = {}, sealing = new Set<Promise<void>>();
const guardOf = (s: { label: string; updatedAt: string }) => ({ label: s.label, updatedAt: s.updatedAt });
/** What may be stored now. An assessment with a password is never given out unencrypted. */
const toStore = (id: string): Case | Sealed | undefined => keys.has(id) ? sealedNow.get(id) : state.guarded[id] ? undefined : state.cases[id];
function sealLater(c: Case, then: (id: string) => void) {
  const k = keys.get(c.id)!, mine = turn[c.id] = (turn[c.id] ?? 0) + 1;
  const job: Promise<void> = seal(c, k).then(s => { if (turn[c.id] === mine && keys.get(c.id) === k) { sealedNow.set(c.id, s); then(c.id); } }).catch(() => set({ storageError: 'Saving failed. Save a copy to a file to keep your work.' })).finally(() => { sealing.delete(job); });
  sealing.add(job);
}
const NO_ROOM = 'Saving failed. Save a copy to a file to keep your work.';
const write = (id: string) => { const c = toStore(id); if (!c) return; waiting.delete(id); const ok = putCopy(c, true); if (state.reserve) { if (!ok) set({ storageError: NO_ROOM }); return; }
  tx('readwrite', s => s.put(c)).then(() => { settled(c); tell(id); }).catch(() => set({ storageError: 'Saving failed. Export the case to keep your work.' })); };
// The same assessment may be open in two tabs. Each tab tells the others what it has saved, so that none works on old answers.
const line = typeof document !== 'undefined' && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('lod') : null;
const tell = (id: string) => line?.postMessage(id);
if (line) line.onmessage = async e => {
  const id = String(e.data);
  try { const raw = await tx<Case | Sealed | undefined>('readonly', s => s.get(id) as IDBRequest<Case | Sealed | undefined>);
    if (isSealed(raw)) {
      const k = keys.get(id); if (k && waiting.has(id)) return;
      const open = k && await unseal(raw, k).then(sound).catch(() => null); if (open && waiting.has(id)) return;
      // The other tab has set or changed the password. This tab then has to ask for it, and must not store what it had.
      if (!open) { keys.delete(id); sealedNow.delete(id); waiting.delete(id); }
      const { [id]: _, ...others } = state.cases; void _; set({ cases: open ? { ...others, [id]: open } : others, guarded: { ...state.guarded, [id]: guardOf(raw) }, undo: state.undo?.prev.id === id ? null : state.undo }); return;
    }
    if (state.guarded[id]) { keys.delete(id); sealedNow.delete(id); waiting.delete(id); const { [id]: _, ...g } = state.guarded; void _; set({ guarded: g }); }
    if (waiting.has(id)) return;
    const { [id]: old, ...rest } = state.cases; if (!raw && !old) return;
    set({ cases: raw ? { ...rest, [id]: sound(raw) } : rest, undo: state.undo?.prev.id === id ? null : state.undo });
  } catch { /* the other tab keeps what it has */ }
};
/** The first change is saved at once. While someone types, the rest is saved every 0.3 seconds. */
function persist(id: string) {
  if (timers[id]) { waiting.add(id); return; }
  write(id); timers[id] = window.setTimeout(() => { delete timers[id]; if (waiting.has(id)) persist(id); }, 300);
}
/** Saves at once what is waiting to be saved, before the browser goes to another page. False when that failed. */
export async function flush(): Promise<boolean> { let late = 0; const ok = await Promise.race([flushAll(), new Promise<boolean>(r => { late = window.setTimeout(() => r(!Object.keys(state.cases).some(id => waiting.has(id))), SLOW); })]); clearTimeout(late); return ok; }
async function flushAll(): Promise<boolean> {
  while (sealing.size) await Promise.all(sealing);
  return (await Promise.all([...waiting].map(async id => { const c = toStore(id); waiting.delete(id); if (!c) return true; const ok = putCopy(c, true); if (state.reserve) return ok; try { await tx('readwrite', s => s.put(c)); settled(c); return true; } catch { return ok; } }))).every(Boolean) && !(state.reserve && state.storageError);
}
// Closing or reloading the page must not lose the last change.
// The browser drops writes that are not under way when the page goes, so nothing here waits for a promise.
function flushNow() { for (const id of waiting) { const c = toStore(id); if (c) putCopy(c, true); } if (state.reserve) { waiting.clear(); return; } if (!conn || !waiting.size) return; try { const t = conn.transaction(STORE, 'readwrite'); for (const id of waiting) { const c = toStore(id); if (c) t.objectStore(STORE).put(c); } t.commit?.(); waiting.clear(); } catch { /* the page is closing */ } }
if (typeof document !== 'undefined') { addEventListener('pagehide', () => { flushNow(); letGo(); }); document.addEventListener('freeze', () => { flushNow(); letGo(); }); addEventListener('pageshow', e => { if (e.persisted) load(); }); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow(); }); }
/** With "like", a new assessment gets the same password as the one it was made from. */
export function putCase(c: Case, like?: string) {
  const k = like ? keys.get(like) : undefined; if (k && !keys.has(c.id)) keys.set(c.id, k);
  const mine = keys.get(c.id); set({ cases: { ...state.cases, [c.id]: c }, ...(mine && { guarded: { ...state.guarded, [c.id]: { label: mine.label, updatedAt: c.updatedAt } } }) });
  if (mine) { waiting.add(c.id); sealLater(c, persist); } else persist(c.id);
}
const stored = async (id: string) => state.reserve ? copy(id) as Case | Sealed | undefined : tx<Case | Sealed | undefined>('readonly', s => s.get(id) as IDBRequest<Case | Sealed | undefined>);
/** Stores one form of an assessment and waits for the answer. */
async function keep(x: Case | Sealed) { if (state.reserve) { if (!putCopy(x, true)) throw new Error('no room'); return; } await tx('readwrite', o => o.put(x)); putCopy(x, false); }
const without = <T,>(r: Record<string, T>, id: string) => { const { [id]: _, ...rest } = r; void _; return rest; };

/** Encrypts an assessment from now on, or changes its password. It counts only when the encrypted form has been stored. */
export async function setPassword(id: string, password: string, label: string): Promise<void> {
  const k = await newKey(password, label.trim()), c = state.cases[id]; if (!c) throw new Error('not open');
  turn[id] = (turn[id] ?? 0) + 1; const s = await seal(c, k);
  // The key counts from here, so that a change made while this is being stored cannot be written unencrypted after it.
  const before = keys.get(id), last = sealedNow.get(id); keys.set(id, k); sealedNow.set(id, s);
  try { await keep(s); } catch (e) { if (before && last) { keys.set(id, before); sealedNow.set(id, last); } else { keys.delete(id); sealedNow.delete(id); } throw e; }
  set({ guarded: { ...state.guarded, [id]: guardOf(s) }, undo: null }); tell(id);
  if (state.cases[id] !== c) putCase(state.cases[id]); // something was changed in the meantime
}
/** True when the password is right. */
export async function checkPassword(id: string, password: string): Promise<boolean> { const s = await stored(id); if (!isSealed(s)) return false; try { await unseal(s, await keyFor(s, password)); return true; } catch { return false; } }
export async function removePassword(id: string): Promise<void> {
  const c = state.cases[id]; if (!c || !keys.has(id)) throw new Error('not open'); await flush();
  await keep(c); keys.delete(id); sealedNow.delete(id); set({ guarded: without(state.guarded, id) }); tell(id); if (state.cases[id] !== c) putCase(state.cases[id]);
}
export async function unlock(id: string, password: string): Promise<void> {
  const s = await stored(id); if (!isSealed(s)) { await load(); return; }
  const k = await keyFor(s, password); let raw: unknown;
  try { raw = await unseal(s, k); } catch { throw new Error('The password is not right. Check capital letters and the keyboard language.'); }
  let c: Case; try { c = { ...sound(raw), id }; } catch { throw new Error('The password is right, but the assessment is damaged.'); }
  keys.set(id, k); set({ cases: { ...state.cases, [id]: c }, guarded: { ...state.guarded, [id]: guardOf(s) } });
}
/** Saves, and then loads the page anew. That takes the keys and the answers out of the memory. */
export async function lockAll() { await flush(); location.reload(); }
export const anyOpen = () => Object.keys(state.guarded).some(id => state.cases[id]);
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
  const { [id]: _, ...rest } = state.cases; void _; waiting.delete(id); keys.delete(id); sealedNow.delete(id);
  set({ cases: rest, guarded: without(state.guarded, id), broken: state.broken.filter(b => b.id !== id) });
  if (state.reserve) { markGone(id); return; }
  markGone(id); await tx('readwrite', s => s.delete(id)).then(() => { dropCopy(id); tell(id); }).catch(() => undefined);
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
