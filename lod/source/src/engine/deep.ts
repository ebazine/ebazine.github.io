// The in-depth questions: sub-areas under each topic, with what to expect at each level of maturity.
// They support the rating of a control. They never set it, and they do not hold up the sign-off.
import type { Evaluation } from './decide';
import { DOMAINS } from './library';
import type { Case, DeepAnswer } from './types';

export interface DeepQuestion { key: string; q: string; look: string }
export interface DeepArea { id: string; domain: string; title: string; controls: string[]; why: string; small: string; who: string; see: string; levels: string[]; red: string; qs: DeepQuestion[] }
export const LEVELS = ['Missing', 'Ad hoc', 'In place', 'Well managed', 'Leading'];
export const VERDICTS: { value: DeepAnswer['v'] & string; label: string }[] = [{ value: 'good', label: 'Strong' }, { value: 'part', label: 'Partly' }, { value: 'weak', label: 'Weak' }, { value: 'na', label: 'Not relevant' }];

/** An answer belongs to the words of its question. If a question is reworded, its old answer is dropped rather than put under another question. */
function key(s: string): string { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return ((h ^ (h >>> 15)) >>> 0).toString(36); }

export function parseDeep(domain: string, text: string): DeepArea[] {
  const out: DeepArea[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (line.startsWith('## ')) { const [slug, title, controls] = line.slice(3).split('|').map(s => s.trim()); out.push({ id: `${domain}-${slug}`, domain, title, controls: controls.split(/\s+/), why: '', small: '', who: '', see: '', levels: [], red: '', qs: [] }); continue; }
    const a = out.at(-1), m = /^(\S+) (.*)$/.exec(line); if (!a || !m) throw new Error(`Cannot read: ${line}`);
    if (m[1] === '?') { const [q, look = ''] = m[2].split('>>').map(s => s.trim()); a.qs.push({ key: key(q), q, look }); }
    else if (/^[1-5]$/.test(m[1])) a.levels[Number(m[1]) - 1] = m[2];
    else if (m[1] === 'why' || m[1] === 'small' || m[1] === 'who' || m[1] === 'see' || m[1] === 'red') a[m[1]] = m[2];
    else throw new Error(`Cannot read: ${line}`);
  }
  return out;
}
const files = import.meta.glob<string>('../data/deep/*.txt', { eager: true, query: '?raw', import: 'default' });
export const DEEP: DeepArea[] = DOMAINS.flatMap(d => parseDeep(d.code, files[`../data/deep/${d.code}.txt`] ?? ''));
export const DEEP_AREA: Record<string, DeepArea> = Object.fromEntries(DEEP.map(a => [a.id, a]));
export const deepFor = (control: string) => DEEP.filter(a => a.controls.includes(control));

export interface DeepState { level: number | null; previous: number | null; note: string; answered: number; total: number; good: number; part: number; weak: number; suggest: number | null; started: boolean }
export function deepState(c: Case, a: DeepArea): DeepState {
  const d = c.deep?.[a.id], v = a.qs.map(q => d?.a[q.key]?.v ?? ''), n = (x: string) => v.filter(y => y === x).length, good = n('good'), part = n('part'), weak = n('weak'), counted = good + part + weak, answered = counted + n('na');
  // A suggestion needs half the questions. Half good and half weak is not "In place". Answers alone never suggest "Leading": that takes more than a good interview.
  const share = counted ? (good + part / 2) / counted : 0, enough = counted >= 3 && answered >= a.qs.length / 2;
  const suggest = !enough ? null : share < 0.2 ? 1 : share < 0.6 ? 2 : share < 0.85 ? 3 : 4;
  return { level: d?.level ?? null, previous: d?.previous ?? null, note: d?.note ?? '', answered, total: a.qs.length, good, part, weak, suggest, started: answered > 0 || !!d?.level || !!d?.note || a.qs.some(q => d?.a[q.key]?.note) };
}
export const blankDeep = () => ({ level: null, note: '', a: {} });
/** The area's record in a case that is being changed. */
export function deepOf(c: Case, id: string) { const all = c.deep ??= {}; return all[id] ??= blankDeep(); }

/** Weak and partly answers in words, for a finding or for "What you saw". */
export function weakPoints(c: Case, a: DeepArea): string[] {
  const d = c.deep?.[a.id]; if (!d) return [];
  return (['weak', 'part'] as const).flatMap(v => a.qs.filter(q => d.a[q.key]?.v === v).map(q => { const note = d.a[q.key].note?.trim(); return `${q.q} ${v === 'weak' ? 'Weak' : 'Partly'}${note ? `: ${note}` : '.'}`; }));
}

export const deepInScope = (ev: Evaluation, a: DeepArea) => ev.states.some(s => s.inScope && a.controls.includes(s.ctrl.id));
/** Where a closer look pays off most: weak controls first, then areas already begun but not finished. */
export function deepAdvice(c: Case, ev: Evaluation): { area: DeepArea; why: string }[] {
  const out: { area: DeepArea; why: string; n: number }[] = [];
  for (const a of DEEP) {
    const s = deepState(c, a); if (s.answered >= s.total || !deepInScope(ev, a)) continue;
    const low = ev.states.filter(x => a.controls.includes(x.ctrl.id) && x.status === 'rated' && (x.effective as number) <= 2);
    if (low.length) out.push({ area: a, why: `${low[0].ctrl.id} is rated ${low[0].effective}`, n: (low[0].effective as number) + (low.some(x => x.ctrl.tier !== 'standard') ? 0 : 0.5) });
    else if (s.answered) out.push({ area: a, why: `${s.answered} of ${s.total} answered`, n: 5 });
  }
  return out.sort((a, b) => a.n - b.n).slice(0, 6);
}
