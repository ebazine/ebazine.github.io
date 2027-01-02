// What the review scored and where it put its weight. It describes the work done, and never changes a rating or the recommendation.
import { ownGaps } from './own';
import type { Conclusion } from './assess';
import type { Evaluation } from './decide';
import { CAP_RESULT, capacity } from './org';
import { areasOf, deepInScope, deepState, homeOf } from './deep';
import { CONTROL, DOMAIN, DOMAINS } from './library';
import type { Case } from './types';

export const AREA_TYPES: { id: string; label: string; topics: string[] }[] = [
  { id: 'money', label: 'Money and purchasing', topics: ['S', 'F', 'B', 'P'] },
  { id: 'governance', label: 'Governance and control', topics: ['O', 'M', 'A'] },
  { id: 'people', label: 'People and safeguarding', topics: ['H', 'W', 'T'] },
  { id: 'integrity', label: 'Integrity and sanctions', topics: ['C'] },
  { id: 'delivery', label: 'Delivery and assets', topics: ['V', 'L'] },
  { id: 'law', label: 'Data and legal duties', topics: ['D', 'R'] },
];
export type Depth = 'none' | 'light' | 'talk' | 'standard' | 'deep';
export const DEPTH: Record<Depth, { label: string; text: string }> = {
  none: { label: 'Not reviewed', text: 'nothing is answered yet' },
  light: { label: 'Light', text: 'fewer than 80% of the controls are answered, or fewer than half of the answers rest on documents' },
  talk: { label: 'Mostly talk', text: 'at least a third of the questions are asked, but fewer than half of the control answers rest on documents' },
  standard: { label: 'Standard', text: 'at least 80% of the controls are answered, and at least half of the answers rest on documents' },
  deep: { label: 'In depth', text: 'as standard, and at least a third of the questions in the sub-topics are asked too' },
};
export type Proof = 'verified' | 'partly' | 'asserted' | 'notprovided' | 'scope';
export const PROOF: { id: Proof; label: string }[] = [
  { id: 'verified', label: 'Documents read and tested' }, { id: 'partly', label: 'Some of the evidence seen' }, { id: 'asserted', label: 'Only what the partner said' },
  { id: 'notprovided', label: 'Asked for, not provided' }, { id: 'scope', label: 'Could not be tested' },
];

export interface TopicAnalysis {
  code: string; name: string; controls: number; controlsDone: number; questions: number; questionsDone: number; strong: number; part: number; weak: number;
  counts: number[]; average: number | null; previous: number | null; conclusion: Conclusion; proof: Record<Proof, number>; documented: number; depth: Depth; gap: string[];
}
export interface TypeAnalysis { id: string; label: string; topics: string[]; done: number; share: number; even: number }
export interface Look { text: string; view: string; sub?: string }
export interface Analysis {
  topics: TopicAnalysis[]; types: TypeAnalysis[]; proof: Record<Proof, number>; controls: number; controlsDone: number; questions: number; questionsDone: number;
  rated: number; average: number | null; high: number; low: number; gap: string[]; held: string[]; text: string[]; looks: Look[];
}

const sum = (n: number[]) => n.reduce((a, b) => a + b, 0), per = (n: number) => `${Math.round(n * 100)}%`, some = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const join = (x: string[]) => x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x.at(-1)}`;
const noProof = (): Record<Proof, number> => ({ verified: 0, partly: 0, asserted: 0, notprovided: 0, scope: 0 });

export function analyse(c: Case, ev: Evaluation): Analysis {
  const topics = DOMAINS.flatMap((d): TopicAnalysis[] => {
    const own = ev.states.filter(s => s.ctrl.domain === d.code && s.inScope), res = ev.domains.find(x => x.code === d.code); if (!res) return [];
    const subs = areasOf(c).filter(a => a.domain === d.code).map(a => ({ a, s: deepState(c, a) })).filter(x => deepInScope(ev, x.a) || x.s.answered > 0);
    if (!own.length && !subs.some(x => x.s.answered)) return [];
    const done = own.filter(s => s.status !== 'unaddressed'), rated = own.filter(s => s.status === 'rated'), proof = noProof();
    for (const s of done) proof[(s.status === 'rated' ? s.evidenceUsed : s.status) as Proof]++;
    const questions = sum(subs.map(x => x.s.total)), questionsDone = sum(subs.map(x => x.s.answered)), documented = done.length ? (proof.verified + proof.partly) / done.length : 0;
    const asked = questions > 0 && questionsDone / questions >= 1 / 3, sound = own.length > 0 && done.length / own.length >= 0.8 && documented >= 0.5;
    return [{
      code: d.code, name: DOMAIN[d.code].name, controls: own.length, controlsDone: done.length, questions, questionsDone, strong: sum(subs.map(x => x.s.good)), part: sum(subs.map(x => x.s.part)), weak: sum(subs.map(x => x.s.weak)),
      counts: [1, 2, 3, 4, 5].map(n => rated.filter(s => s.effective === n).length), average: res.average, previous: res.previousAverage, conclusion: res.conclusion, proof, documented,
      depth: !done.length && !questionsDone ? 'none' : sound ? (asked ? 'deep' : 'standard') : asked && documented < 0.5 ? 'talk' : 'light',
      gap: rated.filter(s => { const r = c.ratings[s.ctrl.id]; return typeof r.oe === 'number' && r.oe < (r.design as number); }).map(s => s.ctrl.id),
    }];
  });
  const answers = (t: TopicAnalysis) => t.controlsDone + t.questionsDone, possible = (t: TopicAnalysis) => t.controls + t.questions, all = sum(topics.map(answers)), room = sum(topics.map(possible));
  const types = AREA_TYPES.flatMap((y): TypeAnalysis[] => { const own = topics.filter(t => y.topics.includes(t.code)), done = sum(own.map(answers)); return own.length ? [{ ...y, topics: own.map(t => t.name), done, share: all ? done / all : 0, even: room ? sum(own.map(possible)) / room : 0 }] : []; });
  const rated = ev.states.filter(s => s.status === 'rated'), eff = rated.map(s => s.effective as number), proof = noProof(); for (const t of topics) for (const p of PROOF) proof[p.id] += t.proof[p.id];
  // Held down by the evidence alone: paper and practice were both marked higher.
  const held = rated.filter(s => { const r = c.ratings[s.ctrl.id]; return Math.min(r.design as number, r.oe === 'nt' ? c.method.capNotTestable : r.oe as number) > (s.effective as number); }).map(s => s.ctrl.id);
  const a: Analysis = {
    topics, types, proof, controls: sum(topics.map(t => t.controls)), controlsDone: sum(topics.map(t => t.controlsDone)), questions: sum(topics.map(t => t.questions)), questionsDone: sum(topics.map(t => t.questionsDone)),
    rated: eff.length, average: eff.length ? sum(eff) / eff.length : null, high: eff.filter(x => x >= 4).length, low: eff.filter(x => x <= 2).length, gap: topics.flatMap(t => t.gap), held, text: [], looks: [],
  };
  a.text = words(a);
  const below = rated.filter(s => s.short).length, k = capacity(c).result;
  if (rated.length && c.org?.practice) a.text.push(`${below ? `${some(below, 'control is', 'controls are')} below the level needed here` : 'No rated control is below the level needed here'} (${c.org.practice} practice).${k ? ` Administrative capacity: ${CAP_RESULT[k].label.toLowerCase()}.` : ''}`); a.looks = looks(c, ev, a);
  return a;
}

function words(a: Analysis): string[] {
  if (!a.controlsDone && !a.questionsDone) return [];
  const out = [`The review answered ${a.controlsDone} of ${some(a.controls, 'control')} and ${a.questionsDone} of ${some(a.questions, 'question')} in the sub-topics.`];
  if (a.average !== null) {
    out.push(`The average rating is ${a.average.toFixed(1)} out of 5. ${some(a.high, 'control is', 'controls are')} rated 4 or 5, and ${some(a.low, 'control is', 'controls are')} rated 1 or 2.`);
    const by = a.topics.filter(t => t.average !== null).sort((x, y) => (y.average as number) - (x.average as number)), f = (t: TopicAnalysis) => `${t.name} (${(t.average as number).toFixed(1)})`;
    if (by.length >= 4) out.push(`Highest scores: ${join(by.slice(0, 2).map(f))}. Lowest scores: ${join(by.slice(-2).reverse().map(f))}.`);
  }
  const most = [...a.types].sort((x, y) => y.share - x.share)[0], more = [...a.types].filter(t => t.share - t.even >= 0.02).sort((x, y) => (y.share - y.even) - (x.share - x.even)), less = [...a.types].filter(t => t.even - t.share >= 0.02).sort((x, y) => (y.even - y.share) - (x.even - x.share));
  if (most) out.push(`Most answers are about ${most.label.toLowerCase()} (${per(most.share)}). ${more.length ? `For its size, ${more[0].label.toLowerCase()} got the most attention${less.length ? `, and ${less[0].label.toLowerCase()} the least` : ''}.` : less.length ? `For its size, ${less[0].label.toLowerCase()} got the least attention.` : 'For their size, the types of area got about the same attention.'}`);
  const deep = a.topics.filter(t => t.depth === 'deep'), thin = a.topics.filter(t => t.depth === 'light' || t.depth === 'none' || t.depth === 'talk');
  out.push([deep.length ? `Reviewed in depth: ${join(deep.map(t => t.name))}.` : 'No topic was reviewed in depth.', thin.length ? `Reviewed only lightly: ${join(thin.map(t => t.name))}.` : ''].filter(Boolean).join(' '));
  if (a.controlsDone) out.push(`${per((a.proof.verified) / a.controlsDone)} of the control answers rest on documents that were read and tested${a.proof.asserted ? `, and ${per(a.proof.asserted / a.controlsDone)} only on what the partner said` : ''}.`);
  if (a.gap.length) out.push(`For ${some(a.gap.length, 'control')}, practice is weaker than the rules on paper.`);
  return out;
}

/** Where the scores, the depth of the review and the answers do not fit together. */
function looks(c: Case, ev: Evaluation, a: Analysis): Look[] {
  const out: Look[] = [], lit = ['none', 'light', 'talk'];
  for (const t of a.topics) if (t.depth === 'none') out.push({ text: `${t.name} has not been reviewed.`, view: 'controls', sub: t.code });
  for (const x of areasOf(c)) {
    const s = deepState(c, x); if (!(s.level !== null && s.level <= 2 || s.suggest !== null && s.suggest <= 2)) continue;
    for (const id of x.controls.filter(id => homeOf(CONTROL[id], areasOf(c)).id === x.id)) { const st = ev.states.find(y => y.ctrl.id === id); if (st?.status === 'rated' && (st.effective as number) >= 4) out.push({ text: `${id} is rated ${st.effective}, but the answers on ${x.title.toLowerCase()} are weak.`, view: 'controls', sub: id }); }
  }
  for (const t of a.topics) if (t.average !== null && lit.includes(t.depth)) {
    if (t.average <= 2.5) out.push({ text: `${t.name} scores low (${t.average.toFixed(1)}) after only a light review. The cause may not be found yet.`, view: 'controls', sub: t.code });
    else if (t.average >= 3.5) out.push({ text: `${t.name} scores high (${t.average.toFixed(1)}) after only a light review.`, view: 'controls', sub: t.code });
  }
  for (const g of ownGaps(c, ev)) out.push({ text: `${g.text}: ${g.ids.join(', ')}.`, view: 'controls', sub: g.ids[0] });
  const bare = ev.states.filter(s => s.inScope && s.ctrl.tier !== 'standard' && (s.status === 'notprovided' || s.status === 'scope' || s.status === 'rated' && s.evidenceUsed === 'asserted'));
  if (bare.length) out.push({ text: `${some(bare.length, 'key control has', 'key controls have')} no documents behind ${bare.length === 1 ? 'it' : 'them'}: ${bare.map(s => s.ctrl.id).join(', ')}.`, view: 'controls', sub: bare[0].ctrl.id });
  if (a.held.length) out.push({ text: `${some(a.held.length, 'rating is', 'ratings are')} held down only by thin evidence, and could rise with documents: ${a.held.join(', ')}.`, view: 'controls', sub: a.held[0] });
  for (const t of a.topics) if (t.average !== null && t.average <= 3 && t.depth === 'standard' && !t.questionsDone) out.push({ text: `${t.name} scores ${t.average.toFixed(1)}. The questions in its sub-topics have not been used to find out why.`, view: 'controls', sub: t.code });
  return out;
}
