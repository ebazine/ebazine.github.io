// Scope, effective ratings, domain and overall conclusions, context level.
import { CONTEXT_FACTORS, CONTEXT_LEVELS, engType } from './defaults';
import { areasOf, deepState, homeOf } from './deep';
import { controlsOf, DOMAINS, newQuestions } from './library';
import { canReplace, needOf } from './org';
import type { Case, Control, ContextLevel, Rating } from './types';

export const emptyRating = (): Rating => ({
  design: null, oe: null, evidence: '', refs: [], observation: '', testRef: '', self: null, previous: null,
  naReason: '', naApprover: '', naDate: '', scopeReason: '',
});

// ── Context ───────────────────────────────────────────────────────────
/** The context risk is needed for a new appraisal. Amendments, spot checks, follow-ups and reviews can do without it. */
export const contextNeeded = (c: Case) => ['', 'full', 'simplified'].includes(c.engagement.type);
/** The same goes for the basic requirements: an amendment may use them, but does not have to. */
export const gateNeeded = contextNeeded;
export interface ContextResult { complete: boolean; rated: number; unknown: number; index: number | null; computed: ContextLevel | null; level: ContextLevel | null; overridden: boolean; overrideInvalid: boolean }
export function contextResult(c: Case): ContextResult {
  let sum = 0, w = 0, rated = 0, unknown = 0, missing = 0;
  for (const f of CONTEXT_FACTORS) {
    const s = c.context.scores[f.id];
    const weight = c.method.contextWeights[f.id] ?? f.weight;
    if (s?.score) { sum += s.score * weight; w += weight; rated++; }
    else if (s?.unknown && s.note.trim()) { sum += 3 * weight; w += weight; unknown++; } // unknown counts as High, conservatively
    else missing++;
  }
  const complete = missing === 0;
  const index = w ? sum / w : null;
  const [t1, t2, t3] = c.method.contextThresholds;
  const computed: ContextLevel | null = !complete || index === null ? null : index < t1 ? 'Low' : index < t2 ? 'Medium' : index < t3 ? 'High' : 'Very high';
  const o = c.context.override;
  const overrideInvalid = !!o.level && !o.reason.trim();
  const overridden = !!o.level && !overrideInvalid && (CONTEXT_LEVELS as readonly string[]).includes(o.level);
  return { complete, rated, unknown, index, computed, level: overridden ? (o.level as ContextLevel) : computed, overridden, overrideInvalid };
}

/** The area on working culture and leadership. */
export const CULTURE = 'W';
// ── Scope ─────────────────────────────────────────────────────────────
export const isExtendedDepth = (c: Case) => {
  if (c.engagement.depthChoice === 'extended') return true;
  const l = contextResult(c).level;
  return l === 'High' || l === 'Very high';
};
export function moduleOn(c: Case, key: string): boolean {
  const m = c.engagement.modules;
  switch (key) {
    case '': return true;
    case 'fwd': return m.forwarding === 'yes';
    case 'mfi': return m.mfi;
    case 'overlay': return c.engagement.overlay === 'Rwanda';
    case 'procurement': return m.procurement;
    case 'mobile': return m.mobile;
    case 'delivery': return m.delivery;
    case 'culture': return m.culture === 'yes' || m.culture === 'full' && c.engagement.type === 'full';
    default: return false;
  }
}
export function applies(ctrl: Control, c: Case): boolean {
  // A spot check looks at items, not at the system behind them.
  if (c.engagement.type === 'spot') return false;
  const stage = engType(c.engagement.type)?.stage;
  if (!stage || !ctrl.stages.includes(stage)) return false;
  if (ctrl.depth === 'extended' && !isExtendedDepth(c)) return false;
  return moduleOn(c, ctrl.appliesIf);
}

// ── One control ───────────────────────────────────────────────────────
export type CtrlStatus = 'out' | 'unaddressed' | 'rated' | 'notprovided' | 'scope' | 'na';
export interface CtrlState { ctrl: Control; inScope: boolean; status: CtrlStatus; effective: number | null; issues: string[]; evidenceUsed: string; ntOE: boolean; /** What speaks against the rating. */ against?: string[]; /** The most that the parts allow. */ partCap?: number; /** The rating it needs here. */ need: number; /** Rated below that, and nothing tested stands in for it. */ short?: boolean }

const located = (r: Rating) => r.refs.filter(x => x.doc && x.location.trim()).length;

/** Common audit practice for how many to test: more when there are many, and when the risk is high. A guide, not statistics. */
export function sampleFor(of: number | null | undefined, high: boolean): number | null {
  if (!of || of < 1) return null;
  const [a, b] = of <= 4 ? [2, 4] : of <= 12 ? [3, 5] : of <= 52 ? [8, 15] : of <= 250 ? [20, 30] : [25, 40];
  return Math.min(of, high ? b : a);
}
export const testDone = (r: Rating) => { const t = r.tested; return !!t && (t.n ?? 0) > 0 && t.bad !== null && t.bad <= (t.n as number) && (!t.bad || !!t.what.trim()); };
export const testText = (r: Rating, ctrl: Control) => { const t = r.tested; return !t?.n ? '' : `Tested ${t.n}${t.of ? ` of ${t.of}` : ''} (${ctrl.unit ?? 'items'})${t.bad === null ? '' : t.bad ? `, ${t.bad} failed${t.what.trim() ? `: ${t.what.trim().replace(/\.$/, '')}` : ''}` : ', none failed'}.`; };
/** Parts that are missing or only partly there, in words. */
export const weakParts = (r: Rating | undefined, ctrl: Control) => (ctrl.parts ?? []).filter(p => r?.parts?.[p.key] === 'no' || r?.parts?.[p.key] === 'part').map(p => `${r!.parts![p.key] === 'no' ? 'Not in place' : 'Partly in place'}: ${p.text}`);

/** Things that do not fit together. The person decides, but has to say why. */
function speaksAgainst(ctrl: Control, c: Case, r: Rating, effective: number): string[] {
  const out: string[] = [], t = r.tested, a = homeOf(ctrl, areasOf(c)), s = a && deepState(c, a);
  if (t?.n && t.bad && t.bad / t.n > 0.1 && typeof r.oe === 'number' && r.oe >= 3) out.push(`${t.bad} of ${t.n} tested failed, but practice is rated ${r.oe}`);
  if (s && effective >= 4 && ((s.level ?? 9) <= 2 || (s.suggest ?? 9) <= 2)) out.push(`the answers on ${a.title.toLowerCase()} are weak, but the control counts as ${effective}`);
  if (r.asked?.same === 'no' && effective >= 3) out.push('the two people you asked gave different answers');
  return out;
}

/** Another arrangement covers the risk: it is described, tested, and there are documents behind it. The rating itself stays as it is. */
const replaced = (ctrl: Control, r: Rating, ev: string) => !!r.alt?.ok && !!r.alt.text.trim() && canReplace(ctrl) && (ev === 'verified' || ev === 'partly');
export function controlState(ctrl: Control, c: Case): CtrlState {
  const s = stateOf(ctrl, c), need = needOf(c, ctrl);
  return { ...s, need, short: s.status === 'rated' && ((s.effective as number) < need || (need === 2 && s.evidenceUsed === 'asserted')) && !((ctrl.tier === 'standard' || s.effective !== 1) && replaced(ctrl, c.ratings[ctrl.id], s.evidenceUsed)) };
}
function stateOf(ctrl: Control, c: Case): Omit<CtrlState, 'need' | 'short'> {
  const r = c.ratings[ctrl.id] ?? emptyRating();
  const m = c.method;
  const issues: string[] = [];
  if (!applies(ctrl, c)) return { ctrl, inScope: false, status: 'out', effective: null, issues, evidenceUsed: '', ntOE: false };
  const strict = ctrl.tier !== 'standard';
  if (r.evidence === 'na') {
    if (!r.naReason.trim()) { issues.push('Not applicable needs a written reason'); }
    else if (strict && (!r.naApprover.trim() || !r.naDate)) { issues.push('A floor or critical control can only be set aside as an authorised exception: record who approved it and when'); }
    else return { ctrl, inScope: false, status: 'na', effective: null, issues, evidenceUsed: 'na', ntOE: false };
    return { ctrl, inScope: true, status: 'unaddressed', effective: null, issues, evidenceUsed: 'na', ntOE: false };
  }
  if (r.evidence === 'notprovided') return { ctrl, inScope: true, status: 'notprovided', effective: null, issues, evidenceUsed: 'notprovided', ntOE: false };
  if (r.evidence === 'scope') {
    if (!r.scopeReason.trim()) { issues.push('A scope limitation needs a written reason'); return { ctrl, inScope: true, status: 'unaddressed', effective: null, issues, evidenceUsed: 'scope', ntOE: false }; }
    return { ctrl, inScope: true, status: 'scope', effective: null, issues, evidenceUsed: 'scope', ntOE: false };
  }
  if (r.design === null || r.oe === null) {
    if (r.design !== null || r.oe !== null) issues.push('Rate both design and operating effectiveness');
    return { ctrl, inScope: true, status: 'unaddressed', effective: null, issues, evidenceUsed: r.evidence, ntOE: false };
  }
  // Evidence discipline
  let ev = r.evidence || 'asserted';
  if (ev === 'verified' && (located(r) === 0 || !r.observation.trim())) {
    issues.push('Verified needs at least one document with its location, and an observation — treated as asserted until then');
    ev = 'asserted';
  }
  if (ev === 'partly' && r.refs.filter(x => x.doc).length === 0) {
    issues.push('Partly verified needs at least one document reference — treated as asserted until then');
    ev = 'asserted';
  }
  const ntOE = r.oe === 'nt';
  const oe = r.oe === 'nt' ? m.capNotTestable : r.oe;
  let partCap: number | undefined, against: string[] | undefined;
  if (newQuestions(c)) {
    // A key control is verified only when it shows what was tested and what failed.
    if (ev === 'verified' && strict && !ntOE && !testDone(r)) { issues.push('Verified needs the result of your test: how many you tested, how many failed and why — counts as partly verified until then'); ev = 'partly'; }
    const parts = ctrl.parts ?? [], must = parts.filter(p => p.must).map(p => r.parts?.[p.key]);
    if (strict && parts.some(p => !r.parts?.[p.key])) issues.push('Say for each part whether it is in place');
    partCap = must.includes('no') ? 2 : must.includes('part') ? 3 : undefined;
  }
  const cap = ev === 'partly' ? m.capPartly : ev === 'asserted' ? m.capAsserted : 5;
  const effective = Math.min(r.design, oe, cap, partCap ?? 5);
  if (newQuestions(c)) { against = speaksAgainst(ctrl, c, r, effective); if (against.length && !r.why?.trim()) issues.push(`Say why the rating stands: ${against[0]}`); }
  return { ctrl, inScope: true, status: 'rated', effective, issues, evidenceUsed: ev, ntOE, against, partCap };
}

export const allStates = (c: Case) => controlsOf(c).map(ctrl => controlState(ctrl, c));

// ── Domain ────────────────────────────────────────────────────────────
export type Conclusion = 'notInScope' | 'notStarted' | 'incomplete' | 'inadequate' | 'cannotAssess' | 'conditions' | 'adequate';
export const CONCLUSION_LABEL: Record<Conclusion, string> = {
  notInScope: 'Not in scope', notStarted: 'Not started', incomplete: 'Incomplete', inadequate: 'Inadequate',
  cannotAssess: 'Cannot be assessed – information required', conditions: 'Adequate subject to conditions', adequate: 'Adequate',
};
export const SEVERITY_ORDER: Conclusion[] = ['inadequate', 'incomplete', 'notStarted', 'cannotAssess', 'conditions', 'adequate', 'notInScope'];

export interface DomainResult {
  code: string; inScope: number; addressed: number; unaddressed: number; rated: number; notProvided: number; scope: number;
  average: number | null; strictFail1: string[]; strictAt2: string[]; /** In place, but more is needed here. */ strictBelow: string[]; strictNotProvided: string[]; strictScope: string[]; strictNT: string[];
  lowShare: number | null; computed: Conclusion; conclusion: Conclusion; overridden: boolean; reasons: string[]; previousAverage: number | null;
}

export function domainResult(code: string, c: Case, states = allStates(c)): DomainResult {
  const s = states.filter(x => x.ctrl.domain === code && x.inScope);
  const rated = s.filter(x => x.status === 'rated');
  const strict = (x: (typeof s)[number]) => x.ctrl.tier !== 'standard';
  const eff = rated.map(x => x.effective as number);
  const average = eff.length ? eff.reduce((a, b) => a + b, 0) / eff.length : null;
  const prev = s.map(x => c.ratings[x.ctrl.id]?.previous).filter((v): v is number => typeof v === 'number');
  const r: DomainResult = {
    code, inScope: s.length, addressed: s.filter(x => x.status !== 'unaddressed').length, unaddressed: s.filter(x => x.status === 'unaddressed').length,
    rated: rated.length, notProvided: s.filter(x => x.status === 'notprovided').length, scope: s.filter(x => x.status === 'scope').length,
    average, previousAverage: prev.length ? prev.reduce((a, b) => a + b, 0) / prev.length : null,
    strictFail1: rated.filter(x => strict(x) && x.effective === 1).map(x => x.ctrl.id),
    strictAt2: rated.filter(x => strict(x) && x.effective === 2 && x.short).map(x => x.ctrl.id),
    strictBelow: rated.filter(x => strict(x) && x.short && (x.effective as number) >= 3).map(x => x.ctrl.id),
    strictNotProvided: s.filter(x => strict(x) && x.status === 'notprovided').map(x => x.ctrl.id),
    strictScope: s.filter(x => x.ctrl.tier === 'floor' && x.status === 'scope').map(x => x.ctrl.id),
    strictNT: rated.filter(x => strict(x) && x.ntOE).map(x => x.ctrl.id),
    lowShare: rated.length ? rated.filter(x => (x.effective as number) <= 2 && x.short).length / rated.length : null,
    computed: 'notInScope', conclusion: 'notInScope', overridden: false, reasons: [],
  };
  const m = c.method, why = r.reasons;
  // Working culture is for the dialogue with the partner. Weak ratings there are told, but never fail the area.
  const talk = code === CULTURE;
  const standardRated = rated.filter(x => !strict(x));
  const standardLow = standardRated.filter(x => x.short).length;
  const low = s.some(x => x.need === 2) ? 'below the level needed' : 'at 2 or below';
  let k: Conclusion;
  if (!r.inScope) k = 'notInScope';
  else if (!r.addressed) k = 'notStarted';
  else if (r.strictFail1.length || (!talk && r.rated >= 3 && (r.lowShare as number) >= m.inadequateShare)) {
    k = 'inadequate';
    if (r.strictFail1.length) why.push(`Floor or critical control rated 1: ${r.strictFail1.join(', ')}`);
    else why.push(`${Math.round((r.lowShare as number) * 100)}% of rated controls ${low}`);
  } else if (r.unaddressed) { k = 'incomplete'; why.push(`${r.unaddressed} of ${r.inScope} controls not yet addressed`); }
  else if (r.strictNotProvided.length || r.strictScope.length || !r.rated) {
    k = 'cannotAssess';
    if (r.strictNotProvided.length) why.push(`No evidence for floor or critical control: ${r.strictNotProvided.join(', ')}`);
    if (r.strictScope.length) why.push(`Floor control not tested (scope limitation): ${r.strictScope.join(', ')}`);
    if (!r.rated) why.push('No control could be rated');
  } else {
    if (r.strictAt2.length) why.push(`Floor or critical control at 2: ${r.strictAt2.join(', ')}`);
    if (r.strictBelow.length) why.push(`Floor or critical control at 3, where 4 is needed: ${r.strictBelow.join(', ')}`);
    const std1 = standardRated.filter(x => x.effective === 1).map(x => x.ctrl.id);
    if (std1.length) why.push(`Control rated 1: ${std1.join(', ')}`);
    if (standardRated.length && standardLow / standardRated.length >= m.conditionsShare) why.push(`${standardLow} of ${standardRated.length} standard controls ${low}`);
    if (r.notProvided) why.push(`${r.notProvided} control(s) without evidence`);
    if (r.scope) why.push(`${r.scope} control(s) not tested (scope limitation)`);
    if (r.strictNT.length) why.push(`Operating effectiveness not yet testable: ${r.strictNT.join(', ')}`);
    if (talk && why.length) why.push('For the dialogue; does not decide the recommendation');
    k = why.length ? 'conditions' : 'adequate';
  }
  r.computed = k; r.conclusion = k;
  const o = c.overrides[code];
  if (o && o.conclusion && o.reason.trim() && o.approver.trim() && o.date && r.inScope && r.addressed) {
    r.conclusion = o.conclusion as Conclusion; r.overridden = true;
  }
  return r;
}

/** An assessment made before the area on working culture does not know it. */
export const allDomains = (c: Case, states = allStates(c)) => DOMAINS.filter(d => d.code !== CULTURE || c.engagement.modules.culture).map(d => domainResult(d.code, c, states));

/** Once the area on working culture is done, it does not weigh in the overall conclusion, unless a person has overridden its own conclusion. */
export const weighs = (d: DomainResult) => d.code !== CULTURE || d.overridden || !['conditions', 'cannotAssess'].includes(d.conclusion);
export function overallConclusion(domains: DomainResult[]): Conclusion {
  const live = domains.filter(d => d.conclusion !== 'notInScope' && weighs(d));
  if (!live.length) return 'notStarted';
  for (const k of SEVERITY_ORDER) if (live.some(d => d.conclusion === k)) {
    if (k === 'notStarted') return live.every(d => d.conclusion === 'notStarted') ? 'notStarted' : 'incomplete';
    return k;
  }
  return 'notStarted';
}
