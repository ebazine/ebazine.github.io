import { describe, expect, it } from 'vitest';
import { applyForm, current } from '../src/form/apply';
import { readPage } from '../src/form/read';
import { scan } from './scan';
import { decode, deepPages, encode, formPages, layout } from '../src/form/layout';
import { DEEP, DEEP_AREA, deepAdvice, deepFor, deepOf, deepState, parseDeep, weakPoints } from '../src/engine/deep';
import { evaluate } from '../src/engine/decide';
import { demoCase } from '../src/engine/demo';
import { CONTROL, CONTROLS, DOMAINS } from '../src/engine/library';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';

describe('in-depth questions', () => {
  it('are complete in every area', () => {
    for (const a of DEEP) {
      expect([a.id, a.levels.filter(Boolean).length]).toEqual([a.id, 5]); expect([a.id, a.qs.length >= 9]).toEqual([a.id, true]);
      for (const f of [a.title, a.why, a.small, a.who, a.see, a.red]) expect(f, a.id).toBeTruthy();
      for (const q of a.qs) { expect(q.look, `${a.id}: ${q.q}`).toBeTruthy(); expect(q.q, a.id).toMatch(/[?.]$/); }
      for (const id of a.controls) expect(CONTROL[id], `${a.id} ${id}`).toBeTruthy();
      expect(new Set(a.qs.map(q => q.key)).size, a.id).toBe(a.qs.length);
    }
    expect(new Set(DEEP.map(a => a.id)).size).toBe(DEEP.length);
  });
  it('cover every topic and every control', () => {
    for (const d of DOMAINS) expect(DEEP.filter(a => a.domain === d.code).length, d.name).toBeGreaterThanOrEqual(5);
    expect(CONTROLS.filter(c => !deepFor(c.id).length).map(c => c.id)).toEqual([]);
  });
  it('refuse a line that cannot be read', () => expect(() => parseDeep('H', '## x | X | H.01\nwhat is this')).toThrow());
  it('suggest a level only from enough answers, and never the highest', () => {
    const c = newCase(), a = DEEP_AREA['H-tor'], set = (v: 'good' | 'weak' | 'na', n: number) => { c.deep = {}; a.qs.slice(0, n).forEach(q => { deepOf(c, a.id).a[q.key] = { v, note: '' }; }); return deepState(c, a).suggest; };
    expect(set('good', 3)).toBe(null); expect(set('good', a.qs.length)).toBe(4); expect(set('weak', a.qs.length)).toBe(1);  c.deep = {}; a.qs.forEach((q, i) => { deepOf(c, a.id).a[q.key] = { v: i % 2 ? 'weak' : 'good', note: '' }; }); expect(deepState(c, a).suggest).toBe(2); expect(set('na', a.qs.length)).toBe(null);
  });
  it('do not change a rating or the recommendation', () => {
    const c = demoCase(); delete c.deep; const before = evaluate(c); for (const a of DEEP) for (const q of a.qs) deepOf(c, a.id).a[q.key] = { v: 'weak', note: '' };
    const after = evaluate(c); expect([after.verdict, after.states, after.checks]).toEqual([before.verdict, before.states, before.checks]);
  });
  it('leave the fingerprint of an older case alone', async () => { const c = demoCase(); delete c.deep; expect(await fingerprint(normalise(JSON.parse(JSON.stringify(c))))).toBe(await fingerprint(c)); expect('deep' in newCase()).toBe(false); });
  it('point to areas behind weak controls', () => { const c = demoCase(), ev = evaluate(c); for (const x of deepAdvice(c, ev)) expect(x.why).toBeTruthy(); });
  it('put weak answers into words', () => { const c = newCase(), a = DEEP_AREA['H-advert']; deepOf(c, a.id).a[a.qs[0].key] = { v: 'weak', note: 'Only in a chat group' }; expect(weakPoints(c, a)).toEqual(['Where are vacancies published? Weak: Only in a chat group']); });
});

describe('in-depth questions on paper', () => {
  const pages = DEEP.flatMap(a => deepPages(a.id));
  it('fit on their pages, each question once', () => {
    for (const p of pages) { const l = layout(p); expect(l.bottom, p.ids.join()).toBeLessThanOrEqual(803); const ys = l.groups.filter(g => !g.id.endsWith(':level')).map(g => g.options[0].y); ys.slice(1).forEach((y, i) => expect(y - ys[i]).toBeGreaterThan(30)); }
    for (const a of DEEP) { const l = deepPages(a.id).map(layout), ids = l.flatMap(x => x.groups.map(g => g.id)); expect(ids).toEqual([`d:${a.id}:level`, ...a.qs.map(q => `d:${a.id}:${q.key}`)]); expect(l.flatMap(x => x.writes).filter(w => w.id.endsWith(':sum'))).toHaveLength(1); }
  });
  it('are recognised by their code', () => { for (const p of pages) expect(decode(encode(p, 77))).toEqual({ desc: p, tag: 77 }); });
  it('are printed only for the chosen topics', () => { expect(formPages(['deep']).length).toBe(1); expect(new Set(formPages(['deep'], undefined, false, ['H']).slice(1).map(p => p.ids[0].split('-')[0]))).toEqual(new Set(['H'])); });
  it('are read from a scan, also a crooked one', () => {
    for (const id of ['H-tor', 'T-seahpolicy']) for (const d of deepPages(id)) { const l = layout(d), marks: Record<string, 'x'> = {}; l.groups.forEach((g, i) => { marks[`${g.id}=${g.options[i % g.options.length].value}`] = 'x'; });
      const r = readPage(scan(d, marks, [[120, 60], [1200, 130], [1150, 1700], [60, 1640]])); if (!r.ok) throw new Error(r.why); expect(r.page.groups.map(g => [g.values[0], g.unsure])).toEqual(l.groups.map((g, i) => [g.options[i % g.options.length].value, ''])); }
  });
  it('go into the case, and empty ones erase nothing', () => {
    const c = newCase(), a = DEEP_AREA['H-tor'], [q, r] = a.qs; deepOf(c, a.id).a[r.key] = { v: 'good', note: 'kept' };
    applyForm(c, { checks: { [`d:${a.id}:level`]: ['2'], [`d:${a.id}:${q.key}`]: ['weak'] }, texts: { [`d:${a.id}:${q.key}:note`]: 'None for drivers', [`d:${a.id}:sum`]: 'Weak' } });
    expect(c.deep![a.id]).toEqual({ level: 2, note: 'Weak', a: { [q.key]: { v: 'weak', note: 'None for drivers' }, [r.key]: { v: 'good', note: 'kept' } } });
    expect(current(c, `d:${a.id}:level`)).toBe('2'); expect(current(c, `d:${a.id}:${q.key}`)).toBe('weak');
  });
});
