import { describe, expect, it } from 'vitest';
import { demoCase } from '../src/engine/demo';
import { isSealed, keyFor, newKey, seal, unseal } from '../src/lock';

describe('a password on an assessment', () => {
  it('stores nothing that can be read without it', async () => {
    const c = demoCase(), s = await seal(c, await newKey('correct horse battery', 'Case 7')), seen = new TextDecoder('latin1').decode(s.data) + JSON.stringify({ ...s, data: 0 });
    expect(isSealed(s)).toBe(true); expect(isSealed(c)).toBe(false); for (const x of [c.partner.name, c.partner.acronym, c.findings[0].title, 'correct horse', 'engagement']) if (x) expect(seen).not.toContain(x); expect(s.label).toBe('Case 7');
  });
  it('opens with the right password only, and never the same way twice', async () => {
    const c = demoCase(), k = await newKey('Café correct horse', 'x'), s = await seal(c, k), t = await seal(c, k); expect(await unseal(s, await keyFor(s, 'Cafe\u0301 correct horse'))).toEqual(JSON.parse(JSON.stringify(c)));
    await expect(unseal(s, await keyFor(s, 'café correct horse'))).rejects.toThrow(); expect(t.iv).not.toEqual(s.iv); expect(t.data).not.toEqual(s.data);
  });
  it('notices when the content was changed or put in the place of another', async () => {
    const k = await newKey('correct horse battery', ''), s = await seal(demoCase(), k), bent = { ...s, data: s.data.slice() }; bent.data[50] ^= 1; await expect(unseal(bent, k)).rejects.toThrow(); await expect(unseal({ ...s, id: 'case-other' }, k)).rejects.toThrow();
  });
});
