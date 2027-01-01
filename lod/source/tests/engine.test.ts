import { CAPACITY } from '../src/engine/org';
import { describe, expect, it } from 'vitest';
import { spotStats } from '../src/engine/spot';
import { applies, contextResult, controlState, domainResult, emptyRating } from '../src/engine/assess';
import { CONTEXT_FACTORS, GATE } from '../src/engine/defaults';
import { evaluate, exceptions, readiness } from '../src/engine/decide';
import { CONTROL, CONTROLS } from '../src/engine/library';
import { auditAlerts, corruptionMap, disbursement, forwardingTree } from '../src/engine/modules';
import { fingerprint, newCase, stable, uid } from '../src/engine/newCase';
import type { Case, Rating } from '../src/engine/types';

const doc = { id: 'D01', title: 'Finance manual', type: 'Policy', date: '2026-01-01', source: 'Partner', received: '2026-02-01', classification: 'Normal', note: '' };
const good = (n = 4): Rating => ({ ...emptyRating(), design: n, oe: n, evidence: 'verified', refs: [{ doc: 'D01', location: 'p. 3' }], observation: 'Tested', parts: Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => [`p${i}`, 'yes' as const])), tested: { of: 10, n: 10, bad: 0, what: '' } });

function base(type: Case['engagement']['type'] = 'full'): Case {
  const c = newCase({ type, partner: 'Example NGO', controller: 'Controller' });
  c.partner.legalForm = 'NGO'; c.partner.type = '23000'; c.contribution.supportForm = 'C01'; c.partner.ownership = 'Members'; c.contribution.ceiling = 10_000_000;
  c.engagement.modules.forwarding = 'no'; c.evidence.push(doc);
  c.org = { posts: { lead: { posts: 1, filled: 1 }, finance: { posts: 2, filled: 2 } }, vacant: '', cap: Object.fromEntries(CAPACITY.map(q => [q.id, { v: 'yes' as const, note: '' }])), practice: 'standard', why: '' };
  for (const f of CONTEXT_FACTORS) c.context.scores[f.id] = { score: 1, unknown: false, note: '' };
  return c;
}
function complete(c: Case, rating = 4) {
  for (const ctrl of CONTROLS) if (applies(ctrl, c)) c.ratings[ctrl.id] = good(rating);
  for (const g of GATE) c.gate[g.id] = { status: 'yes', note: '' };
  c.risks.push({ id: 'R-01', domain: 'F', source: '', name: 'Partner may underspend', description: 'Cause → event → consequence', likelihood: 2, consequence: 2, response: 'Accept and monitor', measure: 'Controller reviews report', owner: 'Controller', when: 'Annually', status: '' });
  c.followUp.push({ what: 'Annual audit', how: 'Audit review', who: 'Controller', when: 'Annually' });
  return c;
}

describe('reviewer 3.1 — no approval on an incomplete assessment', () => {
  it('one control rated 5 and the rest blank never gives approval', () => {
    const c = base();
    c.ratings['F.03'] = good(5);
    const ev = evaluate(c);
    expect(ev.overall).toBe('incomplete');
    expect(['APPROVE', 'CONDITIONAL']).not.toContain(ev.verdict);
    expect(ev.verdict).toBe('INCOMPLETE');
  });
  it('an open gate blocks a positive recommendation', () => {
    const c = complete(base());
    c.gate.funds = { status: 'pending', note: '' };
    expect(evaluate(c).verdict).toBe('INCOMPLETE');
  });
  it('gate items cannot all be set to N/A', () => {
    const c = complete(base());
    for (const g of GATE) c.gate[g.id] = { status: 'na', note: 'n/a' };
    expect(readiness(c).find(x => x.id === 'gate')?.ok).toBe(false);
  });
  it('a complete, adequate assessment recommends approval', () => {
    const ev = evaluate(complete(base()));
    expect(ev.checks.filter(x => !x.ok)).toEqual([]);
    expect(ev.verdict).toBe('APPROVE');
  });
  it('an open condition precedent turns approval into conditional approval', () => {
    const c = complete(base());
    c.findings.push({ id: 'F-01', controls: ['F.01'], title: 't', criteria: '', condition: 'c', cause: '', consequence: '', amount: null, severity: 'Medium', decision: { text: '', by: '', date: '' } });
    c.actions.push({ id: 'A-01', findingId: 'F-01', type: 'cp', text: 'Update manual', owner: 'Partner', donorOfficer: '', originalDue: '2027-01-31', revisedDue: '', extensionReason: '', status: 'Open', implementationEvidence: '', verificationProcedure: '', verifier: '', verificationDate: '', closureNote: '', residualExposure: '', acceptanceAuthority: '' });
    expect(evaluate(c).verdict).toBe('CONDITIONAL');
  });
});

describe('reviewer 3.2 — critical findings block every engagement type', () => {
  const crit = (c: Case, status = 'Open', decided = false) => {
    c.findings.push({ id: 'F-09', controls: ['P.02'], title: 'Contract to a board member without competition', criteria: 'x', condition: 'x', cause: '', consequence: '', amount: 500000, severity: 'Critical', decision: decided ? { text: 'Reported; disbursement held', by: 'Head of Development Cooperation', date: '2026-12-01' } : { text: '', by: '', date: '' } });
    c.actions.push({ id: uid('A-'), findingId: 'F-09', type: 'report', text: 'Report to investigation group', owner: 'Controller', donorOfficer: '', originalDue: '2026-12-31', revisedDue: '', extensionReason: '', status, implementationEvidence: '', verificationProcedure: '', verifier: '', verificationDate: '', closureNote: '', residualExposure: '', acceptanceAuthority: '' });
    return c;
  };
  it('appraisal with otherwise adequate ratings escalates', () => expect(evaluate(crit(complete(base()))).verdict).toBe('ESCALATE'));
  it('follow-up escalates too', () => expect(evaluate(crit(complete(base('followup')))).verdict).toBe('ESCALATE'));
  it('a recorded management decision lifts the block but is disclosed', () => {
    const ev = evaluate(crit(complete(base()), 'Open', true));
    expect(ev.verdict).not.toBe('ESCALATE');
    expect(ev.reasons.join(' ')).toMatch(/recorded management decision/);
  });
  it('a verified-closed critical finding no longer counts', () => expect(evaluate(crit(complete(base('followup')), 'Closed – verified')).verdict).not.toBe('ESCALATE'));
});

describe('reviewer 3.3 and 3.4 — applicability and evidence are enforced', () => {
  it('a floor control set to N/A without an authorised exception stays in scope', () => {
    const c = base();
    c.ratings['F.03'] = { ...emptyRating(), evidence: 'na', naReason: 'Small partner' };
    const s = controlState(CONTROL['F.03'], c);
    expect(s.inScope).toBe(true); expect(s.status).toBe('unaddressed'); expect(s.issues.length).toBe(1);
    c.ratings['F.03'] = { ...c.ratings['F.03'], naApprover: 'Head of Development Cooperation', naDate: '2026-12-01' };
    expect(controlState(CONTROL['F.03'], c).inScope).toBe(false);
  });
  it('N/A on a standard control needs a reason', () => {
    const c = base();
    c.ratings['F.01'] = { ...emptyRating(), evidence: 'na' };
    expect(controlState(CONTROL['F.01'], c).status).toBe('unaddressed');
  });
  it('"verified" without a located document is treated as asserted and capped at 2', () => {
    const c = base();
    c.ratings['F.01'] = { ...emptyRating(), design: 5, oe: 5, evidence: 'verified' };
    const s = controlState(CONTROL['F.01'], c);
    expect(s.effective).toBe(2); expect(s.issues[0]).toMatch(/Verified needs/);
  });
  it('the weakest dimension decides: good design, poor operation', () => {
    const c = base();
    c.ratings['F.05'] = { ...good(), design: 5, oe: 2 };
    expect(controlState(CONTROL['F.05'], c).effective).toBe(2);
  });
  it('untestable operating effectiveness caps at 3', () => {
    const c = base();
    c.ratings['F.05'] = { ...good(5), oe: 'nt' };
    expect(controlState(CONTROL['F.05'], c).effective).toBe(3);
  });
});

describe('reviewer 4.2 — averages cannot hide a failed critical control', () => {
  it('procurement with competition rated 1 is inadequate even with a high average', () => {
    const c = complete(base(), 5);
    c.ratings['P.02'] = good(1);
    const d = domainResult('P', c);
    expect(d.average).toBeGreaterThan(3.5);
    expect(d.conclusion).toBe('inadequate');
    expect(evaluate(c).verdict).toBe('NOT_RECOMMENDED');
  });
});

describe('modules', () => {
  it('corruption map needs every linked control before "strong" (reviewer 10.3)', () => {
    const c = base();
    c.ratings['F.03'] = good(5);
    expect(corruptionMap(c).find(l => l.id === 'sod')?.cov).toBe('partial');
  });
  it('forwarding is not double counted across levels (reviewer 11)', () => {
    const c = base(); c.engagement.modules.forwarding = 'yes';
    const r = (id: string, parentId: string, planned: number) => ({ id, parentId, name: id, legalForm: '', country: '', relationship: '', sameEntity: 'no', commonStructure: 'no', procurementPayment: 'no', planned, transferred: null, liquidated: null, fee: null, conditions: 'yes', dueDiligence: 'yes', ddDate: '', screened: 'yes', audit: 'Annual', auditReceived: '', risk: '', openFindings: '', nextMonitoring: '' });
    c.forwarding = [r('A', '', 6_000_000), r('B', 'A', 4_000_000)];
    const t = forwardingTree(c);
    expect(t.firstShare).toBeCloseTo(0.6); expect(t.onwardPlanned).toBe(4_000_000); expect(t.reachesImplementers).toBe(6_000_000); expect(t.maxStep).toBe(2);
  });
  it('flags an engagement that says "no forwarding" when recipients forward', () => {
    const c = base();
    c.forwarding = [{ id: 'X', parentId: '', name: 'X', legalForm: '', country: '', relationship: '', sameEntity: 'no', commonStructure: 'no', procurementPayment: 'no', planned: 1, transferred: null, liquidated: null, fee: null, conditions: '', dueDiligence: '', ddDate: '', screened: '', audit: '', auditReceived: '', risk: '', openFindings: '', nextMonitoring: '' }];
    expect(exceptions(c).some(e => e.id === 'fwd:mismatch')).toBe(true);
  });
  it('a voucher with blank attributes is not counted as tested (reviewer 12.2)', () => {
    const c = base();
    c.testing.txns = [{ id: 't1', voucher: 'V1', date: '', payee: '', line: '', amount: 100, basis: '', attrs: ['pass', 'pass', 'pass', 'pass', 'pass', 'fail'], questioned: null, findingId: '' },
      { id: 't2', voucher: 'V2', date: '', payee: '', line: '', amount: 100, basis: '', attrs: [], questioned: null, findingId: '' }];
    const s = spotStats(c);
    expect(s.complete).toBe(1); expect(s.incomplete).toBe(1); expect(s.rate).toBe(1);
    expect(readiness(c).find(x => x.id === 'testing')?.ok).toBe(false);
  });
  it('audit recurrence is an alert until the controller classifies it (reviewer 12.4)', () => {
    const c = base();
    c.audits.observations = [{ id: 'o1', fy: 2024, category: 'Procurement violations', text: '', priority: 'High', response: '', status: '', recurrence: '' },
      { id: 'o2', fy: 2025, category: 'Procurement violations', text: '', priority: 'High', response: '', status: '', recurrence: '' }];
    expect(auditAlerts(c).filter(a => a.alert).length).toBe(1);
    expect(exceptions(c).some(e => e.id === 'aud:alert:o2')).toBe(true);
    c.audits.observations[1].recurrence = 'unrelated';
    expect(exceptions(c).some(e => e.id.startsWith('aud:'))).toBe(false);
  });
  it('disbursement readiness', () => {
    const t = (a: Record<string, string>) => ({ id: 'x', label: 'T2', amount: null, date: '', note: '', answers: Object.fromEntries(Object.entries(a).map(([k, v]) => [k, { a: v, note: '' }])) });
    const all = (v: string) => ({ accounted: v, conditions: v, critical: v, bank: v, advances: v, cash: v, audit: v, forecast: v });
    expect(disbursement(t(all('yes'))).code).toBe('proceed');
    expect(disbursement(t({ ...all('yes'), cash: 'no' })).code).toBe('conditions');
    expect(disbursement(t({ ...all('yes'), bank: 'no' })).code).toBe('defer');
    expect(disbursement(t({ ...all('yes'), critical: 'no' })).code).toBe('escalate');
    expect(disbursement(t({ accounted: 'yes' })).code).toBe('pending');
  });
});

describe('scope and context', () => {
  it('partial context gives no level; an override needs a reason (reviewer 15.13–14)', () => {
    const c = base(); c.context.scores.amount = { score: null, unknown: false, note: '' };
    expect(contextResult(c).level).toBeNull();
    c.context.override = { level: 'Low', reason: '' };
    expect(contextResult(c).overrideInvalid).toBe(true);
  });
  it('the MFI control does not depend on the country overlay; country controls do (reviewer 15.15)', () => {
    const c = base(); c.engagement.overlay = 'None'; c.engagement.modules.mfi = true;
    expect(applies(CONTROL['F.23'], c)).toBe(true);
    expect(applies(CONTROL['R.01'], c)).toBe(false);
  });
  it('a simplified appraisal includes every floor control (reviewer 16.2)', () => {
    const c = base('simplified'); c.engagement.modules.forwarding = 'yes';
    for (const ctrl of CONTROLS.filter(x => x.tier === 'floor')) expect(applies(ctrl, c)).toBe(true);
  });
  it('extended controls only at high context or by choice', () => {
    const c = base();
    for (const id of ['F.11', 'F.18', 'F.21', 'D.05']) expect(applies(CONTROL[id], c), id).toBe(true); // money controls are always asked
    expect(applies(CONTROL['F.22'], c)).toBe(false);
    c.engagement.depthChoice = 'extended';
    expect(applies(CONTROL['F.22'], c)).toBe(true);
  });
  it('a domain override needs reason, approver and date', () => {
    const c = complete(base(), 5); c.ratings['P.02'] = good(1);
    c.overrides.P = { conclusion: 'conditions', reason: 'Isolated case', approver: '', date: '' };
    expect(domainResult('P', c).conclusion).toBe('inadequate');
    expect(readiness(c).find(x => x.id === 'overrides')?.ok).toBe(false);
    c.overrides.P = { conclusion: 'conditions', reason: 'Isolated case', approver: 'Head of Development Cooperation', date: '2026-12-01' };
    expect(domainResult('P', c).conclusion).toBe('conditions');
  });
});

describe('integrity', () => {
  it('fingerprint ignores key order and the log', async () => {
    const c = base(); const d = structuredClone(c); d.log.push({ at: 'x', who: 'y', what: 'z' });
    expect(await fingerprint(c)).toBe(await fingerprint(d));
    expect(stable({ b: 1, a: 2 })).toBe(stable({ a: 2, b: 1 }));
  });
  it('fingerprint survives a copy with a new id but catches any change of content', async () => {
    const c = base(); const copy = structuredClone(c); copy.id = 'other';
    expect(await fingerprint(copy)).toBe(await fingerprint(c));
    const edited = structuredClone(c); edited.partner.name = 'Changed';
    expect(await fingerprint(edited)).not.toBe(await fingerprint(c));
  });
  it('library: every floor and critical control has an authority and a source', () => {
    for (const c of CONTROLS) { expect(c.authority).toBeTruthy(); expect(c.source).toBeTruthy(); }
  });
});
