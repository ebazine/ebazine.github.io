import { describe, expect, it } from 'vitest';
import { analyse, AREA_TYPES } from '../src/engine/analysis';
import { emptyRating } from '../src/engine/assess';
import { evaluate } from '../src/engine/decide';
import { DEEP, DEEP_AREA, deepOf } from '../src/engine/deep';
import { demoCase } from '../src/engine/demo';
import { DOMAINS } from '../src/engine/library';
import { newCase } from '../src/engine/newCase';
import type { Case } from '../src/engine/types';

const run = (c: Case) => analyse(c, evaluate(c)), topic = (c: Case, code: string) => run(c).topics.find(t => t.code === code)!;
const rate = (c: Case, code: string, n: number, evidence: 'verified' | 'asserted') => { for (const s of evaluate(c).states.filter(x => x.inScope && x.ctrl.domain === code)) c.ratings[s.ctrl.id] = { ...emptyRating(), design: n, oe: n, evidence, observation: 'Seen', refs: [{ doc: 'D01', location: 'p. 1' }], tested: { of: 9, n: 9, bad: 0, what: '' } }; };
const ask = (c: Case, code: string, v: 'good' | 'weak') => { for (const a of DEEP.filter(x => x.domain === code)) for (const q of a.qs) deepOf(c, a.id).a[q.key] = { v, note: '' }; };

describe('analysis of the review', () => {
  it('puts every topic in one type of area', () => expect(AREA_TYPES.flatMap(t => t.topics).sort()).toEqual(DOMAINS.map(d => d.code).sort()));
  it('counts the same as the engine', () => {
    const c = demoCase(), ev = evaluate(c), a = analyse(c, ev), scope = ev.states.filter(s => s.inScope), rated = scope.filter(s => s.status === 'rated');
    expect(a.controls).toBe(scope.length); expect(a.rated).toBe(rated.length); expect(a.topics.flatMap(t => t.counts).reduce((x, y) => x + y, 0)).toBe(rated.length);
    expect(Object.values(a.proof).reduce((x, y) => x + y, 0)).toBe(a.controlsDone); expect(a.questionsDone).toBe(6);
    for (const k of ['share', 'even'] as const) expect(a.types.reduce((x, t) => x + t[k], 0)).toBeCloseTo(1);
    expect(a.text.join(' ')).not.toMatch(/NaN|undefined|null/);
  });
  it('has nothing to say about an empty case', () => { for (const c of [newCase(), newCase({ type: 'full' })]) { const a = run(c); expect(a.text).toEqual([]); expect(a.average).toBeNull(); } });
  it('tells the depths apart', () => {
    const c = newCase({ type: 'full' }); expect(topic(c, 'H').depth).toBe('none');
    ask(c, 'H', 'good'); expect(topic(c, 'H').depth).toBe('talk'); rate(c, 'H', 4, 'asserted'); expect(topic(c, 'H').depth).toBe('talk'); rate(c, 'H', 4, 'verified'); expect(topic(c, 'H').depth).toBe('deep');
    rate(c, 'F', 4, 'verified'); expect(topic(c, 'F').depth).toBe('standard'); rate(c, 'P', 4, 'asserted'); expect(topic(c, 'P').depth).toBe('light');
  });
  it('sees more focus where more was asked', () => {
    const c = newCase({ type: 'full' }); for (const d of DOMAINS) rate(c, d.code, 3, 'verified'); ask(c, 'H', 'good'); const a = run(c), p = a.types.find(t => t.id === 'people')!;
    expect(p.share).toBeGreaterThan(p.even); expect(a.text.join(' ')).toContain('For its size, people and safeguarding got the most attention');
  });
  it('points out what does not fit together', () => {
    const c = newCase({ type: 'full' }); rate(c, 'H', 4, 'verified'); ask(c, 'H', 'weak'); rate(c, 'P', 4, 'asserted'); const t = run(c).looks.map(l => l.text).join('\n');
    expect(t).toContain(`H.03 is rated 4, but the answers on ${DEEP_AREA['H-payroll'].title.toLowerCase()} are weak.`); expect(t).toMatch(/held down only by thin evidence.*P\.01/); expect(t).toContain('Financial management has not been reviewed.');
  });
  it('changes nothing in the case', () => { const c = demoCase(), before = JSON.stringify(c); run(c); expect(JSON.stringify(c)).toBe(before); });
});
