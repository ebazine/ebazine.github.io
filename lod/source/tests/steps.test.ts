import { CAPACITY } from '../src/engine/org';
import { describe, expect, it } from 'vitest';
import { applies, emptyRating } from '../src/engine/assess';
import { evaluate, summary } from '../src/engine/decide';
import { CONTEXT_FACTORS, GATE, typesFor } from '../src/engine/defaults';
import { demoCase } from '../src/engine/demo';
import { CONTROL, CONTROLS } from '../src/engine/library';
import { newCase } from '../src/engine/newCase';
import { contextSuggestion, nextStep, steps, tools } from '../src/engine/steps';
import { spotStats } from '../src/engine/spot';
import type { Case } from '../src/engine/types';

const next = (c: Case) => nextStep(c, evaluate(c));
const status = (c: Case) => Object.fromEntries(steps(c, evaluate(c)).map(s => [s.id, s.status]));
function setUp(type: Case['engagement']['type'] = 'full') {
  const c = newCase({ type, partner: 'Example NGO', controller: 'Controller' });
  c.partner.legalForm = 'NGO'; c.partner.type = '23000'; c.contribution.supportForm = 'C01'; c.partner.ownership = 'Members'; c.contribution.ceiling = 1e6; c.engagement.modules.forwarding = 'no';
  for (const g of GATE) c.gate[g.id] = { status: 'yes', note: '' };
  c.org = { posts: { lead: { posts: 1, filled: 1 }, finance: { posts: 2, filled: 2 } }, vacant: '', cap: Object.fromEntries(CAPACITY.map(q => [q.id, { v: 'yes' as const, note: '' }])), practice: 'standard', why: '' };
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

describe('the context risk', () => {
  const bare = (type: Case['engagement']['type']) => { const c = setUp(type); c.context = newCase().context; return c; };
  it('is needed for new appraisals only', () => {
    for (const type of ['full', 'simplified'] as const) { const c = bare(type); expect(evaluate(c).checks.find(x => x.id === 'context')?.ok).toBe(false); expect(summary(c, evaluate(c)).en).toContain('Context risk is assessed as [not rated]'); }
    for (const type of ['amendment', 'spot', 'followup', 'auditreview', 'completion'] as const) {
      const c = bare(type), ev = evaluate(c), s = steps(c, ev)[0]; expect(ev.checks.some(x => x.id === 'context'), type).toBe(false); expect(next(c).view).not.toBe('context');
      expect(s.sections.find(x => x.view === 'context')).toEqual({ view: 'context', label: 'Context risk (optional)', optional: true }); expect(summary(c, ev).en).not.toContain('Context risk');
    }
  });
  it('still counts when it is filled in, and a level set by hand needs a reason', () => {
    const c = bare('followup'); expect(spotStats(c).need).toBe(25); c.context.override = { level: 'High', reason: '' }; expect(evaluate(c).checks.find(x => x.id === 'context')?.ok).toBe(false);
    c.context.override.reason = 'From the appraisal'; expect(evaluate(c).checks.some(x => x.id === 'context')).toBe(false); expect(spotStats(c).need).toBe(40);
  });
});

it('the basic requirements are optional for an amendment, but an answer still counts', () => {
  const c = setUp('amendment'), gate = () => evaluate(c).checks.find(x => x.id === 'gate'); c.gate = newCase().gate;
  expect(gate()).toBeUndefined(); expect(next(c).view).toBe('controls'); expect(steps(c, evaluate(c))[0].sections.map(s => !!s.optional)).toEqual([false, true, true, true, true, true]);
  c.gate.funds.status = 'yes'; expect(gate()).toBeUndefined(); c.gate.funds.status = 'pending'; expect(gate()?.ok).toBe(false);
  c.gate.funds.status = 'no'; expect(evaluate(c).verdict).toBe('REJECT_GATE');
  for (const type of ['full', 'simplified'] as const) { c.engagement.type = type; c.gate = newCase().gate; expect(gate()?.ok).toBe(false); }
});

it('offers four types, and keeps an earlier type only where it is used already', () => {
  const ids = (now?: string) => typesFor(now).map(t => t.id); expect(ids()).toEqual(['full', 'amendment', 'spot', 'followup']); expect(ids('completion')).toEqual([...ids(), 'completion']);
  for (const x of CONTROLS) expect(/[AMF]/.test(x.stages), x.id).toBe(true);
});
