// The spot check: real items that were picked, looked at and answered for. What they show about the money, and about the controls in practice.
import { contextResult } from './assess';

import { CONTROL } from './library';
import { SPOT, SPOT_AREAS, type SpotArea, type SpotQ } from './spotAreas';
import type { Case, SpotAnswer, SpotItem } from './types';

const num = (x: unknown) => typeof x === 'number' && isFinite(x) ? x : 0;
const ANSWER: Record<string, SpotAnswer> = { pass: 'ok', fail: 'bad', na: 'na' };
// Tests recorded before the spot check had its own items. The order is that of TXN_ATTRS and PROC_ATTRS.
const OLD: Record<string, string[]> = { pay: ['approved', 'invoice', 'budget', 'period', 'once', 'tax'], proc: ['method', 'compete', 'coi', 'eval', 'supplier', 'accepted', 'matched'] };
const old = (attrs: string[], area: string) => Object.fromEntries(OLD[area].map((k, i) => [k, ANSWER[attrs[i]]]).filter(([, v]) => v)) as Record<string, SpotAnswer>;

export const blankItem = (id: string, area: string, p: Partial<SpotItem> = {}): SpotItem => ({ id, area, ref: '', date: '', who: '', what: '', line: '', amount: null, basis: '', checks: {}, a: null, b: null, signs: [], note: '', place: '', questioned: null, ...p });

/** All items, with tests from earlier versions shown in the same form. Nothing is changed in the assessment itself. */
export function spotItems(c: Case): SpotItem[] {
  return [
    ...(c.testing.items ?? []),
    ...c.testing.txns.map(t => blankItem(`txn:${t.id}`, 'pay', { ref: t.voucher, date: t.date, who: t.payee, line: t.line, amount: t.amount, basis: t.basis, checks: old(t.attrs, 'pay'), questioned: t.questioned, old: true })),
    ...c.testing.proc.map(p => blankItem(`proc:${p.id}`, 'proc', { ref: p.ref, what: p.method, amount: p.value, checks: old(p.attrs, 'proc'), signs: p.indicators, note: p.note, old: true })),
  ];
}
/** Before a change: moves tests from earlier versions into the list of items. */
export function adopt(c: Case): SpotItem[] {
  if (!c.testing.items || c.testing.txns.length || c.testing.proc.length) { c.testing.items = spotItems(c); c.testing.txns = []; c.testing.proc = []; }
  return c.testing.items;
}

export const questions = (it: SpotItem): SpotQ[] => { const qs = SPOT[it.area]?.qs ?? []; return it.old && OLD[it.area] ? qs.filter(q => OLD[it.area].includes(q.key)) : it.only ? qs.filter(q => it.only!.includes(q.key) || it.checks[q.key]) : qs; };
export const isNamed = (it: SpotItem) => !!(it.ref.trim() || it.who.trim() || it.what.trim());
export const nameOf = (it: SpotItem) => [it.ref, it.who, it.what].map(x => x.trim()).filter(Boolean).join(', ') || `New ${SPOT[it.area]?.one ?? 'item'}`;
/** The difference between the papers and what was found, where it matters. */
export function gapOf(it: SpotItem): number | null {
  const n = SPOT[it.area]?.count; if (!n || it.a === null || it.b === null) return null;
  const d = it.a - it.b; return Math.abs(d) < 0.005 ? 0 : d > 0 || n.same ? d : 0;
}
/** The share of the amount that the difference stands for. Offered, never filled in. */
export function suggested(it: SpotItem): number | null {
  const d = gapOf(it), n = SPOT[it.area]?.count; if (!d || d < 0 || !n || n.same || !it.a) return null;
  if (n.both) return Math.round(d * 100) / 100;
  return it.amount && it.amount > 0 ? Math.round(it.amount * d / it.a * 100) / 100 : null;
}
export const failed = (it: SpotItem) => questions(it).filter(q => it.checks[q.key] === 'bad' || it.checks[q.key] === 'none');
export const hasProblem = (it: SpotItem) => failed(it).length > 0 || it.signs.length > 0 || !!gapOf(it) || num(it.questioned) > 0;
/** What is left to do for an item, in words. */
export function leftOf(it: SpotItem): string[] {
  const open = questions(it).filter(q => !it.checks[q.key]).length;
  return [!isNamed(it) && 'say what it is', open > 0 && `${open} ${open === 1 ? 'check' : 'checks'} left`, !it.old && !open && hasProblem(it) && !it.note.trim() && 'write what you saw'].filter(Boolean) as string[];
}
export const isDone = (it: SpotItem) => leftOf(it).length === 0;

/** The same spending followed from paper to paper counts once. */
function families(items: SpotItem[]): { root: SpotItem; all: SpotItem[] }[] {
  const by = new Map(items.map(x => [x.id, x])), top = (x: SpotItem) => { const seen = new Set<string>(); let y = x; while (y.from && by.has(y.from) && !seen.has(y.id)) { seen.add(y.id); y = by.get(y.from)!; } return y; };
  const out = new Map<string, { root: SpotItem; all: SpotItem[] }>();
  for (const x of items) { const r = top(x), f = out.get(r.id) ?? { root: r, all: [] }; f.all.push(x); out.set(r.id, f); }
  return [...out.values()];
}
export const chainOf = (items: SpotItem[], it: SpotItem) => families(items).find(f => f.all.includes(it))?.all ?? [it];

export interface AreaStat { area: SpotArea; picked: number; done: number; problems: number; value: number; questioned: number }
export function spotStats(c: Case) {
  const items = spotItems(c).filter(isNamed), done = items.filter(isDone), bad = done.filter(hasProblem);
  const fams = families(items).map(f => { const money = f.all.filter(x => SPOT[x.area]?.money), amount = Math.max(0, ...money.map(x => num(x.amount))), q = f.all.reduce((a, x) => a + Math.max(0, num(x.questioned)), 0);
    return { ...f, spending: money.length > 0, amount, done: f.all.every(isDone), questioned: amount ? Math.min(q, amount) : q, over: amount > 0 && q > amount }; });
  const spent = fams.filter(f => f.spending), finished = spent.filter(f => f.done), value = finished.reduce((a, f) => a + f.amount, 0), questioned = fams.reduce((a, f) => a + f.questioned, 0);
  const pop = num(c.testing.population.value);
  const areas: AreaStat[] = SPOT_AREAS.map(area => { const own = items.filter(x => x.area === area.id), ready = own.filter(isDone); return { area, picked: own.length, done: ready.length, problems: ready.filter(hasProblem).length, value: ready.reduce((a, x) => a + (area.money ? num(x.amount) : 0), 0), questioned: own.reduce((a, x) => a + num(x.questioned), 0) }; });
  const level = contextResult(c).level, need = Math.min(c.method.sampleSizes[level ?? 'Medium'] ?? 25, c.testing.population.count ?? Infinity);
  return { items, entered: items.length, complete: done.length, incomplete: items.length - done.length, problems: bad.length, rate: done.length ? bad.length / done.length : null,
    need, level, tested: finished.length, started: spent.length, value, questioned, coverage: pop ? value / pop : null, share: value ? questioned / value : null, areas };
}

/** From this share of the money looked at, questioned costs make the result unsatisfactory. In percent; can be changed under Method settings. */
export const SPOT_LIMIT = 5;
export const spotLimit = (c: Case) => c.method.spotLimit ?? SPOT_LIMIT;

export interface Practice { id: string; title: string; ok: number; bad: number; none: number; tested: number; oe: number | 'nt' | null; clash: boolean; items: { it: SpotItem; q: SpotQ }[] }
/** Each control as it was seen to work in the items. A yes to a check is one case where the control held. */
export function inPractice(c: Case): Practice[] {
  const m = new Map<string, Practice>();
  for (const it of spotItems(c).filter(isNamed)) for (const q of questions(it)) { const v = it.checks[q.key]; if (!v || v === 'na') continue;
    for (const id of q.ctl) { if (!CONTROL[id]) continue; const p = m.get(id) ?? { id, title: CONTROL[id].title, ok: 0, bad: 0, none: 0, tested: 0, oe: c.ratings[id]?.oe ?? null, clash: false, items: [] }; p.tested++; p[v]++; if (v !== 'ok') p.items.push({ it, q }); m.set(id, p); } }
  return [...m.values()].map(p => ({ ...p, clash: typeof p.oe === 'number' && p.oe >= 4 && (p.bad + p.none) / p.tested > 0.1 })).sort((a, b) => (b.bad + b.none) / b.tested - (a.bad + a.none) / a.tested || b.tested - a.tested || a.id.localeCompare(b.id));
}
export const held = (p: Practice) => `held in ${p.ok} of ${p.tested} ${p.tested === 1 ? 'case' : 'cases'}`;
/** One sentence for the rating of a control, as fact. */
export const practiceText = (p: Practice) => `Spot check: ${held(p)}.${p.items.length ? ` Not in ${p.items.slice(0, 4).map(x => nameOf(x.it)).join('; ')}${p.items.length > 4 ? ` and ${p.items.length - 4} more` : ''}.` : ''}`;

const lower = (s: string) => s.replace(/^[A-Z](?=[a-z])/, x => x.toLowerCase());
/** What was wrong with an item, as facts for a finding. */
export function problemText(it: SpotItem): string {
  const no = failed(it), bad = no.filter(q => it.checks[q.key] === 'bad'), none = no.filter(q => it.checks[q.key] === 'none'), g = gapOf(it), n = SPOT[it.area]?.count, f = (x: number) => x.toLocaleString('en-GB', { maximumFractionDigits: 2 });
  return [it.note.trim(), g && n ? `${n.a}: ${f(it.a!)}. ${n.b}: ${f(it.b!)}.` : '', bad.length ? `The answer is no to: ${bad.map(q => `“${q.q}”`).join(' ')}` : '', none.length ? `The partner could not show: ${none.map(q => `“${q.q}”`).join(' ')}` : '', it.signs.length ? `Warning signs: ${it.signs.map(lower).join('; ')}.` : ''].filter(Boolean).join(' ');
}
export const problemShort = (it: SpotItem): string => { const no = failed(it).length, g = gapOf(it); return [no && `${no} ${no === 1 ? 'check' : 'checks'} not in order`, g && 'the figures do not agree', it.signs.length && `${it.signs.length} warning ${it.signs.length === 1 ? 'sign' : 'signs'}`, !no && !g && !it.signs.length && 'amount questioned'].filter(Boolean).join(', '); };
