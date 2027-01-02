// The guided process: five steps, how far each has come, and the one thing to do next.
// Reads the evaluation only; it never changes a rating, a conclusion or a verdict.
import { contextNeeded, gateNeeded } from './assess';
import { exceptionDone, findingOpen, type Check, type Evaluation } from './decide';
import { CONTEXT_FACTORS, engType } from './defaults';
import { orgFacts, orgUsed } from './org';
import { ownUsed } from './own';
import { spotStats } from './spot';
import type { Case } from './types';

export type StepId = 'setup' | 'controls' | 'checks' | 'resolve' | 'conclude';
export type StepStatus = 'todo' | 'active' | 'done' | 'optional';
export interface Section { view: string; label: string; optional?: boolean }
export interface Step { id: StepId; n: number; label: string; about: string; sections: Section[]; status: StepStatus; detail: string; progress: number | null; open: Check[] }

const CHECK_STEP: Record<string, StepId> = {
  info: 'setup', org: 'setup', gate: 'setup', context: 'setup', controls: 'controls', integrity: 'controls', floors: 'controls', testing: 'checks', sample: 'checks',
  exceptions: 'resolve', critical: 'resolve', findings: 'resolve', risks: 'resolve', plan: 'conclude', overrides: 'conclude', qa: 'conclude',
};
const ORDER: StepId[] = ['setup', 'controls', 'checks', 'resolve', 'conclude'];
const LEFT: Record<string, string> = { critical: 'Critical finding open', findings: 'Findings to complete', risks: 'Risks to fill in' };
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export interface Tool { view: string; label: string; about: string; fits: boolean }
/** The specialist checks, with those that fit this assessment first. */
export function tools(c: Case): Tool[] {
  const t = engType(c.engagement.type), m = c.engagement.modules;
  const all: Tool[] = [
    { view: 'forwarding', label: 'Forwarding of funds', about: 'Who receives the money after the partner, and is each of them checked?', fits: m.forwarding === 'yes' || c.forwarding.length > 0 },
    { view: 'audits', label: 'Audits', about: 'What did the last two audits and management letters say, and does anything come back? Upload the reports and Lod fills in what it finds.', fits: true },
    { view: 'budget', label: 'Budget', about: 'Are there costs the donor does not fund, or lines that are missing?', fits: !!t?.appraisal },
    { view: 'finance', label: 'Financial health', about: 'Can the partner pay its bills over the coming months?', fits: t?.id === 'full' || t?.id === 'auditreview' || t?.id === 'followup' },
    { view: 'testing', label: 'Spot check', about: 'Follow the money to real invoices, goods, people and activities. A short quiz tells you where to look, and Lod can pick the payments from the ledger.', fits: true },
    { view: 'delivery', label: 'Delivery', about: 'Does spending match what was actually delivered?', fits: m.delivery || t?.id === 'followup' || t?.id === 'completion' },
    { view: 'map', label: 'Corruption map', about: 'Where could money be stolen, and do the controls there hold? Filled in from your ratings.', fits: true },
  ];
  return [...all.filter(x => x.fits), ...all.filter(x => !x.fits)];
}

export function steps(c: Case, ev: Evaluation): Step[] {
  const appraisal = !!engType(c.engagement.type)?.appraisal;
  const open = (id: StepId) => ev.checks.filter(x => !x.ok && CHECK_STEP[x.id] === id);
  const total = (id: StepId) => ev.checks.filter(x => CHECK_STEP[x.id] === id).length;
  const scope = ev.states.filter(s => s.inScope), addressed = scope.filter(s => s.status !== 'unaddressed').length;
  const flags = ev.exceptions.filter(e => !exceptionDone(c, e)).length, finds = c.findings.filter(f => findingOpen(c, f)).length;
  const o = Object.fromEntries(ORDER.map(id => [id, open(id)])) as Record<StepId, Check[]>;
  const spot = c.engagement.type === 'spot', ss = spotStats(c), tested = ss.entered > 0 || !!c.testing.population.count;
  const final = c.status === 'final';
  const setupDone = total('setup') - o.setup.length;
  const resolveNothing = !ev.exceptions.length && !c.findings.length && !c.risks.length && addressed < scope.length;
  const all: Step[] = [
    { id: 'setup', n: 1, label: 'Set up', about: contextNeeded(c) ? 'The partner, the basic requirements and the risk around them' : appraisal ? 'The partner and the agreement' : 'The partner and the period', open: o.setup,
      sections: [{ view: 'engagement', label: 'The basics' }, { view: 'project', label: 'Project and agreement (optional)', optional: true }, ...(ownUsed(c) ? [{ view: 'own', label: 'Self-assessment (optional)', optional: true }] : []), ...(orgUsed(c) ? [contextNeeded(c) ? { view: 'org', label: 'Organisation and capacity' } : { view: 'org', label: 'Organisation and capacity (optional)', optional: true }] : []), ...(appraisal ? [gateNeeded(c) ? { view: 'gate', label: 'Basic requirements' } : { view: 'gate', label: 'Basic requirements (optional)', optional: true }] : []), contextNeeded(c) ? { view: 'context', label: 'Context risk' } : { view: 'context', label: 'Context risk (optional)', optional: true }],
      status: !o.setup.length ? 'done' : 'active', progress: setupDone / total('setup'), detail: !o.setup.length ? 'Done' : `${setupDone} of ${total('setup')} parts done` },
    { id: 'controls', n: 2, label: 'Rate controls', about: 'Topic by topic: ask the questions, then rate', open: o.controls, sections: [{ view: 'controls', label: 'Controls' }, { view: 'deep', label: '' }],
      status: scope.length && !o.controls.length ? 'done' : addressed ? 'active' : 'todo', progress: scope.length ? addressed / scope.length : 0,
      detail: !scope.length ? 'Choose the type of assessment first' : addressed < scope.length ? `${addressed} of ${scope.length} answered` : o.controls.length ? 'Some need better evidence' : `All ${scope.length} answered` },
    { id: 'checks', n: 3, label: 'Extra checks', about: 'A spot check, forwarding, audits and budget, where they matter', open: o.checks, sections: [{ view: 'checks', label: 'Extra checks' }],
      status: o.checks.length ? (tested ? 'active' : 'todo') : total('checks') ? 'done' : 'optional', progress: null, detail: o.checks.length ? (tested ? 'Spot check not finished' : 'Spot check needed') : total('checks') ? 'Spot check finished' : 'Use the ones that fit' },
    { id: 'resolve', n: 4, label: 'Decide what to do', about: 'Red flags, findings, the action plan and risks', open: o.resolve,
      sections: [{ view: 'exceptions', label: 'Red flags' }, { view: 'findings', label: 'Findings' }, { view: 'plan', label: 'Action plan' }, { view: 'risks', label: 'Risks' }, { view: 'disbursement', label: 'Disbursement' }],
      status: resolveNothing ? 'todo' : o.resolve.length ? 'active' : 'done', progress: null,
      detail: flags ? `${plural(flags, 'red flag')} to decide on` : resolveNothing ? 'Fills up as you work' : o.resolve.length ? LEFT[o.resolve[0].id] ?? 'Not complete' : finds ? `${plural(finds, 'finding')} to follow up` : 'Done' },
    { id: 'conclude', n: 5, label: 'Conclude', about: 'The recommendation, the report and the sign-off', open: o.conclude,
      sections: [{ view: 'conclusions', label: 'Result' }, { view: 'analysis', label: 'Analysis' }, { view: 'outputs', label: 'Lists to copy' }, { view: 'report', label: 'Report' }],
      status: final ? 'done' : ev.ready ? 'active' : 'todo', progress: null, detail: final ? 'Final and locked' : ev.ready ? 'Ready to finalise' : `${plural(ev.checks.filter(x => !x.ok).length, 'thing')} left` },
  ];
  if (!spot) return all;
  // A spot check has no rating of controls. The items are the work.
  return all.filter(s => s.id !== 'controls').map((s, i) => ({ ...s, n: i + 1,
    ...(s.id === 'checks' ? { label: 'Spot check', about: 'Find out where to look, pick payments, and see the real thing behind each one', sections: [{ view: 'testing', label: 'Spot check' }, { view: 'checks', label: 'Other checks' }], progress: ss.need ? Math.min(1, ss.tested / ss.need) : null,
      detail: !tested ? 'Find out where to look' : ss.incomplete ? `${ss.complete} of ${ss.entered} items finished` : s.status === 'done' ? `All ${ss.entered} items finished` : `${ss.tested} of ${ss.need} payments checked` } : {}),
    ...(s.id === 'resolve' && !c.findings.length && !ev.exceptions.length && !c.risks.length ? { status: ss.complete && !o.checks.length ? 'done' as const : 'todo' as const, detail: ss.complete && !o.checks.length ? 'Nothing to decide' : 'Fills up as you work' } : {}),
    ...(s.id === 'conclude' ? { sections: s.sections.filter(x => x.view !== 'analysis') } : {}) }));
}

export interface Next { title: string; text: string; button: string; view: string; sub?: string; mode?: string }
export function nextStep(c: Case, ev: Evaluation): Next {
  if (c.status === 'final') return { title: 'This assessment is final', text: 'It is locked. Open the report to print it or save it as a PDF.', button: 'Open the report', view: 'report' };
  if (!c.engagement.type) return { title: 'Choose the type of assessment', text: 'It decides which controls you will be asked about.', button: 'Choose the type', view: 'engagement' };
  if (ev.verdict === 'REJECT_GATE') return { title: 'A basic requirement is not met', text: 'You can stop here. The recommendation is rejection, whatever else you find.', button: 'See the result', view: 'conclusions' };
  if (ev.verdict === 'ESCALATE') return { title: 'Report the critical finding', text: 'Report it first, then record the management decision on the finding. Nothing else can move until then.', button: 'Open the finding', view: 'findings', sub: ev.openCritical[0]?.id };
  const open = ev.checks.filter(x => !x.ok).sort((a, b) => ORDER.indexOf(CHECK_STEP[a.id]) - ORDER.indexOf(CHECK_STEP[b.id]));
  const x = open[0];
  if (!x) return { title: 'Everything is in place', text: 'Read the recommendation, then finalise the assessment.', button: 'Review and finalise', view: 'conclusions' };
  switch (x.id) {
    case 'info': return { title: 'Fill in the basics', text: x.detail + '.', button: 'Continue', view: 'engagement' };
    case 'org': return { title: 'Describe the organisation', text: 'Its posts and vacancies, its capacity, and the level of practice that fits it.', button: 'Continue', view: 'org' };
    case 'gate': return { title: 'Check the basic requirements', text: 'A few yes-or-no questions. If one answer is no, the assessment can stop there.', button: 'Continue', view: 'gate' };
    case 'context': { const n = CONTEXT_FACTORS.filter(f => !c.context.scores[f.id]?.score && !(c.context.scores[f.id]?.unknown && c.context.scores[f.id].note.trim())).length;
      return { title: 'Describe the context risk', text: n ? `${plural(n, 'question')} left. The answers set how deep the assessment goes.` : 'Your own risk level needs a reason.', button: 'Continue', view: 'context' }; }
    case 'controls': { const todo = ev.states.filter(s => s.inScope && s.status === 'unaddressed'), key = todo.find(s => s.ctrl.tier !== 'standard'), s = key ?? todo[0];
      return { title: key ? 'Rate the key controls' : 'Rate the remaining controls', text: key ? `${plural(todo.filter(t => t.ctrl.tier !== 'standard').length, 'key control')} left. Start with these: one that fails decides its whole topic.` : `${plural(todo.length, 'control')} left. The key controls are done.`, button: 'Rate the next one', view: 'controls', sub: s.ctrl.id, mode: key ? 'key' : undefined }; }
    case 'integrity': { const s = ev.states.find(t => t.issues.length && (t.inScope || t.status === 'na')); return { title: 'Complete the evidence', text: 'Some ratings lack a document, a place in it or a reason.', button: 'Fix the next one', view: 'controls', sub: s?.ctrl.id }; }
    case 'floors': { const s = ev.states.find(t => t.inScope && t.ctrl.tier === 'floor' && !(t.status === 'rated' && (t.evidenceUsed === 'verified' || t.evidenceUsed === 'partly')));
      return { title: 'Find evidence for the floor controls', text: `${x.detail}. These cannot rest on the partner's word.`, button: 'Open the next one', view: 'controls', sub: s?.ctrl.id, mode: 'key' }; }
    case 'testing': case 'sample': return { title: 'Continue the spot check', text: x.detail + '.', button: 'Continue', view: 'testing' };
    case 'exceptions': return { title: 'Decide on the red flags', text: `${x.detail}. Say what each one means for the assessment.`, button: 'Continue', view: 'exceptions' };
    case 'findings': return { title: 'Complete the findings', text: `${x.detail}. Each finding needs a severity and at least one action with an owner and a deadline.`, button: 'Continue', view: 'findings' };
    case 'risks': return { title: 'Fill in the risk register', text: x.detail + '.', button: 'Continue', view: 'risks' };
    case 'plan': return { title: 'Plan the follow-up', text: 'Say what will be followed up, how and by whom.', button: 'Continue', view: 'conclusions' };
    default: return { title: x.label, text: x.detail, button: 'Continue', view: x.view };
  }
}

/** Answers that follow from figures already entered. Offered, never filled in. */
export function contextSuggestion(c: Case, factor: string): number | null {
  const { donorAnnual: g, partnerIncome: inc } = c.contribution;
  if (factor === 'amount' && g) return g < 2e6 ? 1 : g <= 1e7 ? 2 : g <= 3e7 ? 3 : 4;
  if (factor === 'share' && g && inc) { const s = g / inc; return s < 0.25 ? 1 : s <= 0.5 ? 2 : s <= 0.75 ? 3 : 4; }
  if (factor === 'staff') { const f = orgFacts(c), at = (id: string) => f.rows.find(r => r.id === id); return !at('lead') || !at('finance') ? null : at('lead')!.vacant || at('finance')!.vacant ? 4 : !f.vacant && f.rows.every(r => r.vacant !== null) ? 1 : null; }
  if (factor === 'forwarding' && c.engagement.modules.forwarding === 'no') return 1;
  return null;
}
