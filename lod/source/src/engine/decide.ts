// Exceptions register, readiness checks, verdict, outputs and the decision summary.
import { allDomains, allStates, CONCLUSION_LABEL, contextNeeded, contextResult, gateNeeded, overallConclusion, weighs, type Conclusion, type CtrlState, type DomainResult } from './assess';
import { ACTION_TYPES, CLOSED, CONTEXT_FACTORS, ELIGIBILITY, engType, GATE, MUSTS, PAYROLL_TESTS } from './defaults';
import { orgLabel, orgType, supportLabel, supportType } from './dac';
import { CONTROL, DOMAIN, newQuestions } from './library';
import { auditAlerts, corruptionMap, deliveryCheck, disbursement, finIndicators, forwardingTree, testingStats } from './modules';
import { failed, hasProblem, isDone, isNamed, nameOf, problemShort, problemText, spotItems, spotLimit, spotStats } from './spot';
import { SPOT } from './spotAreas';
import { CAP_RESULT, capacity, orgFacts, orgMissing, orgOf, orgUsed } from './org';
import { today } from './newCase';
import type { Action, Case, Finding } from './types';

export { today } from './newCase';

// ── Exceptions (red flags from every module) ──────────────────────────
export interface Exception { id: string; view: string; source: string; text: string; weight: 'high' | 'medium'; sub?: string; /** For the finding, if it becomes one. */ condition?: string; amount?: number | null; controls?: string[] }
export function exceptions(c: Case, states: CtrlState[] = allStates(c)): Exception[] {
  const out: Exception[] = [];
  const add = (id: string, view: string, source: string, text: string, weight: 'high' | 'medium' = 'medium') => out.push({ id, view, source, text, weight });
  for (const f of CONTEXT_FACTORS) if (c.context.scores[f.id]?.score === 4) add(`ctx:${f.id}`, 'context', 'Context', `${f.label}: rated Very high`);
  const appraisal = engType(c.engagement.type)?.appraisal;
  if (appraisal) {
    for (const e of ELIGIBILITY) if (c.budget.items[e.id]?.found === 'yes') add(`budget:${e.id}`, 'budget', 'Budget screen', `Ineligible or restricted item: ${e.label}`, 'high');
    for (const m of MUSTS) if (c.budget.musts[m.id] === 'no') add(`must:${m.id}`, 'budget', 'Budget screen', `Missing budget line: ${m.label}`);
  }
  const org = orgOf(c);
  if (org) {
    const f = orgFacts(c), at = (id: string) => f.rows.find(r => r.id === id), k = capacity(c);
    if (k.result === 'low') out.push({ id: 'org:low', view: 'org', source: 'Organisation', text: 'The administrative capacity is not enough yet for this grant', weight: 'high', controls: ['F.16'], condition: k.weak.map(q => `${q.label}: ${org.cap[q.id].v === 'no' ? 'not enough' : 'only just enough'}${org.cap[q.id].note.trim() ? `. ${org.cap[q.id].note.trim()}` : ''}`).join('\n') });
    if (at('finance')?.filled === 0) out.push({ id: 'org:finance', view: 'org', source: 'Organisation', text: 'Nobody is in post in finance', weight: 'high', controls: ['O.08', 'F.16'], condition: org.vacant });
    for (const [id, name] of [['lead', 'management'], ['finance', 'finance']]) if (at(id)?.vacant && at(id)!.filled && !org.vacant.trim()) out.push({ id: `org:vacant:${id}`, view: 'org', source: 'Organisation', text: `A post in ${name} is vacant, and it is not recorded who does the work`, weight: 'medium', controls: ['O.08'] });
  }
  // A weak answer on harassment does not decide the recommendation, but somebody has to take a stand on it.
  const harm = states.find(s => s.ctrl.id === 'W.08' && s.status === 'rated'), h = c.ratings['W.08'];
  if (harm && ([h.design, h.oe].some(x => typeof x === 'number' && x <= 2) || harm.partCap === 2)) out.push({ id: 'culture:harm', view: 'controls', sub: 'W.08', source: 'Working culture', text: 'Staff do not have a safe way to deal with bullying or harassment', weight: 'high', controls: ['W.08'], condition: h.observation.trim() });
  if (harm && (harm.effective as number) <= 2 && Math.min(c.ratings['W.08'].design ?? 5, c.ratings['W.08'].oe === 'nt' ? 5 : c.ratings['W.08'].oe ?? 5) <= 2) out.push({ id: 'culture:harm', view: 'controls', sub: 'W.08', source: 'Working culture', text: 'Staff do not have a safe way to deal with bullying or harassment', weight: 'high', controls: ['W.08'], condition: c.ratings['W.08'].observation.trim() });
  const fw = forwardingTree(c);
  if (fw.mismatch) add('fwd:mismatch', 'forwarding', 'Forwarding', fw.mismatch, 'high');
  if (fw.unclassified) add('fwd:unclassified', 'forwarding', 'Forwarding', `${fw.unclassified} recipient(s) not yet classified`);
  if (fw.maxStep > 1) add('fwd:steps', 'forwarding', 'Forwarding', `Funds pass ${fw.maxStep} steps — more than one step needs specific justification`, 'high');
  if (fw.cycles.length) add('fwd:cycle', 'forwarding', 'Forwarding', `Circular parent links: ${fw.cycles.join(', ')}`, 'high');
  for (const n of fw.nodes.filter(n => n.cls === 'forwarding')) {
    const nm = n.r.name || n.r.id;
    if (n.r.conditions !== 'yes') add(`fwd:cond:${n.r.id}`, 'forwarding', 'Forwarding', `${nm}: the donor's conditions not confirmed in the agreement`, 'high');
    if (n.r.dueDiligence !== 'yes') add(`fwd:dd:${n.r.id}`, 'forwarding', 'Forwarding', `${nm}: no due diligence by the partner`, 'high');
    if (n.r.screened !== 'yes') add(`fwd:scr:${n.r.id}`, 'forwarding', 'Forwarding', `${nm}: not screened against sanctions lists`, 'high');
    if (!n.r.audit.trim()) add(`fwd:aud:${n.r.id}`, 'forwarding', 'Forwarding', `${nm}: no audit arrangement`);
    if (n.outstanding > 0) add(`fwd:out:${n.r.id}`, 'forwarding', 'Forwarding', `${nm}: ${fmt(n.outstanding)} transferred but not yet accounted for`);
  }
  for (const y of c.audits.years) {
    const label = `Audit ${y.fy ?? ''}`.trim();
    if (['Qualified', 'Adverse', 'Disclaimer'].includes(y.opinion)) add(`aud:op:${y.id}`, 'audits', 'Audits', `${label}: ${y.opinion.toLowerCase()} opinion`, 'high');
    if (y.letter === 'no') add(`aud:ml:${y.id}`, 'audits', 'Audits', `${label}: no management letter`, 'high');
    if (y.response === 'no') add(`aud:resp:${y.id}`, 'audits', 'Audits', `${label}: no management response`);
    if ((y.yearsSigned ?? 0) > 7) add(`aud:rot:${y.id}`, 'audits', 'Audits', `${label}: signing auditor beyond seven years`);
  }
  for (const a of auditAlerts(c)) {
    if (a.alert && !a.o.recurrence) add(`aud:alert:${a.o.id}`, 'audits', 'Audits', `${a.o.category} (${a.o.fy}) — same category as last year: classify the recurrence`);
    if (a.alert && a.confirmed) add(`aud:rec:${a.o.id}`, 'audits', 'Audits', `Recurring observation confirmed: ${a.o.category} (${a.o.fy})`, 'high');
  }
  const t = testingStats(c);
  for (const x of spotItems(c)) if (isNamed(x) && hasProblem(x)) out.push({ id: x.id, view: 'testing', sub: x.id, source: 'Spot check', text: `${SPOT[x.area].title}: ${nameOf(x)}. ${problemShort(x).replace(/^./, y => y.toUpperCase())}`, weight: 'high',
    condition: `${nameOf(x)}. ${problemText(x)}`, amount: x.questioned, controls: [...new Set(failed(x).flatMap(q => q.ctl))].filter(id => CONTROL[id]) });
  for (const k of t.cash) if (k.flag === 'High' || k.flag === 'Critical') add(`cash:${k.x.id}`, 'testing', 'Spot check', `Cash count ${k.x.location || k.x.id}: difference ${fmt(k.diff)} (${k.flag})`, 'high');
  for (const a of c.testing.assets) if (a.match === 'no') add(`asset:${a.id}`, 'testing', 'Spot check', `Asset ${a.tag || a.id} does not match the register`);
  PAYROLL_TESTS.forEach((p, i) => { if (c.testing.payroll[i]?.done === 'exception') add(`pay:${i}`, 'testing', 'Spot check', `Payroll test found exceptions: ${p}`, 'high'); });
  for (const f of finIndicators(c)) if (f.level === 'concern') add(`fin:${f.id}`, 'finance', 'Financial health', `${f.label} at a level of concern`);
  const d = deliveryCheck(c);
  if (d.flag) add('delivery:gap', 'delivery', 'Delivery', d.text, 'high');
  for (const l of corruptionMap(c, states)) if (l.cov === 'weak') add(`map:${l.id}`, 'map', 'Corruption map', `${l.locus}: weak coverage (weakest control ${l.weakest})`);
  return out;
}
export const fmt = (n: number | null | undefined) => (typeof n === 'number' ? Math.round(n).toLocaleString('en-GB') : '–');

export function exceptionDone(c: Case, e: Exception): boolean {
  const d = c.exceptions[e.id];
  if (!d || !d.disposition) return false;
  if (d.disposition === 'finding') return c.findings.some(f => f.id === d.findingId);
  if (d.disposition === 'accepted' || d.disposition === 'not') return d.note.trim().length > 0;
  return true;
}

// ── Findings and actions ──────────────────────────────────────────────
export const findingActions = (c: Case, f: Finding) => c.actions.filter(a => a.findingId === f.id);
export const findingOpen = (c: Case, f: Finding) => { const a = findingActions(c, f); return !a.length || a.some(x => !CLOSED(x.status)); };
/** Closing needs proof and a name. The partner saying that it is done is not enough. */
export const closedLoosely = (a: Action) => a.status === 'Closed – verified' ? !(a.implementationEvidence.trim() && a.verifier.trim() && a.verificationDate) : a.status === 'Closed – risk accepted' && !a.acceptanceAuthority.trim();
export const decisionRecorded = (f: Finding) => !!(f.decision.text.trim() && f.decision.by.trim() && f.decision.date);
export const openCritical = (c: Case) => c.findings.filter(f => f.severity === 'Critical' && findingOpen(c, f) && !decisionRecorded(f));
export const dueOf = (a: Action) => a.revisedDue || a.originalDue;
export const overdueDays = (a: Action, on = today()) => {
  const d = dueOf(a); if (!d || CLOSED(a.status)) return 0;
  return Math.max(0, Math.round((Date.parse(on) - Date.parse(d)) / 86400000));
};

// ── Readiness ─────────────────────────────────────────────────────────
export interface Check { id: string; label: string; ok: boolean; detail: string; view: string }
export function readiness(c: Case, states: CtrlState[] = allStates(c)): Check[] {
  const et = engType(c.engagement.type);
  const appraisal = !!et?.appraisal, spot = et?.id === 'spot';
  const checks: Check[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string, view: string) => checks.push({ id, label, ok, detail: ok ? '' : detail, view });
  const e = c.engagement, p = c.partner, k = c.contribution;
  const missing = [
    !e.type && 'engagement type', !e.date && 'date', !e.controller.trim() && 'controller', !p.name.trim() && 'partner name',
    !spot && !p.type && newQuestions(c) && c.status !== 'final' && 'type of organisation', !spot && !p.legalForm.trim() && 'legal form', !p.country.trim() && 'country', spot && !(e.periodFrom && e.periodTo) && 'the period', appraisal && !p.ownership.trim() && 'ownership and control',
    appraisal && !k.supportForm && 'type of support', appraisal && !k.ceiling && 'ceiling', !e.modules.forwarding && 'whether funds are forwarded',
    e.type === 'simplified' && !e.simplifiedGround && 'ground for simplified appraisal',
  ].filter(Boolean) as string[];
  add('info', 'Engagement information complete', !missing.length, `Missing: ${missing.join(', ')}`, 'engagement');
  if (contextNeeded(c) && e.type && orgUsed(c) && newQuestions(c) && c.status !== 'final') { const miss = orgMissing(c); add('org', 'Organisation and capacity described', !miss.length, `Missing: ${miss.join(', ')}`, 'org'); }
  if (appraisal) {
    const must = gateNeeded(c), bad = GATE.filter(g => { const s = c.gate[g.id]; return (must || !!s?.status) && !(s?.status === 'yes' || (g.na && s?.status === 'na' && s.note.trim())); });
    if (must || bad.length) add('gate', 'Basic requirements passed', !bad.length, `Not passed: ${bad.map(g => g.label.split(':')[0]).join('; ')}`, 'gate');
  }
  const ctx = contextResult(c);
  if (contextNeeded(c) || ctx.overrideInvalid) add('context', 'Context profile complete', ctx.complete && !ctx.overrideInvalid, ctx.overrideInvalid ? 'The override needs a reason' : `${CONTEXT_FACTORS.length - ctx.rated - ctx.unknown} factor(s) not rated`, 'context');
  const inScope = states.filter(s => s.inScope || s.status === 'na' || s.issues.length);
  const unaddressed = states.filter(s => s.inScope && s.status === 'unaddressed');
  if (!spot) add('controls', 'All applicable controls addressed', !unaddressed.length, `${unaddressed.length} of ${states.filter(s => s.inScope).length} open: ${unaddressed.slice(0, 8).map(s => s.ctrl.id).join(', ')}${unaddressed.length > 8 ? '…' : ''}`, 'controls');
  const integrity = inScope.filter(s => s.issues.length);
  if (!spot) add('integrity', 'Ratings meet the evidence rules', !integrity.length, `${integrity.length} control(s): ${integrity.slice(0, 6).map(s => s.ctrl.id).join(', ')}`, 'controls');
  const floors = states.filter(s => s.inScope && s.ctrl.tier === 'floor');
  const fEv = floors.filter(s => s.status === 'rated' && (s.evidenceUsed === 'verified' || s.evidenceUsed === 'partly'));
  if (!spot) add('floors', 'Every floor control evidenced', fEv.length === floors.length, `${fEv.length} of ${floors.length} evidenced`, 'controls');
  const ex = exceptions(c, states).filter(x => !exceptionDone(c, x));
  add('exceptions', 'Every red flag has a decision', !ex.length, `${ex.length} red flag(s) without a decision`, 'exceptions');
  const crit = openCritical(c);
  add('critical', 'No open critical finding without a recorded decision', !crit.length, `${crit.map(f => f.id).join(', ')} — escalate and record the management decision`, 'findings');
  const badF = c.findings.filter(f => !f.title.trim() || !f.condition.trim() || !f.severity || !findingActions(c, f).length);
  const badA = c.actions.filter(a => !a.type || !a.text.trim() || !a.owner.trim() || !dueOf(a) || (c.status !== 'final' && closedLoosely(a)));
  add('findings', 'Findings and actions complete', !badF.length && !badA.length, `${badF.length} finding(s) and ${badA.length} action(s) incomplete`, 'findings');
  const ts = spotStats(c);
  // Procurement files from earlier versions did not have to be complete.
  const open = ts.items.filter(x => !isDone(x) && !(x.old && x.area === 'proc')).length;
  if (ts.entered) add('testing', 'Spot check items finished', !open, `${open} of ${ts.entered} item(s) not finished`, 'testing');
  if (e.type === 'followup' || spot) {
    const pop = c.testing.population, known = !!(pop.count && pop.source.trim() && pop.complete === 'yes');
    add('sample', 'Enough payments checked, from the full ledger', known && ts.tested >= ts.need,
      [ts.tested < ts.need && `${ts.tested} of ${ts.need} payments checked`, !known && 'the number of payments, the source and whether it matches the financial report are not all recorded'].filter(Boolean).join('; ').replace(/^./, x => x.toUpperCase()), 'testing');
  }
  if (appraisal) {
    const badR = c.risks.filter(r => !r.name.trim() || !r.description.trim() || !r.likelihood || !r.consequence || !r.response || !r.measure.trim() || !r.owner.trim() || !r.when.trim());
    const okR = (c.risks.length > 0 && !badR.length) || (!c.risks.length && c.noDonorRisks.confirmed && !!c.noDonorRisks.reason.trim());
    add('risks', 'Risk register complete', okR, c.risks.length ? `${badR.length} entry(ies) incomplete` : 'Register empty — add risks or confirm there are none with a reason', 'risks');
    const plan = c.followUp.filter(f => f.what.trim() && f.how.trim() && f.who.trim());
    add('plan', 'Follow-up plan entered', plan.length > 0, 'Add at least one line: what, how and who', 'conclusions');
  }
  const badO = Object.entries(c.overrides).filter(([, o]) => o.conclusion && (!o.reason.trim() || !o.approver.trim() || !o.date));
  if (badO.length) add('overrides', 'Overrides justified', false, `${badO.map(([d]) => d).join(', ')}: reason, approver and date required`, 'conclusions');
  if (c.method.qaRequired) add('qa', 'Quality review signed', c.qa.signed && !!c.qa.reviewer.trim(), 'A second reviewer must sign before finalising', 'conclusions');
  return checks;
}

// ── Verdict ───────────────────────────────────────────────────────────
export type VerdictCode = 'NOT_STARTED' | 'INCOMPLETE' | 'REJECT_GATE' | 'NOT_RECOMMENDED' | 'ESCALATE' | 'CANNOT_CONCLUDE' | 'CONDITIONAL' | 'APPROVE'
  | 'UNSATISFACTORY' | 'INCONCLUSIVE' | 'SATISFACTORY_ACTIONS' | 'SATISFACTORY';
export const VERDICT: Record<VerdictCode, { text: string; tone: 'bad' | 'warn' | 'good' | 'neutral'; short: string }> = {
  NOT_STARTED: { text: 'Assessment not started', tone: 'neutral', short: 'Not started' },
  INCOMPLETE: { text: 'Assessment incomplete — a positive recommendation cannot be issued', tone: 'warn', short: 'Incomplete' },
  REJECT_GATE: { text: 'Recommend rejection — basic requirements not met', tone: 'bad', short: 'Rejection' },
  NOT_RECOMMENDED: { text: 'Do not recommend approval on current evidence — internal control review as a condition precedent, redesign, or rejection', tone: 'bad', short: 'Not recommended' },
  ESCALATE: { text: 'Escalate — open critical finding: report and record a management decision before anything else', tone: 'bad', short: 'Escalate' },
  CANNOT_CONCLUDE: { text: 'Appraisal cannot be concluded — information required from the partner', tone: 'warn', short: 'Cannot conclude' },
  CONDITIONAL: { text: 'Recommend conditional approval — conditions precedent and special conditions as listed', tone: 'warn', short: 'Conditional approval' },
  APPROVE: { text: 'Recommend approval — standard conditions, risk register and follow-up plan', tone: 'good', short: 'Approval' },
  UNSATISFACTORY: { text: 'Unsatisfactory — inform the Head of Development Cooperation; consider holding the next disbursement', tone: 'bad', short: 'Unsatisfactory' },
  INCONCLUSIVE: { text: 'Inconclusive — required documentation not provided; disbursement pending receipt', tone: 'warn', short: 'Inconclusive' },
  SATISFACTORY_ACTIONS: { text: 'Satisfactory with required actions — follow them to verified closure', tone: 'warn', short: 'Satisfactory with actions' },
  SATISFACTORY: { text: 'Satisfactory', tone: 'good', short: 'Satisfactory' },
};

export interface Evaluation {
  states: CtrlState[]; domains: DomainResult[]; overall: Conclusion; checks: Check[]; ready: boolean;
  verdict: VerdictCode; reasons: string[]; exceptions: Exception[]; openCritical: Finding[];
}
export function evaluate(c: Case): Evaluation {
  const states = allStates(c);
  const domains = allDomains(c, states);
  const overall = overallConclusion(domains);
  const checks = readiness(c, states);
  const ready = checks.every(x => x.ok);
  const ex = exceptions(c, states);
  const crit = openCritical(c);
  const appraisal = !!engType(c.engagement.type)?.appraisal;
  const reasons: string[] = [];
  let v: VerdictCode;
  const gateNo = appraisal && GATE.some(g => c.gate[g.id]?.status === 'no');
  const conditionsIssued = c.actions.some(a => (a.type === 'cp' || a.type === 'sc') && !CLOSED(a.status));
  const openActions = c.actions.some(a => !CLOSED(a.status));
  const spot = c.engagement.type === 'spot', ts = spotStats(c);
  if (!c.engagement.type) v = 'NOT_STARTED';
  else if (gateNo) { v = 'REJECT_GATE'; reasons.push(...GATE.filter(g => c.gate[g.id]?.status === 'no').map(g => g.label)); }
  else if (crit.length) { v = 'ESCALATE'; reasons.push(...crit.map(f => `${f.id} ${f.title}`)); }
  else if (spot) {
    const n = (x: number) => fmt(x), over = ts.share !== null && ts.share * 100 >= spotLimit(c);
    if (!ts.entered) v = 'NOT_STARTED';
    else if (!ready) { v = 'INCOMPLETE'; reasons.push(...checks.filter(x => !x.ok).map(x => `${x.label}: ${x.detail}`)); }
    else {
      v = over ? 'UNSATISFACTORY' : ts.problems || openActions ? 'SATISFACTORY_ACTIONS' : 'SATISFACTORY';
      reasons.push(`${ts.problems} of ${ts.complete} item(s) had a problem`);
      if (ts.questioned) reasons.push(`${n(ts.questioned)} ${c.contribution.currency} questioned${ts.share !== null ? `, or ${(ts.share * 100).toFixed(1)}% of the ${n(ts.value)} that was looked at (the limit is ${spotLimit(c)}%)` : ''}`);
      if (openActions) reasons.push('Actions are open');
    }
  }
  else if (overall === 'inadequate') { v = appraisal ? 'NOT_RECOMMENDED' : 'UNSATISFACTORY'; reasons.push(...domains.filter(d => d.conclusion === 'inadequate').map(d => `${DOMAIN[d.code].name}: ${d.reasons.join('; ') || 'overridden as inadequate'}`)); }
  else if (overall === 'notStarted') v = 'NOT_STARTED';
  else if (!ready) { v = 'INCOMPLETE'; reasons.push(...checks.filter(x => !x.ok).map(x => `${x.label}: ${x.detail}`)); }
  else if (overall === 'cannotAssess') { v = appraisal ? 'CANNOT_CONCLUDE' : 'INCONCLUSIVE'; reasons.push(...domains.filter(d => d.conclusion === 'cannotAssess' && weighs(d)).map(d => `${DOMAIN[d.code].name}: ${d.reasons.join('; ')}`)); }
  else if (overall === 'conditions' || (appraisal ? conditionsIssued : openActions)) {
    v = appraisal ? 'CONDITIONAL' : 'SATISFACTORY_ACTIONS';
    reasons.push(...domains.filter(d => d.conclusion === 'conditions' && weighs(d)).map(d => `${DOMAIN[d.code].name}: ${d.reasons.join('; ') || 'overridden'}`));
    if (conditionsIssued || openActions) reasons.push('Open conditions or actions are recorded');
  } else v = appraisal ? 'APPROVE' : 'SATISFACTORY';
  const decided = c.findings.filter(f => f.severity === 'Critical' && findingOpen(c, f) && decisionRecorded(f));
  if (decided.length) reasons.push(`Critical finding(s) open with a recorded management decision: ${decided.map(f => f.id).join(', ')}`);
  return { states, domains, overall, checks, ready, verdict: v, reasons, exceptions: ex, openCritical: crit };
}

export function followUpIntensity(c: Case, overall: Conclusion): string {
  const level = contextResult(c).level;
  if (!level || c.engagement.type === 'spot' || ['notStarted', 'incomplete'].includes(overall)) return '';
  const col = overall === 'adequate' ? 0 : overall === 'conditions' ? 1 : 2;
  return c.method.fuMatrix[level]?.[col] ?? '';
}

// ── Outputs ───────────────────────────────────────────────────────────
export function outputs(c: Case, ev: Evaluation) {
  const byType = Object.fromEntries(ACTION_TYPES.map(t => [t.id, c.actions.filter(a => a.type === t.id)]));
  const irl = ev.states.filter(s => s.inScope && s.status === 'notprovided').map(s => ({ id: s.ctrl.id, title: s.ctrl.title, request: s.ctrl.evidence }));
  const icrCandidates = ev.states.filter(s => s.status === 'rated' && s.ctrl.tier !== 'standard' && (s.effective as number) <= 2 && s.short).map(s => ({ id: s.ctrl.id, title: s.ctrl.title, effective: s.effective }));
  return { byType, irl, icrCandidates };
}

// ── Indicators for the dashboard ──────────────────────────────────────
export function kpis(c: Case, ev: Evaluation) {
  const inScope = ev.states.filter(s => s.inScope);
  const rated = inScope.filter(s => s.status === 'rated');
  const floors = inScope.filter(s => s.ctrl.tier === 'floor');
  const fw = forwardingTree(c);
  const open = c.findings.filter(f => findingOpen(c, f));
  const next = c.tranches.find(t => disbursement(t).code !== 'proceed') ?? c.tranches[c.tranches.length - 1];
  return {
    completion: inScope.length ? inScope.filter(s => s.status !== 'unaddressed').length / inScope.length : null,
    verified: rated.length ? rated.filter(s => s.evidenceUsed === 'verified').length / rated.length : null,
    floorsEvidenced: floors.filter(s => s.status === 'rated' && (s.evidenceUsed === 'verified' || s.evidenceUsed === 'partly')).length, floors: floors.length,
    criticalOpen: open.filter(f => f.severity === 'Critical').length, highOpen: open.filter(f => f.severity === 'High').length,
    exposure: open.reduce((a, f) => a + (f.amount ?? 0), 0),
    exposureShare: c.contribution.ceiling ? open.reduce((a, f) => a + (f.amount ?? 0), 0) / c.contribution.ceiling : null,
    overdue: c.actions.filter(a => overdueDays(a) > 0).length,
    fwdShare: fw.firstShare, outstanding: fw.outstanding,
    exceptionsOpen: ev.exceptions.filter(x => !exceptionDone(c, x)).length,
    tranche: next ? { label: next.label, ...disbursement(next) } : null,
  };
}

// ── Decision-memo summary ─────────────────────────────────────────────
export function topRisks(c: Case, n = 3) {
  const lvl = (r: (typeof c.risks)[number]) => r.likelihood && r.consequence ? c.method.riskMatrix[r.likelihood - 1][r.consequence - 1] : '';
  const rank = (s: string) => ['Low', 'Medium', 'High', 'Very high'].indexOf(s);
  return c.risks.filter(r => r.name.trim() && lvl(r)).map(r => ({ r, level: lvl(r) }))
    .sort((a, b) => rank(b.level) - rank(a.level) || (b.r.likelihood! * b.r.consequence!) - (a.r.likelihood! * a.r.consequence!)).slice(0, n);
}
/** What the spot check covered and showed, in a few sentences for a memo or report. */
export function spotSummary(c: Case): string {
  const s = spotStats(c), ccy = c.contribution.currency, e = c.engagement, used = s.areas.filter(a => a.done), not = s.areas.filter(a => !a.picked);
  if (!s.complete) return 'No items have been checked yet.';
  return [`${s.complete} item(s) were checked${e.periodFrom && e.periodTo ? ` for the period ${e.periodFrom} to ${e.periodTo}` : ''}, in these areas: ${used.map(a => a.area.title.toLowerCase()).join('; ')}.`,
    s.value ? `They cover ${fmt(s.value)} ${ccy}${s.coverage !== null ? `, or ${Math.round(s.coverage * 100)}% of the spending of ${fmt(c.testing.population.value)} ${ccy}` : ''}.` : '',
    `${s.problems ? `${s.problems} of them had a problem` : 'No problems were found'}${s.questioned ? `, and ${fmt(s.questioned)} ${ccy} is questioned${s.share !== null ? ` (${(s.share * 100).toFixed(1)}% of what was looked at)` : ''}` : ''}.`,
    'The items were picked partly because they were large or looked risky, so the share cannot be carried over to all spending.', not.length ? `Not looked at: ${not.map(a => a.area.title.toLowerCase()).join('; ')}.` : ''].filter(Boolean).join(' ').replace(/(\d+) item\(s\) were/, (_, n) => n === '1' ? '1 item was' : `${n} items were`);
}
/** The OECD DAC types in a sentence. Earlier answers are left out, so older summaries read as before. */
export const dacLine = (c: Case) => { const o = orgType(c.partner.type), s = supportType(c.contribution.supportForm); return !o && !s ? '' : ` By OECD DAC definitions ${[o && `the type of organisation is: ${orgLabel(o.code)}`, s && `the type of support is: ${supportLabel(s.code)}`].filter(Boolean).join('; ')}.`; };
export function summary(c: Case, ev: Evaluation) {
  const p = c.partner, fw = forwardingTree(c), ctx = contextResult(c).level;
  const risks = topRisks(c);
  if (c.engagement.type === 'spot') return { en: [spotSummary(c), `Recommendation: ${VERDICT[ev.verdict].text}.`].join(' ') };
  const en = [
    `The partner is ${p.name || '[name]'}, ${p.legalForm || '[legal form]'}, registered in ${p.country || '[country]'}; ownership and control: ${p.ownership || '[to be stated]'}.${dacLine(c)}`,
    `The controller's overall conclusion on the partner's internal control is: ${CONCLUSION_LABEL[ev.overall].toLowerCase()}.${ctx || contextNeeded(c) ? ` Context risk is assessed as ${ctx ? ctx.toLowerCase() : '[not rated]'}.` : ''}${capacity(c).result ? ` Administrative capacity: ${CAP_RESULT[capacity(c).result!].label.toLowerCase()}.` : ''}`,
    fw.count ? `The contribution involves forwarding of funds in ${fw.maxStep} step(s); ${fw.firstShare !== null ? Math.round(fw.firstShare * 100) + '% of the ceiling is forwarded by the agreement partner' : 'the forwarded share is to be established'}, and the decision must include an assessment of transaction costs.`
      : 'The contribution involves no forwarding of funds.',
    `The most material risks are: ${risks.length ? risks.map(x => `${x.r.name} [${x.level}]`).join('; ') : 'none registered yet'}. Responses are set out in the risk register, the conditions and the follow-up plan.`,
    `Recommendation: ${VERDICT[ev.verdict].text}.`,
  ].join(' ');
  return { en };
}

