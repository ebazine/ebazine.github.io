// The organisation behind the controls: its posts and vacancies, its administrative capacity, and the level of practice that fits.
// Size can change how a control is solved, and how much is asked of the supporting controls. It never changes that the money, people and the law are protected.
// Too little capacity for the grant therefore never lowers what is needed. It leads to support, conditions or smaller steps.
import { contextResult } from './assess';
import type { Case, Control, Org, Practice } from './types';

export type Post = 'lead' | 'finance' | 'buy' | 'admin' | 'control' | 'monitor' | 'prog' | 'other';
/** `label` is also the label in the self-assessment form, where it is looked for when the form comes back. */
export const POSTS: { id: Post; name: string; label: string; about: string; office?: true }[] = [
  { id: 'lead', name: 'Management', label: 'Management posts', about: 'Director, deputies', office: true },
  { id: 'finance', name: 'Finance', label: 'Finance posts', about: 'Finance manager, accountants, cashiers', office: true },
  { id: 'buy', name: 'Purchasing and stores', label: 'Purchasing posts', about: 'Procurement, stores, vehicles', office: true },
  { id: 'admin', name: 'HR and administration', label: 'HR and admin posts', about: 'HR, payroll, office, IT', office: true },
  { id: 'control', name: 'Internal audit and compliance', label: 'Internal audit posts', about: 'Internal audit, risk, compliance', office: true },
  { id: 'monitor', name: 'Monitoring and evaluation', label: 'Monitoring posts', about: 'Monitoring, evaluation, reporting' },
  { id: 'prog', name: 'Programmes', label: 'Programme posts', about: 'Project managers, field staff' },
  { id: 'other', name: 'Other', label: 'Other posts', about: 'Drivers, guards, all others' },
];

export type CapId = 'people' | 'split' | 'skills' | 'systems' | 'lead' | 'cover';
export const CAP_ANSWERS = { yes: 'Enough', part: 'Only just', no: 'Not enough' } as const;
/** `help` is what a donor and a partner can agree on when the answer is weak. */
export const CAPACITY: { id: CapId; label: string; q: string; own: string; help: string }[] = [
  { id: 'people', label: 'People for the work', q: 'Are there enough people in finance and administration for this grant, on top of the work they already have?', own: 'Do you have enough people in finance and administration for the work you have and the new money?', help: 'Share or hire an accountant, paid from the grant. Start with a smaller amount and grow with the capacity.' },
  { id: 'split', label: 'Split of duties', q: 'Are there enough people to split approving, paying, recording and checking?', own: 'Are there enough people for different persons to approve, pay, record and check?', help: 'A board member approves payments above a set amount, and someone outside finance checks the bank reconciliation every month.' },
  { id: 'skills', label: 'Skills and experience', q: 'Do the people in these posts have the training and experience the grant needs?', own: 'Do the people in these posts have the training and experience they need?', help: 'Coaching by an outside accountant during the first year, and training on the donor’s rules before the first payment.' },
  { id: 'systems', label: 'Systems and tools', q: 'Do the accounting system, the files and the equipment match the size of the grant?', own: 'Do your accounting system, files and equipment match the work?', help: 'A simple accounting program with a code for each donor, and backup outside the office. Set-up costs in the budget.' },
  { id: 'lead', label: 'Time for oversight', q: 'Do management and the board have the time and knowledge to oversee the money?', own: 'Do management and the board have time and knowledge to oversee the money?', help: 'One board member responsible for finance, and a one-page financial report to the board every quarter.' },
  { id: 'cover', label: 'Cover for absence', q: 'Does the work go on when a key person is away, or leaves?', own: 'Does the work go on when a key person is away, or leaves?', help: 'A named stand-in for each key post, written handover notes, and the donor told when a key person leaves.' },
];

export const PRACTICE: Record<Practice, { label: string; text: string }> = {
  essential: { label: 'Essential', text: 'For a small organisation and a limited grant. The controls that protect money, people and the law must be in place (level 3), in a simple form. For supporting controls, such as work plans or a risk register, level 2 is enough.' },
  standard: { label: 'Standard', text: 'For most partners. Every control must be in place (level 3).' },
  advanced: { label: 'Advanced', text: 'For large grants or very high risk. Key controls must be well managed (level 4), and the others in place (level 3).' },
};
const ORDER: Practice[] = ['essential', 'standard', 'advanced'];

/** Controls whose form may follow the size of the organisation. All others protect money, people or the law directly, or are a condition of the agreement. */
export const SCALES = new Set('O.02 O.06 O.10 O.12 M.01 M.02 M.03 M.04 M.06 M.07 F.01 F.07 F.22 F.24 P.01 P.03 P.05 P.07 P.09 L.02 L.03 H.06 H.08 H.09 H.10 A.05 B.04 B.06 B.09 C.02 C.06 C.10 T.04 T.07 T.08 D.03 D.07 V.01 V.05 V.06 V.07 W.01 W.02 W.03 W.04 W.05 W.06 W.07 W.09'.split(' '));
/** Nothing can stand in for these, or for what the law asks. */
export const ABSOLUTE = new Set('S.04 A.04 B.07 C.05 C.07 T.01 T.02 T.06'.split(' '));
export const canReplace = (x: Control) => x.authority !== 'Law' && !ABSOLUTE.has(x.id);

/** A spot check looks at payments, not at the organisation. */
export const orgUsed = (c: Case) => c.engagement.type !== 'spot';
export const orgOf = (c: Case): Org | undefined => orgUsed(c) ? c.org : undefined;
export const practiceOf = (c: Case): Practice => orgOf(c)?.practice || 'standard';
/** The rating this control needs here. */
export function needOf(c: Case, x: Control): number {
  const p = practiceOf(c), key = x.tier !== 'standard';
  return p === 'essential' && !key && SCALES.has(x.id) ? 2 : p === 'advanced' && key && canReplace(x) ? 4 : 3;
}
export const blankOrg = (): Org => ({ posts: {}, vacant: '', cap: {}, practice: '', why: '' });
/** The record in a case that is being changed. */
export const orgIn = (c: Case): Org => c.org ??= blankOrg();

export interface OrgRow { id: Post; name: string; posts: number; filled: number | null; vacant: number | null }
export interface OrgFacts { rows: OrgRow[]; posts: number; filled: number; vacant: number; office: number; /** More people than posts. */ wrong: string[] }
export function orgFacts(c: Case): OrgFacts {
  const own = orgOf(c)?.posts ?? {}, rows = POSTS.flatMap((p): OrgRow[] => { const x = own[p.id]; return typeof x?.posts === 'number' ? [{ id: p.id, name: p.name, posts: x.posts, filled: x.filled, vacant: x.filled === null ? null : Math.max(0, x.posts - x.filled) }] : []; });
  const sum = (f: (r: OrgRow) => number | null) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  return { rows, posts: sum(r => r.posts), filled: sum(r => r.filled), vacant: sum(r => r.vacant), office: sum(r => POSTS.find(p => p.id === r.id)!.office ? r.filled : 0), wrong: rows.filter(r => (r.filled ?? 0) > r.posts).map(r => r.name) };
}
/** What the figures say about a question. It is shown beside it and answers nothing. */
export function capHint(c: Case, id: CapId): string {
  const f = orgFacts(c), at = (p: Post) => f.rows.find(r => r.id === p), fin = at('finance')?.filled, g = c.contribution.donorAnnual, n = (x: number) => Math.round(x).toLocaleString('en-GB');
  if (id === 'people' && typeof fin === 'number') return fin ? `${fin} ${fin === 1 ? 'person' : 'people'} in finance.${g ? ` The grant alone is ${n(g / fin)} ${c.contribution.currency} a year for each of them.` : ''}` : 'Nobody is in post in finance.';
  if (id === 'split' && f.rows.some(r => r.id === 'finance')) return f.office < 3 ? `Only ${f.office} in management, finance and administration. The four duties cannot be fully split between them.` : `${f.office} people in management, finance and administration.`;
  if (id === 'cover' && f.vacant) return `${f.vacant} of ${f.posts} posts ${f.vacant === 1 ? 'is' : 'are'} vacant.`;
  return '';
}

export type CapResult = 'enough' | 'support' | 'low';
export const CAP_RESULT: Record<CapResult, { label: string; text: string; tone: 'good' | 'warn' | 'bad' }> = {
  enough: { label: 'Enough for this grant', text: 'The partner can manage the grant with the people and systems it has.', tone: 'good' },
  support: { label: 'Enough with support', text: 'The partner can manage the grant if the weak points are dealt with.', tone: 'warn' },
  low: { label: 'Not enough yet', text: 'The grant asks for more than the partner can manage today. Agree on support, start smaller, or wait.', tone: 'bad' },
};
export function capacity(c: Case): { answered: number; weak: (typeof CAPACITY)[number][]; result: CapResult | null } {
  const cap = orgOf(c)?.cap ?? {}, v = (id: CapId) => cap[id]?.v || '', is = (x: string) => CAPACITY.filter(q => v(q.id) === x), no = is('no').length, part = is('part').length, answered = CAPACITY.filter(q => v(q.id)).length;
  return { answered, weak: [...is('no'), ...is('part')], result: answered < CAPACITY.length ? null : no >= 2 ? 'low' : no || part >= 2 ? 'support' : 'enough' };
}

/** Roughly how much of a currency makes one euro. Only used to tell a small grant from a large one. */
const PER_EURO: Record<string, number> = { EUR: 1, USD: 1, GBP: 1, CHF: 1, SEK: 10, NOK: 10, DKK: 8, RWF: 1500 };
export const GRANT_SIZE: [number, number] = [200_000, 3_000_000], SMALL_STAFF = 50;
export interface Suggestion { level: Practice | null; reasons: string[] }
/** The level follows from the money, the risk and the size. Few people alone never give a lower one. */
export function suggestPractice(c: Case): Suggestion {
  const f = orgFacts(c), g = c.contribution.donorAnnual, ccy = c.contribution.currency.trim().toUpperCase(), rate = PER_EURO[ccy], [small, large] = c.method.grantSize ?? GRANT_SIZE, risk = contextResult(c).level, n = (x: number) => Math.round(x).toLocaleString('en-GB');
  const top: string[] = [], no: string[] = [];
  if (risk === 'Very high') top.push('the context risk is very high');
  if (g && rate && g / rate >= large) top.push(`${n(g)} ${ccy} a year is a large grant`);
  if (top.length) return { level: 'advanced', reasons: top };
  if (!g || !f.filled) return { level: null, reasons: [!g && 'the grant per year, under The basics', !f.filled && 'the number of people in post'].filter(Boolean) as string[] };
  if (!rate) return { level: null, reasons: [] };
  if (g / rate > small) no.push(`${n(g)} ${ccy} a year is more than a small grant`);
  if (f.filled >= SMALL_STAFF) no.push(`${f.filled} people are in post`);
  if (c.engagement.modules.forwarding === 'yes') no.push('money is passed on to others');
  if (risk === 'High') no.push('the context risk is high');
  return no.length ? { level: 'standard', reasons: no } : { level: 'essential', reasons: [`${f.filled} people are in post`, `${n(g)} ${ccy} a year is a small grant`, 'no money is passed on'] };
}
/** A level below the suggestion needs a reason. */
export const needsWhy = (c: Case) => { const p = orgOf(c)?.practice, s = suggestPractice(c).level; return !!p && !!s && ORDER.indexOf(p) < ORDER.indexOf(s); };

/** What is still missing before the overview is complete. */
export function orgMissing(c: Case): string[] {
  const o = orgOf(c), f = orgFacts(c), k = capacity(c), has = (p: Post) => typeof o?.posts[p]?.posts === 'number' && typeof o.posts[p]!.filled === 'number';
  return [(!has('lead') || !has('finance')) && 'posts in management and finance', f.wrong.length && `more people than posts in ${f.wrong.join(', ').toLowerCase()}`, k.answered < CAPACITY.length && `${CAPACITY.length - k.answered} of ${CAPACITY.length} questions on capacity`, !o?.practice && 'the level of practice', needsWhy(c) && !o?.why.trim() && 'the reason for a lower level of practice'].filter(Boolean) as string[];
}

// ── In words, for the report and the slides ───────────────────────────
const many = (x: number, one: string, more = `${one}s`) => `${x} ${x === 1 ? one : more}`;
export function orgText(c: Case): string {
  const f = orgFacts(c); if (!f.rows.length) return '';
  return `The organisation has ${many(f.posts, 'post')}${f.rows.some(r => r.filled !== null) ? `, with ${many(f.filled, 'person', 'people')} in post. ${f.vacant ? `${many(f.vacant, 'post is', 'posts are')} vacant${f.posts ? ` (${Math.round(f.vacant / f.posts * 100)}%)` : ''}.` : 'No post is vacant.'} ${f.office} of those in post work in management, finance and administration.` : '.'}`;
}
export function practiceText(c: Case): string {
  const p = orgOf(c)?.practice; if (!p) return '';
  return { essential: 'The review used the essential level of practice, which fits a small organisation with a limited grant. Controls that protect money, people and the law must be in place. Supporting controls may be simpler.', standard: 'The review used the standard level of practice: every control must be in place, but best practice is not required.', advanced: 'The review used the advanced level of practice, because of the size of the grant or the risk. Key controls must be well managed, not only in place.' }[p];
}
export const hasOrg = (c: Case) => !!orgOf(c) && (orgFacts(c).rows.length > 0 || capacity(c).answered > 0 || !!orgOf(c)!.practice);
