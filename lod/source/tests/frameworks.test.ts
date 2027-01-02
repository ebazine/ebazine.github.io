import { describe, expect, it } from 'vitest';
import { demoCase } from '../src/engine/demo';
import { evaluate } from '../src/engine/decide';
import { DEEP } from '../src/engine/deep';
import { coverage, coverageText, FRAMEWORKS, placesOf, principles } from '../src/engine/frameworks';
import { CONTROL, CONTROLS } from '../src/engine/library';

describe('frameworks', () => {
  it('links every element to real controls, and every control to COSO', () => {
    expect(FRAMEWORKS.map(f => f.items.length)).toEqual([17, 7, 5, 6]);
    for (const f of FRAMEWORKS) for (const x of f.items) { expect(x.controls.length, `${f.id} ${x.ref}`).toBeGreaterThan(0); for (const id of x.controls) expect(CONTROL[id], `${f.id} ${id}`).toBeTruthy(); expect(new Set(x.controls).size).toBe(x.controls.length); }
    for (const c of CONTROLS) { const p = principles(c); expect(p.length, c.id).toBeGreaterThan(0); expect(p.every(n => n >= 1 && n <= 17), c.id).toBe(true); }
    expect(principles(CONTROL['M.01'])).toEqual([6, 7]); expect(placesOf('M.07').map(x => x.f.id)).toEqual(['coso', 'fraud', 'iia']);
  });
  it('shows the lowest rating and the weak controls, and never counts an unrated control as sound', () => {
    const c = demoCase(), ev = evaluate(c), coso = FRAMEWORKS[0], rows = coverage(coso, ev);
    for (const [i, r] of rows.entries()) { const own = ev.states.filter(s => s.inScope && s.status === 'rated' && coso.items[i].controls.includes(s.ctrl.id)); expect(r.rated).toBe(own.length); expect(r.lowest).toBe(own.length ? Math.min(...own.map(s => s.effective!)) : null); }
    expect(rows.some(r => r.weak.length)).toBe(true);
    expect(coverage(coso, ev, true).map(r => r.group)).toEqual(['Control environment', 'Risk assessment', 'Control activities', 'Information and communication', 'Monitoring']);
    const base = { ref: '', group: '', text: '', total: 3, rated: 0, lowest: null, weak: [] };
    expect(coverageText({ ...base, total: 0 })).toBe('Not part of this review'); expect(coverageText(base)).toBe('Not rated yet');
    expect(coverageText({ ...base, rated: 2, lowest: 4 })).toBe('Nothing weak so far'); expect(coverageText({ ...base, rated: 3, lowest: 1, weak: ['F.03'] })).toBe('Weak: F.03');
  });
  it('names the framework behind the points it added, and adds no main question', () => {
    const from = DEEP.flatMap(a => a.qs.flatMap(q => q.points)).filter(p => p.from);
    expect(from).toHaveLength(18); for (const p of from) expect(p.look).not.toMatch(/::/);
    expect(DEEP.every(a => a.qs.length >= 3 && a.qs.length <= 4)).toBe(true);
  });
});
