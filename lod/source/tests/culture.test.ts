import { describe, expect, it } from 'vitest';
import { CULTURE, emptyRating } from '../src/engine/assess';
import { evaluate } from '../src/engine/decide';
import { DEEP } from '../src/engine/deep';
import { demoCase } from '../src/engine/demo';
import { followOn } from '../src/engine/followOn';
import { CONTROLS } from '../src/engine/library';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';
import { controlPages, decode, encode, formPages } from '../src/form/layout';
import type { Case } from '../src/engine/types';

const ids = CONTROLS.filter(c => c.domain === CULTURE).map(c => c.id), scope = (c: Case) => evaluate(c).states.filter(s => s.inScope && s.ctrl.domain === CULTURE).length;
const rate = (c: Case, list: string[], n: number) => { for (const id of list) { c.ratings[id] = { ...emptyRating(), ...c.ratings[id], design: n, oe: n, evidence: 'verified', refs: [{ doc: 'D01', location: 'p. 1' }], observation: 'Seen', why: 'Seen' }; delete c.ratings[id].parts; } };
const area = (c: Case) => evaluate(c).domains.find(d => d.code === CULTURE)!;

describe('working culture and leadership', () => {
  it('has one sub-topic for each control, and is only good practice', () => {
    expect(ids).toHaveLength(9); expect(DEEP.filter(a => a.domain === CULTURE).map(a => a.home[0])).toEqual(ids);
    for (const c of CONTROLS.filter(c => c.domain === CULTURE)) expect([c.tier, c.authority, c.levels.length, c.parts!.some(p => p.must)]).toEqual(['standard', 'Good practice', 5, true]);
  });
  it('is asked in a new full appraisal, and elsewhere only when chosen', () => {
    for (const [type, n] of [['full', 9], ['amendment', 0], ['followup', 0], ['spot', 0]] as const) { const c = newCase({ type }); expect([type, scope(c)]).toEqual([type, n]); c.engagement.modules.culture = 'yes'; expect([type, scope(c)]).toEqual([type, type === 'spot' ? 0 : 9]); c.engagement.modules.culture = 'no'; expect(scope(c)).toBe(0); }
  });
  it('leaves assessments made before it alone, and comes with the next one', async () => {
    const c = newCase({ type: 'full' }); delete c.engagement.modules.culture; const back = normalise(JSON.parse(JSON.stringify(c)));
    expect('culture' in back.engagement.modules).toBe(false); expect(await fingerprint(back)).toBe(await fingerprint(c)); expect(scope(back)).toBe(0); expect(evaluate(back).domains).toHaveLength(14);
    expect(followOn(back, evaluate(back)).engagement.modules.culture).toBe('full');
  });
  it('must be finished, but weak ratings do not change the recommendation', () => {
    const c = demoCase(), others = (n: number) => { rate(c, ids, n); const e = evaluate(c); return [e.verdict, e.overall, e.reasons]; };
    const good = others(4); expect(area(c).conclusion).toBe('adequate'); for (const id of ids.slice(0, 8)) c.exceptions['culture:harm'] = { disposition: 'accepted', note: `Seen ${id}`, findingId: '' };
    expect(others(1)).toEqual(good); expect(area(c).conclusion).toBe('conditions'); expect(area(c).reasons.at(-1)).toContain('dialogue');
    delete c.ratings['W.03']; expect(evaluate(c).verdict).toBe('INCOMPLETE');
    rate(c, ids, 1); c.overrides[CULTURE] = { conclusion: 'inadequate', reason: 'Serious', approver: 'Head', date: '2026-12-01' }; expect(evaluate(c).overall).toBe('inadequate');
  });
  it('asks for a decision when harassment has no safe way', () => {
    const c = demoCase(), flag = () => evaluate(c).exceptions.some(x => x.id === 'culture:harm'); rate(c, ['W.08'], 4); expect(flag()).toBe(false); c.ratings['W.08'].parts = { p1: 'no', p2: 'yes', p3: 'yes', p4: 'yes' }; expect(flag()).toBe(true); rate(c, ['W.08'], 2); expect(flag()).toBe(true);
    delete c.exceptions['culture:harm']; expect(evaluate(c).checks.find(x => x.id === 'exceptions')!.ok).toBe(false); c.engagement.modules.culture = 'no'; expect(flag()).toBe(false);
  });
  it('has pages of its own on paper, with a code that is read back', () => {
    const pages = formPages(['controls']).filter(p => p.ids.some(i => ids.includes(i))); expect(pages.flatMap(p => p.ids)).toEqual(ids); expect(controlPages(['R.05', 'W.01'])).toHaveLength(2);
    for (const p of pages) { const b = encode(p, 9); expect(b).toHaveLength(64); expect(decode(b)).toEqual({ desc: p, tag: 9 }); }
  });
});
