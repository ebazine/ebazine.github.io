// Exceptions register, readiness checks, verdict, outputs and the decision summary.
import { allDomains, allStates, CONCLUSION_LABEL, contextResult, overallConclusion, type Conclusion, type CtrlState, type DomainResult } from './assess';
import { ACTION_TYPES, CLOSED, CONTEXT_FACTORS, ELIGIBILITY, engType, GATE, MUSTS, PAYROLL_TESTS } from './defaults';
import { DOMAIN } from './library';
import { auditAlerts, corruptionMap, deliveryCheck, disbursement, finIndicators, forwardingTree, testingStats } from './modules';
import type { Action, Case, Finding } from './types';

export const today = () => new Date().toISOString().slice(0, 10);

// ── Exceptions (red flags from every module) ──────────────────────────
export interface Exception { id: string; view: string; source: string; text: string; weight: 'high' | 'medium' }
export function exceptions(c: Case, states: CtrlState[] = allStates(c)): Exception[] {
  const out: Exception[] = [];
  const add = (id: string, view: string, source: string, text: string, weight: 'high' | 'medium' = 'medium') => out.push({ id, view, source, text, weight });
  for (const f of CONTEXT_FACTORS) if (c.context.scores[f.id]?.score === 4) add(`ctx:${f.id}`, 'context', 'Context', `${f.label}: rated Very high`);
  const appraisal = engType(c.engagement.type)?.appraisal;
  if (appraisal) {
    for (const e of ELIGIBILITY) if (c.budget.items[e.id]?.found === 'yes') add(`budget:${e.id}`, 'budget', 'Budget screen', `Ineligible or restricted item: ${e.label}`, 'high');
    for (const m of MUSTS) if (c.budget.musts[m.id] === 'no') add(`must:${m.id}`, 'budget', 'Budget screen', `Missing budget line: ${m.label}`);
  }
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
  for (const x of c.testing.txns) if (x.voucher.trim() && x.attrs.includes('fail')) add(`txn:${x.id}`, 'testing', 'Testing', `Voucher ${x.voucher}: failed ${x.attrs.filter(a => a === 'fail').length} attribute(s)`, 'high');
  for (const p of c.testing.proc) if (p.ref.trim() && (p.attrs.includes('fail') || p.indicators.length)) add(`proc:${p.id}`, 'testing', 'Testing', `Procurement ${p.ref}: ${p.attrs.filter(a => a === 'fail').length} failed test(s), ${p.indicators.length} fraud indicator(s)`, 'high');
  for (const k of t.cash) if (k.flag === 'High' || k.flag === 'Critical') add(`cash:${k.x.id}`, 'testing', 'Testing', `Cash count ${k.x.location || k.x.id}: difference ${fmt(k.diff)} (${k.flag})`, 'high');
  for (const a of c.testing.assets) if (a.match === 'no') add(`asset:${a.id}`, 'testing', 'Testing', `Asset ${a.tag || a.id} does not match the register`);
  PAYROLL_TESTS.forEach((p, i) => { if (c.testing.payroll[i]?.done === 'exception') add(`pay:${i}`, 'testing', 'Testing', `Payroll test found exceptions: ${p}`, 'high'); });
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
  const appraisal = !!et?.appraisal;
  const checks: Check[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string, view: string) => checks.push({ id, label, ok, detail: ok ? '' : detail, view });
  const e = c.engagement, p = c.partner, k = c.contribution;
  const missing = [
    !e.type && 'engagement type', !e.date && 'date', !e.controller.trim() && 'controller', !p.name.trim() && 'partner name',
    !p.legalForm.trim() && 'legal form', !p.country.trim() && 'country', appraisal && !p.ownership.trim() && 'ownership and control',
    appraisal && !k.supportForm && 'support form', appraisal && !k.ceiling && 'ceiling', !e.modules.forwarding && 'whether funds are forwarded',
    e.type === 'simplified' && !e.simplifiedGround && 'ground for simplified appraisal',
  ].filter(Boolean) as string[];
  add('info', 'Engagement information complete', !missing.length, `Missing: ${missing.join(', ')}`, 'engagement');
  if (appraisal) {
    const bad = GATE.filter(g => { const s = c.gate[g.id]; return !(s?.status === 'yes' || (g.na && s?.status === 'na' && s.note.trim())); });
    add('gate', 'Basic requirements passed', !bad.length, `Not passed: ${bad.map(g => g.label.split(':')[0]).join('; ')}`, 'engagement');
  }
  const ctx = contextResult(c);
  add('context', 'Context profile complete', ctx.complete && !ctx.overrideInvalid, ctx.overrideInvalid ? 'The override needs a reason' : `${CONTEXT_FACTORS.length - ctx.rated - ctx.unknown} factor(s) not rated`, 'context');
  const inScope = states.filter(s => s.inScope || s.status === 'na' || s.issues.length);
  const unaddressed = states.filter(s => s.inScope && s.status === 'unaddressed');
  add('controls', 'All applicable controls addressed', !unaddressed.length, `${unaddressed.length} of ${states.filter(s => s.inScope).length} open: ${unaddressed.slice(0, 8).map(s => s.ctrl.id).join(', ')}${unaddressed.length > 8 ? '…' : ''}`, 'controls');
  const integrity = inScope.filter(s => s.issues.length);
  add('integrity', 'Ratings meet the evidence rules', !integrity.length, `${integrity.length} control(s): ${integrity.slice(0, 6).map(s => s.ctrl.id).join(', ')}`, 'controls');
  const floors = states.filter(s => s.inScope && s.ctrl.tier === 'floor');
  const fEv = floors.filter(s => s.status === 'rated' && (s.evidenceUsed === 'verified' || s.evidenceUsed === 'partly'));
  add('floors', 'Every floor control evidenced', fEv.length === floors.length, `${fEv.length} of ${floors.length} evidenced`, 'controls');
  const ex = exceptions(c, states).filter(x => !exceptionDone(c, x));
  add('exceptions', 'Every exception has a decision', !ex.length, `${ex.length} exception(s) without a decision`, 'exceptions');
  const crit = openCritical(c);
  add('critical', 'No open critical finding without a recorded decision', !crit.length, `${crit.map(f => f.id).join(', ')} — escalate and record the management decision`, 'findings');
  const badF = c.findings.filter(f => !f.title.trim() || !f.condition.trim() || !f.severity || !findingActions(c, f).length);
  const badA = c.actions.filter(a => !a.type || !a.text.trim() || !a.owner.trim() || !dueOf(a));
  add('findings', 'Findings and actions complete', !badF.length && !badA.length, `${badF.length} finding(s) and ${badA.length} action(s) incomplete`, 'findings');
  const ts = testingStats(c);
  if (ts.entered) add('testing', 'Transaction tests complete', ts.incomplete === 0, `${ts.incomplete} transaction(s) with unanswered attributes`, 'testing');
  if (e.type === 'followup') {
    const level = ctx.level ?? 'Medium';
    const need = Math.min(c.method.sampleSizes[level] ?? 25, c.testing.population.count ?? Infinity);
    const pop = c.testing.population;
    add('sample', 'Sample documented and tested', !!(pop.count && pop.source.trim() && pop.complete === 'yes') && ts.complete >= need,
      `${ts.complete} of ${need} tested; population count, source and completeness ${pop.count && pop.source.trim() && pop.complete === 'yes' ? 'recorded' : 'not recorded'}`, 'testing');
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
  if (!c.engagement.type) v = 'NOT_STARTED';
  else if (gateNo) { v = 'REJECT_GATE'; reasons.push(...GATE.filter(g => c.gate[g.id]?.status === 'no').map(g => g.label)); }
  else if (crit.length) { v = 'ESCALATE'; reasons.push(...crit.map(f => `${f.id} ${f.title}`)); }
  else if (overall === 'inadequate') { v = appraisal ? 'NOT_RECOMMENDED' : 'UNSATISFACTORY'; reasons.push(...domains.filter(d => d.conclusion === 'inadequate').map(d => `${DOMAIN[d.code].name}: ${d.reasons.join('; ') || 'overridden as inadequate'}`)); }
  else if (overall === 'notStarted') v = 'NOT_STARTED';
  else if (!ready) { v = 'INCOMPLETE'; reasons.push(...checks.filter(x => !x.ok).map(x => `${x.label}: ${x.detail}`)); }
  else if (overall === 'cannotAssess') { v = appraisal ? 'CANNOT_CONCLUDE' : 'INCONCLUSIVE'; reasons.push(...domains.filter(d => d.conclusion === 'cannotAssess').map(d => `${DOMAIN[d.code].name}: ${d.reasons.join('; ')}`)); }
  else if (overall === 'conditions' || (appraisal ? conditionsIssued : openActions)) {
    v = appraisal ? 'CONDITIONAL' : 'SATISFACTORY_ACTIONS';
    reasons.push(...domains.filter(d => d.conclusion === 'conditions').map(d => `${DOMAIN[d.code].name}: ${d.reasons.join('; ') || 'overridden'}`));
    if (conditionsIssued || openActions) reasons.push('Open conditions or actions are recorded');
  } else v = appraisal ? 'APPROVE' : 'SATISFACTORY';
  const decided = c.findings.filter(f => f.severity === 'Critical' && findingOpen(c, f) && decisionRecorded(f));
  if (decided.length) reasons.push(`Critical finding(s) open with a recorded management decision: ${decided.map(f => f.id).join(', ')}`);
  return { states, domains, overall, checks, ready, verdict: v, reasons, exceptions: ex, openCritical: crit };
}

export function followUpIntensity(c: Case, overall: Conclusion): string {
  const level = contextResult(c).level;
  if (!level || ['notStarted', 'incomplete'].includes(overall)) return '';
  const col = overall === 'adequate' ? 0 : overall === 'conditions' ? 1 : 2;
  return c.method.fuMatrix[level]?.[col] ?? '';
}

// ── Outputs ───────────────────────────────────────────────────────────
export function outputs(c: Case, ev: Evaluation) {
  const byType = Object.fromEntries(ACTION_TYPES.map(t => [t.id, c.actions.filter(a => a.type === t.id)]));
  const irl = ev.states.filter(s => s.inScope && s.status === 'notprovided').map(s => ({ id: s.ctrl.id, title: s.ctrl.title, request: s.ctrl.evidence }));
  const icrCandidates = ev.states.filter(s => s.status === 'rated' && s.ctrl.tier !== 'standard' && (s.effective as number) <= 2).map(s => ({ id: s.ctrl.id, title: s.ctrl.title, effective: s.effective }));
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
export function summary(c: Case, ev: Evaluation) {
  const p = c.partner, fw = forwardingTree(c), ctx = contextResult(c).level;
  const risks = topRisks(c);
  const en = [
    `The partner is ${p.name || '[name]'}, ${p.legalForm || '[legal form]'}, registered in ${p.country || '[country]'}; ownership and control: ${p.ownership || '[to be stated]'}.`,
    `The controller's overall conclusion on the partner's internal control is: ${CONCLUSION_LABEL[ev.overall].toLowerCase()}. Context risk is assessed as ${ctx ? ctx.toLowerCase() : '[not rated]'}.`,
    fw.count ? `The contribution involves forwarding of funds in ${fw.maxStep} step(s); ${fw.firstShare !== null ? Math.round(fw.firstShare * 100) + '% of the ceiling is forwarded by the agreement partner' : 'the forwarded share is to be established'}, and the decision must include an assessment of transaction costs.`
      : 'The contribution involves no forwarding of funds.',
    `The most material risks are: ${risks.length ? risks.map(x => `${x.r.name} [${x.level}]`).join('; ') : 'none registered yet'}. Responses are set out in the risk register, the conditions and the follow-up plan.`,
    `Recommendation: ${VERDICT[ev.verdict].text}.`,
  ].join(' ');
  return { en };
}

