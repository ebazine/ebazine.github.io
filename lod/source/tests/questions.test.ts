import { describe, expect, it } from 'vitest';
import { applies, controlState, emptyRating, sampleFor } from '../src/engine/assess';
import { analyse } from '../src/engine/analysis';
import { evaluate } from '../src/engine/decide';
import { areasOf, DEEP, deepOf, moveOn } from '../src/engine/deep';
import { CONTROL, CONTROLS, controlsOf } from '../src/engine/library';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';
import type { Case, Rating } from '../src/engine/types';
import first from './older/first.json';

const full = (id: string, p: Partial<Rating> = {}): Rating => ({ ...emptyRating(), design: 5, oe: 5, evidence: 'verified', refs: [{ doc: 'D01', location: 'p. 1' }], observation: 'Seen', parts: Object.fromEntries((CONTROL[id].parts ?? []).map(x => [x.key, 'yes' as const])), tested: { of: 100, n: 20, bad: 0, what: '' }, ...p });
const state = (id: string, p: Partial<Rating> = {}) => { const c = newCase({ type: 'full' }); c.ratings[id] = full(id, p); return controlState(CONTROL[id], c); };

describe('the questions', () => {
  it('have two scales, parts, a real case and something to count for every key control', () => {
    for (const c of CONTROLS.filter(c => c.tier !== 'standard')) { expect([c.id, c.paper?.length, c.practice?.length, !!c.last, !!c.unit]).toEqual([c.id, 5, 5, true, true]); expect(c.parts!.some(p => p.must), c.id).toBe(true); }
    for (const id of ['R.03', 'D.02', 'L.01']) expect(CONTROL[id].tier).toBe('critical');
  });
  it('name no sheets that do not exist, and are short', () => {
    for (const { was, ...c } of CONTROLS) { expect(JSON.stringify(c), c.id).not.toMatch(/\bsheet\)|(AUDITS|TESTING|FORWARDING) sheet|BUDGET_SCREEN|CORRUPTION_MAP/); if (c.parts) { expect(new Set(c.parts.map(p => p.key)).size).toBe(c.parts.length); expect(c.parts.every(p => p.text)).toBe(true); } }
    const words = CONTROLS.map(c => c.question.split(/\s+/).length); expect(Math.max(...words)).toBeLessThanOrEqual(27);
    expect(DEEP.filter(a => a.domain !== 'W').flatMap(a => a.qs).length).toBeLessThan(399); expect(DEEP.flatMap(a => a.qs).every(q => !q.q.includes('~'))).toBe(true);
  });
});

describe('the rating of a key control', () => {
  it('counts as verified only with a test result', () => {
    expect(state('F.04')).toMatchObject({ effective: 5, issues: [], evidenceUsed: 'verified' });
    for (const tested of [undefined, { of: null, n: null, bad: null, what: '' }, { of: 9, n: 0, bad: 0, what: '' }, { of: 9, n: 5, bad: null, what: '' }, { of: 9, n: 5, bad: 1, what: '' }, { of: 9, n: 5, bad: 6, what: 'x' }]) expect(state('F.04', { tested })).toMatchObject({ effective: 3, evidenceUsed: 'partly' });
    expect(state('F.01', { tested: undefined, parts: undefined })).toMatchObject({ effective: 5, issues: [] }); // a standard control does not need it
    expect(state('F.04', { tested: undefined, oe: 'nt' })).toMatchObject({ effective: 3, issues: [] });
  });
  it('is held down by a part that must hold, and by no other', () => {
    expect(state('F.04', { parts: { p1: 'no', p2: 'yes', p3: 'yes' } })).toMatchObject({ effective: 2, partCap: 2 }); expect(state('F.04', { parts: { p1: 'part', p2: 'yes', p3: 'yes' } }).effective).toBe(3);
    expect(state('F.03', { parts: { p1: 'yes', p2: 'yes', p3: 'no' } }).effective).toBe(5); expect(state('F.03', { parts: { p1: 'yes', p2: 'na', p3: 'yes' } }).effective).toBe(5);
    expect(state('F.03', { parts: { p1: 'yes' } }).issues).toHaveLength(1);
  });
  it('must be explained when something speaks against it', () => {
    const t = { of: 100, n: 20, bad: 3, what: 'No approval' }; expect(state('F.04', { tested: t }).issues[0]).toContain('3 of 20 tested failed'); expect(state('F.04', { tested: t, why: 'Old forms' })).toMatchObject({ issues: [], effective: 5 });
    expect(state('F.04', { tested: { ...t, bad: 2 } }).issues).toEqual([]); expect(state('F.04', { asked: { a: 'x', b: 'y', same: 'no' } }).issues).toHaveLength(1);
    const c = newCase({ type: 'full' }); c.ratings['P.02'] = full('P.02'); for (const a of DEEP.filter(a => a.domain === 'P')) for (const q of a.qs) deepOf(c, a.id).a[q.key] = { v: 'weak', note: '' }; expect(controlState(CONTROL['P.02'], c)).toMatchObject({ effective: 5, against: [expect.stringContaining('are weak')] });
  });
  it('suggests more tests when there are more, or the risk is high', () => {
    expect([null, 0, 1, 4, 12, 52, 250, 9000].map(n => sampleFor(n, false))).toEqual([null, null, 1, 2, 3, 8, 20, 25]); expect([1, 3, 4, 12, 52, 250, 9000].map(n => sampleFor(n, true))).toEqual([1, 3, 4, 5, 15, 30, 40]);
    for (let n = 1; n < 400; n++) for (const h of [true, false]) expect(sampleFor(n, h)!).toBeLessThanOrEqual(n);
  });
});

describe('an assessment made with the first questions', () => {
  const old = () => normalise(structuredClone(first.case) as unknown as Case);
  it('keeps its fingerprint, questions, ratings and conclusion', async () => {
    const c = old(), e = evaluate(c); expect('questions' in c).toBe(false); expect(await fingerprint(c)).toBe(first.print); expect(controlsOf(c)).toHaveLength(120); expect(areasOf(c)).toHaveLength(133); expect(areasOf(c).flatMap(a => a.qs)).toHaveLength(399);
    expect(e.states.map(s => [s.ctrl.id, s.ctrl.tier, s.status, s.effective, s.issues, s.ctrl.levels.length])).toEqual(first.states); expect([e.verdict, e.overall, e.reasons, e.checks]).toEqual([first.verdict, first.overall, first.reasons, first.checks]);
    expect(e.domains.map(d => [d.code, d.conclusion, d.average, d.reasons])).toEqual(first.domains); expect(analyse(c, e).looks).toEqual(first.looks);
    expect(controlsOf(c).find(x => x.id === 'C.07')).toMatchObject({ question: expect.stringContaining('national consolidated List') }); expect(controlsOf(c).some(x => x.parts || x.paper || x.was)).toBe(false);
  });
  it('can move to the present ones without losing an answer', () => {
    const c = old(), said = Object.values(c.deep!).flatMap(d => [d.note, ...Object.values(d.a).map(x => x.note)]).filter(Boolean); expect(said.length).toBeGreaterThan(3);
    deepOf(c, 'F-reconcile').a[areasOf(c).find(a => a.id === 'F-reconcile')!.qs[1].key] = { v: 'weak', note: 'Kept under its question' };
    moveOn(c); expect(c.questions).toBe(2); for (const s of said) expect(JSON.stringify(c.deep)).toContain(JSON.stringify(s).slice(1, -1)); expect(Object.keys(c.deep!).every(k => DEEP.some(a => a.id === k))).toBe(true);
    expect(evaluate(c).states).toHaveLength(135); const again = JSON.stringify(c); moveOn(c); expect(JSON.stringify(c)).toBe(again);
    const s = analyse(c, evaluate(c)); expect(s.questionsDone).toBe(1);
  });
  it('asks the new controls in every appraisal', () => { const c = newCase({ type: 'full' }); for (const id of ['O.12', 'O.13', 'F.24', 'F.25', 'D.07', 'B.10']) expect(applies(CONTROL[id], c), id).toBe(true); });
});
