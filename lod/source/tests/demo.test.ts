import { testText } from '../src/engine/assess';
import { describe, expect, it } from 'vitest';
import { CONCLUSION_LABEL } from '../src/engine/assess';
import { evaluate, kpis, summary, VERDICT } from '../src/engine/decide';
import { demoCase } from '../src/engine/demo';
import { DOMAIN } from '../src/engine/library';
import { forwardingTree } from '../src/engine/modules';

describe('demo case', () => {
  it('evaluates to a sensible, explainable result', () => {
    const c = demoCase();
    const ev = evaluate(c);
    console.log('verdict', ev.verdict, VERDICT[ev.verdict].text);
    console.log('overall', CONCLUSION_LABEL[ev.overall]);
    for (const d of ev.domains) if (d.inScope) console.log(d.code, DOMAIN[d.code].name, CONCLUSION_LABEL[d.conclusion], d.average?.toFixed(2), d.reasons.join(' | '));
    console.log('not ok', ev.checks.filter(x => !x.ok).map(x => x.label + ': ' + x.detail));
    console.log('kpis', kpis(c, ev));
    console.log(forwardingTree(c).firstShare, summary(c, ev).en);
    expect(ev.verdict).toBeTruthy();
  });
});

it('the example counts fit a small partner, and the text has no double full stops', () => { const c = demoCase(); for (const s of evaluate(c).states) { const r = c.ratings[s.ctrl.id]; if (r?.tested?.n) { expect(r.tested.n).toBeLessThanOrEqual(r.tested.of!); expect(testText(r, s.ctrl)).not.toContain('..'); } } expect(evaluate(c).verdict).toBe('CONDITIONAL'); });
