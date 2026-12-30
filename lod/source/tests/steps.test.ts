import { describe, expect, it } from 'vitest';
import { applies, emptyRating } from '../src/engine/assess';
import { evaluate } from '../src/engine/decide';
import { CONTEXT_FACTORS, GATE } from '../src/engine/defaults';
import { demoCase } from '../src/engine/demo';
import { CONTROL, CONTROLS } from '../src/engine/library';
import { newCase } from '../src/engine/newCase';
import { contextSuggestion, nextStep, steps, tools } from '../src/engine/steps';
import type { Case } from '../src/engine/types';

const next = (c: Case) => nextStep(c, evaluate(c));
const status = (c: Case) => Object.fromEntries(steps(c, evaluate(c)).map(s => [s.id, s.status]));
function setUp(type: Case['engagement']['type'] = 'full') {
  const c = newCase({ type, partner: 'Example NGO', controller: 'Controller' });
  c.partner.legalForm = 'NGO'; c.partner.ownership = 'Members'; c.contribution.ceiling = 1e6; c.engagement.modules.forwarding = 'no';
  for (const g of GATE) c.gate[g.id] = { status: 'yes', note: '' };
  for (const f of CONTEXT_FACTORS) c.context.scores[f.id] = { score: 1, unknown: false, note: '' };
  return c;
}

describe('the next step', () => {
  it('starts with the basics, then the requirements, then the context', () => {
    expect(next(newCase()).view).toBe('engagement');
    const c = setUp(); c.partner.legalForm = ''; expect(next(c).view).toBe('engagement');
    c.partner.legalForm = 'NGO'; c.gate.funds.status = ''; expect(next(c).view).toBe('gate');
    c.gate.funds.status = 'yes'; c.context.scores.cash = { score: null, unknown: false, note: '' }; expect(next(c).view).toBe('context');
  });
  it('sends the user to key controls before standard ones', () => {
    const c = setUp(); const n = next(c);
    expect(n.view).toBe('controls'); expect(n.mode).toBe('key'); expect(CONTROL[n.sub!].tier).not.toBe('standard');
    for (const x of CONTROLS) if (applies(x, c) && x.tier !== 'standard') c.ratings[x.id] = { ...emptyRating(), evidence: 'notprovided' };
    expect(CONTROL[next(c).sub!].tier).toBe('standard'); expect(next(c).mode).toBeUndefined();
  });
  it('stops at a failed basic requirement, and puts a critical finding first', () => {
    const c = setUp(); c.gate.legal.status = 'no'; expect(next(c).view).toBe('conclusions');
    const d = setUp(); d.findings.push({ id: 'F-01', controls: [], title: 't', criteria: '', condition: 'c', cause: '', consequence: '', amount: null, severity: 'Critical', decision: { text: '', by: '', date: '' } });
    expect(next(d)).toMatchObject({ view: 'findings', sub: 'F-01' });
  });
  it('leads to finalising when every check passes, and to the report when final', () => {
    const c = demoCase(); expect(evaluate(c).ready).toBe(true); expect(next(c).view).toBe('conclusions');
    c.status = 'final'; expect(next(c).view).toBe('report');
  });
  it('covers every failing check with a page', () => {
    for (const t of ['full', 'simplified', 'amendment', 'followup', 'auditreview', 'completion'] as const) {
      const c = newCase({ type: t }); const ev = evaluate(c); const shown = steps(c, ev).flatMap(s => s.open.map(o => o.id));
      expect(shown.sort()).toEqual(ev.checks.filter(x => !x.ok).map(x => x.id).sort());
    }
  });
});

describe('the five steps', () => {
  it('never call a step done while one of its checks fails', () => {
    for (const c of [newCase(), setUp(), setUp('followup'), demoCase()]) for (const s of steps(c, evaluate(c))) if (s.status === 'done') expect(s.open).toEqual([]);
  });
  it('do not show the decisions as done before the work has begun', () => expect(status(setUp('followup')).resolve).toBe('todo'));
  it('offer every specialist check, whatever fits', () => { for (const t of ['full', 'completion'] as const) expect(tools(setUp(t)).length).toBe(7); });
  it('reading them changes nothing in the case', () => { const c = demoCase(), before = JSON.stringify(c); const ev = evaluate(c); steps(c, ev); nextStep(c, ev); tools(c); expect(JSON.stringify(c)).toBe(before); });
});

it('context suggestions follow the figures, and stay silent without them', () => {
  const c = newCase(); expect(contextSuggestion(c, 'share')).toBeNull();
  c.contribution.donorAnnual = 600_000; c.contribution.partnerIncome = 1_000_000;
  expect(contextSuggestion(c, 'amount')).toBe(1); expect(contextSuggestion(c, 'share')).toBe(3);
  c.engagement.modules.forwarding = 'no'; expect(contextSuggestion(c, 'forwarding')).toBe(1); expect(contextSuggestion(c, 'audit')).toBeNull();
});
