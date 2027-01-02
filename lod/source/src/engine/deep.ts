// The sub-topics under each topic: a few broad questions with guidance, and what to expect at each level of maturity.
// They support the rating of a control. They never set it, and they do not hold up the sign-off.
import type { Evaluation } from './decide';
import { CONTROL, DOMAINS, newQuestions } from './library';
import type { Case, Control, DeepAnswer } from './types';

/** A point to cover while asking a question, and what a good answer sounds like. */
export interface DeepPoint { key: string; q: string; look: string; /** The framework it comes from. */ from?: string }
export interface DeepQuestion { key: string; q: string; points: DeepPoint[]; /** The key it had before it was shortened. */ was?: string }
export interface DeepArea { id: string; domain: string; title: string; controls: string[]; home: string[]; why: string; small: string; who: string; see: string; levels: string[]; red: string; qs: DeepQuestion[] }
export const LEVELS = ['Missing', 'Ad hoc', 'In place', 'Well managed', 'Leading'];
export const VERDICTS: { value: DeepAnswer['v'] & string; label: string }[] = [{ value: 'good', label: 'Strong' }, { value: 'part', label: 'Partly' }, { value: 'weak', label: 'Weak' }, { value: 'na', label: 'Not relevant' }];

/** An answer belongs to the words of its question. If a question is reworded, its old answer is dropped rather than put under another question. */
function key(s: string): string { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return ((h ^ (h >>> 15)) >>> 0).toString(36); }

/** "? new ~~ old" holds a shortened question and how it read before. "- point >> good answer :: framework" names where a point comes from. */
export function parseDeep(domain: string, text: string, first = false): DeepArea[] {
  const out: DeepArea[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line.startsWith('## ')) { const [slug, title, controls] = line.slice(3).split('|').map(s => s.trim()); out.push({ id: `${domain}-${slug}`, domain, title, controls: controls.replaceAll('*', '').split(/\s+/), home: controls.split(/\s+/).filter(x => x.endsWith('*')).map(x => x.slice(0, -1)), why: '', small: '', who: '', see: '', levels: [], red: '', qs: [] }); continue; }
    const a = out.at(-1), m = /^(\S+) (.*)$/.exec(line); if (!a || !m) throw new Error(`Cannot read: ${line}`);
    if (m[1] === '?') { const [now, old] = m[2].split(' ~~ ').map(s => s.trim()), q = first && old ? old : now; a.qs.push({ key: `q${key(q)}`, q, points: [], ...(!first && old ? { was: `q${key(old)}` } : {}) }); }
    else if (m[1] === '-' && a.qs.length) { const [q, rest = ''] = m[2].split('>>').map(s => s.trim()), [look, from] = rest.split(' :: ').map(s => s.trim()); a.qs.at(-1)!.points.push({ key: key(q), q, look, ...(from ? { from } : {}) }); }
    else if (/^[1-5]$/.test(m[1])) a.levels[Number(m[1]) - 1] = m[2];
    else if (m[1] === 'why' || m[1] === 'small' || m[1] === 'who' || m[1] === 'see' || m[1] === 'red') a[m[1]] = m[2];
    else throw new Error(`Cannot read: ${line}`);
  }
  return out;
}
const files = import.meta.glob<string>('../data/deep/*.txt', { eager: true, query: '?raw', import: 'default' });
export const DEEP: DeepArea[] = DOMAINS.flatMap(d => parseDeep(d.code, files[`../data/deep/${d.code}.txt`] ?? ''));
export const DEEP_AREA: Record<string, DeepArea> = Object.fromEntries(DEEP.map(a => [a.id, a]));

// The first set: the questions before they were shortened, and the six recruitment sub-topics that are now two.
const retired = import.meta.glob<string>('../data/old/*.txt', { eager: true, query: '?raw', import: 'default' });
const MERGED: Record<string, string> = { 'H-need': 'H-post', 'H-tor': 'H-post', 'H-advert': 'H-post', 'H-shortlist': 'H-choose', 'H-interview': 'H-choose', 'H-select': 'H-choose' };
let first: DeepArea[] | null = null;
const firstSet = () => first ??= DOMAINS.flatMap(d => [...parseDeep(d.code, retired[`../data/old/${d.code}.txt`] ?? '', true), ...parseDeep(d.code, files[`../data/deep/${d.code}.txt`] ?? '', true)])
  .filter(a => !Object.values(MERGED).includes(a.id)).filter(a => a.controls.some(x => !CONTROL[x]?.since)).map(a => ({ ...a, controls: a.controls.filter(x => !CONTROL[x]?.since), home: a.home.filter(x => !CONTROL[x]?.since) }));
/** The sub-topics an assessment uses. */
export const areasOf = (c: Case): DeepArea[] => newQuestions(c) ? DEEP : firstSet();
export const areaOf = (c: Case, id: string): DeepArea | undefined => newQuestions(c) ? DEEP_AREA[id] : firstSet().find(a => a.id === id);
/** Moves an open assessment to the present questions. Answers stay under their question; those to merged sub-topics are kept as text in the summary. */
export function moveOn(c: Case): void {
  if (newQuestions(c)) return;
  for (const a of firstSet()) { const to = MERGED[a.id], d = c.deep?.[a.id]; if (!to || !d) continue;
    const said = a.qs.map(q => ({ q, x: answerOf(c, a, q) })).filter(({ x }) => x.v || x.note.trim()).map(({ q, x }) => `${q.q} ${[VERDICTS.find(v => v.value === x.v)?.label, x.note.trim()].filter(Boolean).join(': ')}`);
    const text = [d.level ? `${a.title}: level ${d.level}.` : '', d.note.trim(), ...said].filter(Boolean).join('\n');
    if (text) { const r = deepOf(c, to); r.note = [r.note.trim(), text].filter(Boolean).join('\n\n'); } delete c.deep![a.id]; }
  c.questions = 2;
}
export const deepFor = (control: string, areas = DEEP) => areas.filter(a => a.controls.includes(control));
/** The one sub-topic a control is listed under: within its own topic, where it is marked with a star, or else first where it is the main control. */
export const homeOf = (ctrl: Control, areas = DEEP) => { const own = areas.filter(a => a.domain === ctrl.domain && a.controls.includes(ctrl.id)); return own.find(a => a.home.includes(ctrl.id)) ?? own.find(a => a.controls[0] === ctrl.id) ?? own[0]; };

/** The answer to a question. Version 2.3 had an answer for each point, so those are read as one answer until the question is answered anew. */
export function answerOf(c: Case, a: DeepArea, q: DeepQuestion): DeepAnswer {
  const r = c.deep?.[a.id]?.a ?? {}; if (r[q.key]) return r[q.key]; if (q.was && r[q.was]) return r[q.was];
  const old = q.points.filter(p => r[p.key]?.v || r[p.key]?.note), v = new Set(old.map(p => r[p.key].v).filter(x => x && x !== 'na'));
  const label = (x: string) => VERDICTS.find(y => y.value === x)?.label;
  return { v: v.size > 1 ? 'part' : [...v][0] ?? (old.length && old.every(p => r[p.key].v === 'na') ? 'na' : ''), note: old.filter(p => r[p.key].note || r[p.key].v === 'weak' || r[p.key].v === 'part').map(p => [p.q, label(r[p.key].v), r[p.key].note].filter(Boolean).join(' – ')).join('\n') };
}

export interface DeepState { level: number | null; previous: number | null; note: string; answered: number; total: number; good: number; part: number; weak: number; suggest: number | null; started: boolean }
export function deepState(c: Case, a: DeepArea): DeepState {
  const d = c.deep?.[a.id], said = a.qs.map(q => answerOf(c, a, q)), v = said.map(x => x.v), n = (x: string) => v.filter(y => y === x).length, good = n('good'), part = n('part'), weak = n('weak'), counted = good + part + weak, answered = counted + n('na');
  // A suggestion needs at least two answers. Half good and half weak is not "In place". Answers alone never suggest "Leading": that takes more than a good interview.
  const share = counted ? (good + part / 2) / counted : 0, enough = counted >= 2 && answered >= a.qs.length / 2;
  const suggest = !enough ? null : share < 0.2 ? 1 : share < 0.6 ? 2 : share < 0.85 ? 3 : 4;
  return { level: d?.level ?? null, previous: d?.previous ?? null, note: d?.note ?? '', answered, total: a.qs.length, good, part, weak, suggest, started: answered > 0 || !!d?.level || !!d?.note || said.some(x => x.note) };
}
export const blankDeep = () => ({ level: null, note: '', a: {} });
/** The area's record in a case that is being changed. */
export function deepOf(c: Case, id: string) { const all = c.deep ??= {}; return all[id] ??= blankDeep(); }

/** Weak and partly answers in words, for a finding or for "What you saw". */
export function weakPoints(c: Case, a: DeepArea): string[] {
  if (!c.deep?.[a.id]) return [];
  return (['weak', 'part'] as const).flatMap(v => a.qs.filter(q => answerOf(c, a, q).v === v).map(q => { const note = answerOf(c, a, q).note.trim(); return `${q.q} ${v === 'weak' ? 'Weak' : 'Partly'}${note ? `: ${note}` : '.'}`; }));
}

export const deepInScope = (ev: Evaluation, a: DeepArea) => ev.states.some(s => s.inScope && a.controls.includes(s.ctrl.id));
