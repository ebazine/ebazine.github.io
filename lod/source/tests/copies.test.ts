// The second copy: what counts when the database and the copies differ.
import { newKey, seal, unseal, keyFor } from '../src/lock';
import { beforeEach, expect, it } from 'vitest';
import { demoCase } from '../src/engine/demo';
import { copies, copy, markGone, putCopy, reconcile, renew, settled } from '../src/copies';
let room = 1e6; const m = new Map<string, string>();
const store = new Proxy({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { if (v.length > room) throw new Error('full'); m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }, { ownKeys: () => [...m.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });
Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true });
const x = (id: string, updatedAt: string, more = {}) => ({ id, updatedAt, ...more }), sealed = (v: unknown) => !!(v as { sealed?: boolean }).sealed;
beforeEach(() => { m.clear(); room = 1e6; });

it('the latest change counts, and only what the database has not confirmed is written', () => {
  putCopy(x('a', '2', { n: 'new' }), true); putCopy(x('b', '1'), true); putCopy(x('c', '9'), false); putCopy(x('d', '5'), true); settled(x('d', '4'));
  const r = reconcile([x('a', '1'), x('b', '3')], sealed);
  expect(r.all.map(v => v.id + v.updatedAt).sort()).toEqual(['a2', 'b3', 'd5']); expect(r.write.map(v => v.id)).toEqual(['a', 'd']);
  settled(x('a', '2')); settled(x('d', '5')); expect(reconcile([x('d', '5')], sealed).write).toEqual([]);
});
it('what was deleted stays deleted, and is not brought back by a copy', () => { putCopy(x('a', '1'), true); markGone('a'); expect(reconcile([x('a', '1')], sealed)).toMatchObject({ all: [], remove: ['a'] }); expect(copies()).toEqual([]); });
it('an unencrypted copy never takes the place of the encrypted original', () => { putCopy(x('a', '1'), true); const r = reconcile([x('a', '1', { sealed: true })], sealed); expect(r.write).toEqual([]); expect(sealed(r.all[0])).toBe(true); renew(r.all); expect(copy('a')).toMatchObject({ sealed: true }); });
it('without room, no old copy is left that could pass for the latest', () => { putCopy(x('a', '1'), false); room = 10; expect(putCopy(x('a', '2'), true)).toBe(false); expect(copy('a')).toBeUndefined(); });
it('the copies follow the database, but what is owed is left alone', () => { putCopy(x('old', '1'), false); putCopy(x('mine', '7'), true); renew([x('a', '1'), x('mine', '3')]); expect(copies().map(v => v.id + v.updatedAt).sort()).toEqual(['a1', 'mine7']); });
it('an encrypted copy is small and can be opened again', async () => {
  const c = demoCase(), s = await seal(c, await newKey('a long password', 'TDI')); expect(putCopy(s, true)).toBe(true); expect(m.get('lod-copy:' + c.id)!.length).toBeLessThan(JSON.stringify(c).length * 1.5); expect(m.get('lod-copy:' + c.id)).not.toContain('Tamarind');
  const back = copy(c.id) as unknown as typeof s; expect(await unseal(back, await keyFor(back, 'a long password'))).toEqual(JSON.parse(JSON.stringify(c)));
});
