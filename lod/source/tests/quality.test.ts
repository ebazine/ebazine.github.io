// Found in the quality round for 4.2.1. Each test stands for a fault that could come back.
import { describe, expect, it } from 'vitest';
import { closedLoosely, evaluate } from '../src/engine/decide';
import { CONTEXT_FACTORS, ENG_TYPES, GATE } from '../src/engine/defaults';
import { demoCase } from '../src/engine/demo';
import { followOn } from '../src/engine/followOn';
import { controlsOf } from '../src/engine/library';
import { forwardingTree, sampleNumbers, testingStats } from '../src/engine/modules';
import { newCase, normalise } from '../src/engine/newCase';
import { nextStep, steps } from '../src/engine/steps';
import type { Case, Recipient } from '../src/engine/types';
import { exportCase, readFile } from '../src/store';

const file = (c: unknown) => JSON.stringify({ lod: 1, encrypted: false, case: c });

describe('files', () => {
  it('opens what it saved, with and without a passphrase', async () => {
    const c = demoCase(), same = normalise(structuredClone(c)), locked = await (await exportCase(c, 'correct horse battery')).text();
    expect(await readFile(await (await exportCase(c, '')).text(), '')).toEqual(same); expect(await readFile(locked, 'correct horse battery')).toEqual(same); expect(locked).not.toContain(c.partner.name);
    await expect(readFile(locked, 'wrong')).rejects.toThrow('Wrong passphrase'); await expect(readFile(locked, '')).rejects.toThrow('encrypted');
  });
  it('refuses a damaged file, so that it can never stop Lod from opening', async () => {
    const d = demoCase();
    for (const c of [undefined, null, 'text', [], {}, { ...d, ratings: null }, { ...d, findings: {} }, { ...d, findings: [{}] }, { ...d, method: { ...d.method, riskMatrix: null, contextThresholds: null } }, { ...d, partner: 'x' }, { ...d, log: null }]) await expect(readFile(file(c), '')).rejects.toThrow('damaged');
    for (const t of ['', 'null', '{', '[]', 'hello']) await expect(readFile(t, '')).rejects.toThrow('not a Lod file');
  });
  it('gives an id that can stand in the address', async () => { for (const id of [undefined, 'a/b', '<b>', 7]) expect((await readFile(file({ ...demoCase(), id }), '')).id).toMatch(/^case-\w+$/); });
});

describe('the next assessment of a partner', () => {
  const old = demoCase(); old.qa = { reviewer: 'R', date: '2026-01-01', comment: '', signed: true }; old.overrides = { F: { conclusion: 'adequate', reason: 'r', approver: 'a', date: '2026-01-01' } };
  const n = followOn(old, evaluate(old));
  it('takes over no sign-off, override, proof or decision', () => {
    expect(n.qa.signed).toBe(false); expect(n.overrides).toEqual({}); expect(n.testing).toEqual(newCase().testing); expect(n.engagement.date).toBe(newCase().engagement.date);
    expect(Object.values(n.gate).every(g => g.status === '')).toBe(true); expect(Object.values(n.ratings).every(r => r.design === null && r.oe === null && !r.evidence)).toBe(true); expect(Object.values(n.exceptions).every(d => d.disposition === 'finding')).toBe(true);
    for (const t of ENG_TYPES) { const c = structuredClone(n); c.engagement.type = t.id; expect(evaluate(c).ready).toBe(false); }
  });
  it('keeps findings and the last rating, also when a spot check came in between', () => {
    expect(n.findings).toEqual(old.findings); const rated = evaluate(old).states.find(s => s.effective !== null)!; expect(n.ratings[rated.ctrl.id].previous).toBe(rated.effective);
    const spot = structuredClone(n); spot.engagement.type = 'spot'; expect(followOn(spot, evaluate(spot)).ratings[rated.ctrl.id].previous).toBe(rated.effective);
  });
});

describe('calculations', () => {
  const r = (id: string, parentId: string, sameEntity: string, planned: number) => ({ id, parentId, name: id, sameEntity, commonStructure: 'no', procurementPayment: 'no', planned, transferred: null, liquidated: null, fee: null, conditions: '', dueDiligence: '', screened: '', audit: '' }) as unknown as Recipient;
  it('does not count the partner’s own branch as a step of forwarding', () => {
    const c = newCase({ type: 'full' }); c.contribution.ceiling = 1000; c.forwarding = [r('branch', '', 'yes', 500), r('org', 'branch', 'no', 400), r('village', 'org', 'no', 100)];
    const t = forwardingTree(c); expect([t.maxStep, t.firstPlanned, t.firstShare, t.onwardPlanned, t.reachesImplementers]).toEqual([2, 400, 0.4, 100, 400]);
  });
  it('sees cash that the books say should not be there', () => {
    const c = newCase({ type: 'followup' }), k = { location: '', date: '', custodian: '', counter: '', vouchers: null }; c.testing.cash = [{ id: 'a', book: 0, cash: 500, ...k }, { id: 'b', book: 0, cash: 0, ...k }, { id: 'c', book: 100, cash: 98, ...k }];
    expect(testingStats(c).cash.map(x => x.flag)).toEqual(['Critical', 'OK', 'High']); expect(evaluate(c).exceptions.filter(e => e.id.startsWith('cash:')).map(e => e.id)).toEqual(['cash:a', 'cash:c']);
  });
  it('draws without repeats and never outside the list', () => { for (let p = 1; p < 300; p += 13) { const s = sampleNumbers(p, 25, `s${p}`); expect(new Set(s).size).toBe(Math.min(25, p)); expect(s.every(x => x >= 1 && x <= p)).toBe(true); } });
  it('does not accept a closed action without proof and a name', () => {
    const c = demoCase(), a = c.actions[0]; a.status = 'Closed – verified'; a.verifier = ''; expect(closedLoosely(a)).toBe(true); expect(evaluate(c).checks.find(x => x.id === 'findings')!.ok).toBe(false);
    Object.assign(a, { implementationEvidence: 'Bank statement', verifier: 'Controller', verificationDate: '2026-05-01' }); expect(closedLoosely(a)).toBe(false);
  });
  it('keeps its promises whatever the answers are', () => {
    let s = 7; const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648, pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)], GOOD = ['APPROVE', 'CONDITIONAL', 'SATISFACTORY', 'SATISFACTORY_ACTIONS'];
    for (let i = 0; i < 400; i++) { const c: Case = i % 3 ? newCase() : demoCase(); c.engagement.type = pick(ENG_TYPES).id;
      for (const g of GATE) c.gate[g.id] = { status: pick(['yes', 'yes', 'yes', 'no', '', 'na', 'pending'] as const), note: pick(['', 'x']) };
      for (const f of CONTEXT_FACTORS) c.context.scores[f.id] = { score: pick([1, 2, 3, 4, null]), unknown: rnd() < .1, note: pick(['', 'x']) };
      for (const k of controlsOf(c)) if (rnd() < .95) c.ratings[k.id] = { design: pick([1, 2, 3, 4, 5, null]), oe: pick([1, 2, 3, 4, 5, 'nt' as const, null]), evidence: pick(['verified', 'partly', 'asserted', 'notprovided', 'na', 'scope', ''] as const), refs: pick([[], [{ doc: 'D01', location: 'p 1' }]]), observation: pick(['', 'y']), testRef: '', self: null, previous: null, naReason: pick(['', 'z']), naApprover: pick(['', 'z']), naDate: pick(['', '2026-01-01']), scopeReason: pick(['', 'q']) };
      const ev = evaluate(c); steps(c, ev); nextStep(c, ev); if (GOOD.includes(ev.verdict)) expect(ev.ready).toBe(true); expect(ev.domains.reduce((a, d) => a + d.inScope, 0)).toBe(ev.states.filter(x => x.inScope).length);
      for (const x of ev.states) if (x.effective !== null) { expect(x.effective).toBeGreaterThanOrEqual(1); expect(x.effective).toBeLessThanOrEqual(x.evidenceUsed === 'asserted' ? 2 : x.evidenceUsed === 'partly' ? 3 : 5); } }
  }, 20000);
});
