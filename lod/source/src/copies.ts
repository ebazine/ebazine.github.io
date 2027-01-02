// A second copy of every assessment in localStorage. IndexedDB can stop answering, and then Lod works from the copies.
// A copy of an assessment with a password is encrypted, as the original is. "Owed" marks what the database has not yet confirmed.
export interface Kept { id: string; updatedAt: string }
const COPY = 'lod-copy:', OWED = 'lod-owed:', GONE = 'gone';
const safe = <T,>(f: () => T, no: T): T => { try { return f(); } catch { return no; } };
const ids = (start: string) => safe(() => Object.keys(localStorage).filter(k => k.startsWith(start)).map(k => k.slice(start.length)), [] as string[]);

// localStorage holds only text, so the bytes of an encrypted assessment are written in base64.
const text = (bytes: Uint8Array) => { let t = ''; for (let i = 0; i < bytes.length; i += 32768) t += String.fromCharCode(...bytes.subarray(i, i + 32768)); return { b64: btoa(t) }; };
const pack = (c: Kept) => JSON.stringify(c, (_, v) => v instanceof ArrayBuffer ? { ...text(new Uint8Array(v)), buffer: true } : ArrayBuffer.isView(v) ? text(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) : v);
const unpack = (_: string, v: unknown) => { const x = v as { b64?: unknown; buffer?: true } | null; if (!x || typeof x !== 'object' || typeof x.b64 !== 'string') return v; const u = Uint8Array.from(atob(x.b64), ch => ch.charCodeAt(0)); return x.buffer ? u.buffer : u; };

export const copy = (id: string): Kept | undefined => safe(() => JSON.parse(localStorage.getItem(COPY + id) ?? 'null', unpack) ?? undefined, undefined);
export const copies = (): Kept[] => ids(COPY).map(copy).filter((x): x is Kept => !!x?.id);
/** False when there is no room. An old copy is then taken away, so that it is never mistaken for the latest. */
export function putCopy(c: Kept, owed: boolean): boolean {
  return safe(() => { localStorage.setItem(COPY + c.id, pack(c)); if (owed) localStorage.setItem(OWED + c.id, c.updatedAt); else localStorage.removeItem(OWED + c.id); return true; }, false) || (dropCopy(c.id), false);
}
export const dropCopy = (id: string) => safe(() => { localStorage.removeItem(COPY + id); localStorage.removeItem(OWED + id); }, undefined);
/** The database has it. A change made since then is still owed. */
export const settled = (c: Kept) => safe(() => { if (localStorage.getItem(OWED + c.id) === c.updatedAt) localStorage.removeItem(OWED + c.id); }, undefined);
/** Deleted while the database did not answer. */
export const markGone = (id: string) => safe(() => { localStorage.removeItem(COPY + id); localStorage.setItem(OWED + id, GONE); }, undefined);

/** Puts what the database has together with what it has missed. The latest change counts; at the same time, the encrypted form does. */
export function reconcile<T extends Kept>(db: T[], sealed: (x: unknown) => boolean): { all: T[]; write: T[]; remove: string[] } {
  const by = new Map(db.map(x => [x.id, x])), write: T[] = [], remove: string[] = [];
  for (const id of ids(OWED)) {
    if (safe(() => localStorage.getItem(OWED + id), null) === GONE) { by.delete(id); remove.push(id); continue; }
    const mine = copy(id) as T | undefined, old = by.get(id); if (!mine) { dropCopy(id); continue; }
    if (!old || mine.updatedAt > old.updatedAt || mine.updatedAt === old.updatedAt && !sealed(old)) { by.set(id, mine); write.push(mine); } else dropCopy(id);
  }
  return { all: [...by.values()], write, remove };
}
/** Makes the copies match the database: new ones for what has none, and none for what is no longer there. */
export function renew(all: Kept[]) {
  const there = new Set(all.map(x => x.id)), owed = new Set(ids(OWED)); // what is owed is newer, perhaps from another tab
  for (const id of ids(COPY)) if (!there.has(id) && !owed.has(id)) dropCopy(id);
  for (const x of all) if (!owed.has(x.id) && safe(() => localStorage.getItem(COPY + x.id), null) !== pack(x)) putCopy(x, false);
}
