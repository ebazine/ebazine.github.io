// The focus quiz: that the answers lead where they should, and that the plan is used.
import { describe, expect, it } from 'vitest';
import { demoCase } from '../src/engine/demo';
import { DEEP_AREA } from '../src/engine/deep';
import { evaluate } from '../src/engine/decide';
import { checksFor, CORE, focusText, hasFocus, mixOf, MOST, pick, plan, QUIZ, suggestion, THEME, THEMES, themes } from '../src/engine/focus';
import { newCase, normalise } from '../src/engine/newCase';
import { blankItem, questions } from '../src/engine/spot';
import { SPOT, SPOT_AREAS } from '../src/engine/spotAreas';
import type { Case } from '../src/engine/types';
import { choose, type Row } from '../src/spot/ledger';
import { reportDocx, spotDocx } from '../src/word/make';

const CALM: Record<string, string[]> = { spend: ['staff'], buy: ['no'], hire: ['no'], give: ['no'], onward: ['no'], field: ['one'], place: ['calm'], data: ['little'], risk: ['no'], paid: ['bank'], digital: ['little'], grow: ['no'], hands: ['three'], heard: ['none'] };
const quiz = (a: Record<string, string[]> = {}): Case => { const c = newCase({ type: 'spot', partner: 'P', controller: 'C' }); c.testing.focus = { a: { ...CALM, ...a } }; return c; };
const high = (c: Case) => themes(c).filter(t => t.depth === 'high').map(t => t.theme.id), row = (c: Case, id: string) => plan(c).rows.find(r => r.area === id)!;

describe('the questions', () => {
  it('point to themes, kinds, checks and sub-topics that exist', () => {
    expect(QUIZ.length).toBeLessThanOrEqual(15); expect(Object.keys(CALM).sort()).toEqual(QUIZ.map(q => q.id).sort()); expect(Object.keys(CORE).sort()).toEqual(SPOT_AREAS.map(a => a.id).sort());
    for (const o of QUIZ.flatMap(q => q.options)) { for (const t of Object.keys(o.p ?? {})) expect(THEME[t], t).toBeTruthy(); if (Object.keys(o.p ?? {}).length) expect(o.why).toBeTruthy(); for (const m of o.must ?? []) { const [a, k] = m.split('.'); expect(SPOT[a].qs.some(q => q.key === k), m).toBe(true); } }
    for (const [a, keys] of Object.entries(CORE)) for (const k of keys) expect(SPOT[a].qs.some(q => q.key === k), `${a}.${k}`).toBe(true);
    for (const t of THEMES) { for (const d of t.deep) expect(DEEP_AREA[d], d).toBeTruthy(); for (const a of t.areas) expect(SPOT[a]).toBeTruthy(); }
    expect(new Set(THEMES.flatMap(t => t.areas)).size).toBe(SPOT_AREAS.length);
  });
  it('can bring every theme into focus', () => { for (const t of THEMES) { const a = Object.fromEntries(QUIZ.map(q => { const l = [...q.options].sort((x, y) => (y.p?.[t.id] ?? 0) - (x.p?.[t.id] ?? 0)).filter(o => o.p?.[t.id]).slice(0, q.max ?? 1).map(o => o.id); return [q.id, l.length ? l : CALM[q.id]]; })); expect(high(quiz(a)), t.id).toContain(t.id); } });
  it('take one answer, or several up to a limit', () => { const [s, b] = QUIZ, h = QUIZ.at(-1)!; expect(pick(b, ['no'], 'much')).toEqual(['much']); expect(pick(s, ['goods', 'works', 'staff'], 'events')).toEqual(['goods', 'works', 'staff']); expect(pick(s, ['goods'], 'goods')).toEqual([]); expect(pick(h, ['ties'], 'none')).toEqual(['none']); expect(pick(h, ['none'], 'ties')).toEqual(['ties']); });
});
describe('the advice', () => {
  it('follows what the partner does', () => {
    expect(high(quiz({ spend: ['goods'], buy: ['much'] }))[0]).toBe('buy'); expect(high(quiz({ hire: ['much'], place: ['hard'], spend: ['goods', 'staff'], buy: ['much'], data: ['harm'], grow: ['some'] }))).toContain('hire'); const s = high(quiz({ place: ['hard'], data: ['harm'] })); expect(s.slice(0, 2).sort()).toEqual(['it', 'safe']);
    expect(high(quiz({ spend: ['consult'] }))).toEqual(['consult']);
  });
  it('never makes more than four things the focus', () => { const c = quiz(Object.fromEntries(QUIZ.map(q => [q.id, q.max ? q.options.filter(o => o.id !== 'none').slice(0, q.max).map(o => o.id) : [q.options.filter(o => o.id !== '?').at(-1)!.id]]))); expect(high(c).length).toBe(MOST); });
  it('gives most payments to the focus, and leaves a quarter to chance', () => {
    const c = quiz({ spend: ['goods'], buy: ['much'], hire: ['some'] }), p = plan(c), n = p.rows.filter(r => SPOT[r.area].money).reduce((a, r) => a + r.n, 0);
    expect(p.need).toBe(25); expect(n).toBe(18); expect(p.random).toBe(7); expect([...p.rows].filter(r => SPOT[r.area].money).sort((a, b) => b.n - a.n)[0].area).toBe('proc'); expect(row(c, 'hire').n).toBe(1); expect(row(c, 'proc').keys.length).toBe(9); expect(row(c, 'events').keys).toEqual(CORE.events);
  });
  it('asks a check that an answer makes important, also outside the focus', () => { expect(row(quiz(), 'hire').keys).not.toContain('other'); expect(row(quiz({ buy: ['some'], heard: ['same'] }), 'proc').keys).toContain('price'); });
  it('says nothing until the quiz is done', () => { const c = quiz(); delete c.testing.focus!.a.grow; expect(hasFocus(c)).toBe(false); expect(focusText(c)).toBe(''); expect(checksFor(c, 'pay')).toEqual({}); expect(checksFor(newCase({ type: 'spot', partner: '', controller: '' }), 'pay')).toEqual({}); });
  it('gives way to the reviewer', () => { const c = quiz(); c.testing.focus!.n = { fuel: 5 }; c.testing.focus!.keys = { fuel: ['trips'] }; expect(row(c, 'fuel').n).toBe(5); expect(mixOf(c).fuel).toBe(5); expect(questions(blankItem('a', 'fuel', checksFor(c, 'fuel'))).map(q => q.key)).toEqual(['trips']); });
  it('suggests answers from what is entered', () => { const c = quiz(); c.engagement.modules.forwarding = 'no'; expect(suggestion(c, 'onward')).toBe('no'); Object.assign(c.contribution, { donorAnnual: 6, partnerIncome: 10 }); expect(suggestion(c, 'grow')).toBe('much'); expect(suggestion(c, 'heard')).toBeNull(); });
  it('sets no rating and no result', () => { const c = demoCase(), d = demoCase(); d.testing.focus = { a: { ...CALM, hire: ['much'] } }; const [x, y] = [evaluate(c), evaluate(d)]; expect(y.verdict).toBe(x.verdict); expect(y.overall).toBe(x.overall); expect(y.checks).toEqual(x.checks); });
  it('is kept when a case is opened again, and told in the report', async () => { const c = normalise(JSON.parse(JSON.stringify(quiz({ hire: ['much'] })))); expect(hasFocus(c)).toBe(true); expect(focusText(c)).toContain('recruitment'); expect((await reportDocx(c)).length).toBeGreaterThan(0); expect((await spotDocx(c)).length).toBeGreaterThan(0); });
});
describe('the sample', () => {
  const rows: Row[] = Array.from({ length: 200 }, (_, i) => ({ n: i + 2, ref: `V${i}`, date: '2026-03-04', who: `S${i}`, what: '', line: '', amount: 100 + i, area: ['consult', 'fuel', 'travel', 'pay'][i % 4], flags: [], weight: 0 }));
  it('follows the plan, can be repeated, and still covers the rest', () => {
    const o = { need: 20, seed: 'x', mix: { consult: 12 } }, a = choose(rows, o), n = (k: string) => a.filter(p => p.row.area === k).length; expect(a.length).toBe(20); expect(n('consult')).toBeGreaterThanOrEqual(12); for (const k of ['fuel', 'travel', 'pay']) expect(n(k)).toBeGreaterThan(0);
    expect(choose(rows, o)).toEqual(a); expect(choose(rows, { need: 20, seed: 'x', mix: { events: 9 } }).length).toBe(20); expect(a.filter(p => p.basis.includes('focus')).length).toBe(12);
  });
  it('checks payments for goods as purchases, the large ones too', () => {
    const g = rows.map(r => r.area === 'consult' ? { ...r, area: 'goods' } : r), a = choose(g, { need: 20, seed: 'x', large: 290, mix: { proc: 6, goods: 1 } }); expect(a.filter(p => p.area === 'proc').length).toBe(6); expect(a.length).toBe(20); expect(a.some(p => p.area === 'proc' && p.basis === 'Large amount')).toBe(true);
    expect(choose(rows, { need: 20, seed: 'x', mix: { proc: 6 } }).filter(p => p.area === 'proc').every(p => p.row.area === 'pay')).toBe(true); expect(choose(rows, { need: 20, seed: 'x' }).some(p => p.area)).toBe(false);
  });
});
