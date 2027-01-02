// The focus quiz: a few questions about what the partner does, and from them what a spot check should look at most.
// It gives advice. The reviewer can change every number and every question, and nothing here sets a rating.
import { orgFacts } from './org';
import { spotStats } from './spot';
import { SPOT, SPOT_AREAS } from './spotAreas';
import type { Case, Focus } from './types';

/** What a spot check can focus on: the kinds of items that belong to it, and the sub-topics with more questions. */
export interface Theme { id: string; title: string; risk: string; areas: string[]; deep: string[] }
export const THEMES: Theme[] = [
  { id: 'buy', title: 'Purchases', risk: 'Money can be lost when the choice of supplier is steered, prices are too high, or goods never arrive.', areas: ['proc', 'goods'], deep: ['P-invite', 'P-evaluate', 'P-receive'] },
  { id: 'works', title: 'Building works and results on site', risk: 'What was built or done can be less, or worse, than what was paid for and reported.', areas: ['goods', 'results'], deep: ['V-works', 'V-progress', 'P-contracts'] },
  { id: 'hire', title: 'Recruitment', risk: 'Posts can go to friends and relatives, or to people who should not be let near the money or the participants.', areas: ['hire'], deep: ['H-post', 'H-choose', 'H-checks'] },
  { id: 'staff', title: 'Salaries and staff', risk: 'The project can be charged for people who do not exist, or for time that was spent on something else.', areas: ['staff', 'tax'], deep: ['H-payroll', 'H-time', 'H-contract'] },
  { id: 'consult', title: 'Consultants and services', risk: 'Work that cannot be touched is easy to overcharge for, and hard to prove.', areas: ['consult'], deep: ['P-consult', 'P-spec', 'V-value'] },
  { id: 'events', title: 'Workshops and travel', risk: 'Participants, days and nights can be made up, or paid for twice.', areas: ['events', 'travel'], deep: ['B-travel', 'F-advances'] },
  { id: 'stores', title: 'Goods handed out to people', risk: 'Goods can disappear on the way, or go to the wrong people.', areas: ['stores', 'goods'], deep: ['V-distribute', 'V-target', 'L-stores'] },
  { id: 'cashout', title: 'Cash handed out to people', risk: 'Names can be made up, and people can be made to give back a share.', areas: ['cashout'], deep: ['F-mobile', 'V-target', 'M-voice'] },
  { id: 'onward', title: 'Money passed on to others', risk: 'Control gets weaker with each step that the money takes.', areas: ['forward'], deep: ['S-choose', 'S-subagree', 'S-subfollow'] },
  { id: 'fuel', title: 'Vehicles and fuel', risk: 'Fuel and repairs are small sums, paid often, that can leak for years.', areas: ['fuel'], deep: ['L-vehicles', 'L-fuel'] },
  { id: 'cash', title: 'Cash, bank and advances', risk: 'Cash leaves few traces, and old advances can hide money that is gone.', areas: ['bank', 'advance'], deep: ['F-cash', 'F-reconcile', 'F-advances'] },
  { id: 'books', title: 'Payments and shared costs', risk: 'Where few people handle the money, or it has grown fast, mistakes and misuse are not stopped in time.', areas: ['pay', 'shared'], deep: ['F-duties', 'F-approve', 'F-share'] },
  { id: 'it', title: 'IT security', risk: 'One stolen password or a false email can empty an account, or expose people.', areas: ['it'], deep: ['D-accessrights', 'D-phish', 'D-sensitive'] },
  { id: 'safe', title: 'Security and protection of people', risk: 'Staff and participants can be harmed, and no one may dare to say so.', areas: ['safe'], deep: ['H-care', 'T-seahreport', 'M-context'] },
];
export const THEME = Object.fromEntries(THEMES.map(t => [t.id, t])) as Record<string, Theme>;

export interface QuizOption { id: string; label: string; text?: string; /** Points for each focus. */ p?: Record<string, number>; /** Checks that must then be asked: kind of item, and the check. */ must?: string[]; /** How it reads as a reason. */ why?: string }
export interface QuizQ { id: string; part: string; q: string; help?: string; /** How many answers can be chosen. One if left out. */ max?: number; options: QuizOption[] }
const PART = ['What the partner does', 'Where and how it works', 'What you already know'];
const o = (id: string, label: string, p: Record<string, number> = {}, why = '', must: string[] = [], text = ''): QuizOption => ({ id, label, ...(text ? { text } : {}), p, why, must });
/** "Not sure" counts a little, because what no one knows is a reason to look. */
const unsure = (p: Record<string, number>, about: string) => o('?', 'Not sure', p, `you are not sure ${about}`);
export const QUIZ: QuizQ[] = [
  { id: 'spend', part: PART[0], q: 'Where does most of the money go?', help: 'Choose up to three.', max: 3, options: [
    o('goods', 'Goods and equipment', { buy: 3 }, 'much of the money goes to goods and equipment'), o('works', 'Building works', { works: 4, buy: 1 }, 'much of the money goes to building works', ['proc.eval', 'goods.works']), o('staff', 'Salaries', { staff: 4 }, 'much of the money goes to salaries', ['staff.share']),
    o('consult', 'Consultants and services', { consult: 4 }, 'much of the money goes to consultants', ['consult.own']), o('events', 'Workshops and travel', { events: 4 }, 'much of the money goes to workshops and travel', ['events.list', 'travel.overlap']), o('cars', 'Vehicles and fuel', { fuel: 4 }, 'much of the money goes to vehicles and fuel', ['fuel.trips']), o('give', 'Goods or cash to people', { stores: 1, cashout: 1 }, 'much of the money goes to people directly'), o('grants', 'Grants to other organisations', { onward: 3 }, 'much of the money goes to other organisations')] },
  { id: 'buy', part: PART[0], q: 'How much does the partner buy?', options: [o('no', 'Little'), o('some', 'Small things, now and then', { buy: 1 }, 'it buys small things now and then'), o('much', 'A lot, or a few large purchases', { buy: 4 }, 'it buys a lot, or makes large purchases', ['proc.eval', 'proc.price']), unsure({ buy: 2 }, 'how much it buys')] },
  { id: 'hire', part: PART[0], q: 'Will the partner recruit during the project?', options: [o('no', 'No, the staff are in place'), o('some', 'One or two people', { hire: 2 }, 'it will recruit one or two people'), o('much', 'Many people, or key posts', { hire: 5 }, 'it will recruit many people, or key posts', ['hire.need', 'hire.approved']), unsure({ hire: 2 }, 'if it will recruit')] },
  { id: 'give', part: PART[0], q: 'Does the partner give something directly to people?', options: [o('no', 'No'), o('goods', 'Goods, such as seeds or kits', { stores: 4 }, 'it hands out goods', ['stores.flow']), o('cash', 'Cash or mobile money', { cashout: 4, cash: 1 }, 'it hands out cash or mobile money', ['cashout.list', 'cashout.rights']), o('both', 'Both', { stores: 4, cashout: 4, cash: 1 }, 'it hands out both goods and cash', ['stores.flow', 'cashout.list']), unsure({ stores: 2, cashout: 2 }, 'if it gives something directly to people')] },
  { id: 'onward', part: PART[0], q: 'Does the partner pass money on to other organisations?', options: [o('no', 'No'), o('one', 'To one or two', { onward: 3 }, 'it passes money on to other organisations'), o('many', 'To several, or they pass it on again', { onward: 5 }, 'it passes money on to several organisations, or in several steps', ['forward.agreement', 'forward.onward']), unsure({ onward: 2 }, 'if it passes money on')] },

  { id: 'field', part: PART[1], q: 'Where does the work take place?', options: [o('one', 'Close to one office'), o('more', 'At several offices or places', { works: 1, fuel: 2, events: 1 }, 'it works in several places'), o('far', 'In places that are hard to visit', { works: 3, fuel: 2, events: 1, safe: 1 }, 'it works in places that are hard to visit', ['results.cost']), unsure({ works: 1 }, 'where the work takes place')] },
  { id: 'place', part: PART[1], q: 'How safe is it to work there?', help: 'Think of staff, participants and the organisation itself.', options: [o('calm', 'Calm'), o('some', 'Some crime or tension', { safe: 2, it: 1 }, 'there is some crime or tension'), o('hard', 'Conflict, threats or surveillance', { safe: 5, it: 3 }, 'it works in a sensitive setting, with conflict, threats or surveillance', ['safe.move', 'it.data', 'it.devices']), unsure({ safe: 2, it: 1 }, 'how safe it is')] },
  { id: 'data', part: PART[1], q: 'What does it know about the people it works with?', options: [o('little', 'Nothing personal'), o('lists', 'Names and phone numbers', { it: 1 }, 'it keeps lists of participants'), o('harm', 'Things that could harm them if they leaked', { it: 4, safe: 1 }, 'it holds information that could harm people if it leaked', ['it.data', 'safe.names'], 'Such as health, abuse, politics or sexual orientation'), unsure({ it: 2 }, 'what it knows about people')] },
  { id: 'risk', part: PART[1], q: 'Does it work with children or others at risk of abuse?', options: [o('no', 'Hardly ever'), o('some', 'Sometimes', { safe: 1, hire: 1 }, 'it sometimes works with people at risk', ['hire.checks', 'safe.report']), o('much', 'Yes, often', { safe: 4, hire: 1 }, 'it often works with children or others at risk', ['hire.checks', 'safe.report', 'safe.people']), unsure({ safe: 2 }, 'if it works with people at risk')] },
  { id: 'paid', part: PART[1], q: 'How does the partner pay?', options: [o('bank', 'Almost always from the bank'), o('some', 'Sometimes in cash', { cash: 2 }, 'it sometimes pays in cash'), o('cash', 'Often in cash, or through advances to staff', { cash: 4 }, 'it often pays in cash or through advances', ['advance.one', 'advance.booked', 'bank.second']), unsure({ cash: 2 }, 'how it pays')] },
  { id: 'digital', part: PART[1], q: 'How much depends on computers and online banking?', options: [o('little', 'Little: mostly paper and visits to the bank'), o('some', 'Online banking or an accounting system', { it: 1 }, 'it uses online banking or an accounting system'), o('much', 'Almost everything, and staff work from many places', { it: 4 }, 'almost everything depends on its computers, and staff work from many places', ['it.login', 'it.devices']), unsure({ it: 2 }, 'how much depends on computers')] },

  { id: 'grow', part: PART[2], q: 'Is this more money than the partner is used to?', options: [o('no', 'No, about the same'), o('some', 'Somewhat more', { books: 1, staff: 1 }, 'it will handle somewhat more money than before'), o('much', 'Much more', { books: 3, buy: 1, hire: 1 }, 'it will handle much more money than before', ['pay.period', 'pay.once']), unsure({ books: 1 }, 'if this is more money than before')] },
  { id: 'hands', part: PART[2], q: 'How many people share the work with the money?', help: 'Asking for, approving, paying and booking.', options: [o('three', 'Three or more'), o('two', 'Two', { books: 2, cash: 1 }, 'only two people handle the money'), o('one', 'One does almost everything', { books: 4, cash: 2 }, 'one person does almost everything with the money', ['pay.payee', 'pay.once', 'bank.second']), unsure({ books: 2 }, 'who handles the money')] },
  { id: 'heard', part: PART[2], q: 'Have you seen or heard any of this?', help: 'Choose all that fit. They are reasons to look, not proof.', max: 9, options: [
    o('ties', 'Ties between staff and suppliers, or relatives on the staff', { buy: 2, consult: 1, hire: 2 }, 'you have heard of ties between people', ['proc.coi', 'proc.supplier', 'consult.ties', 'hire.coi', 'shared.owner']), o('same', 'The same supplier wins again and again', { buy: 3 }, 'the same supplier wins again and again', ['proc.need', 'proc.compete', 'proc.price']), o('late', 'Late or unclear financial reports', { books: 3 }, 'financial reports are late or unclear', ['pay.period', 'pay.once']),
    o('leave', 'Staff who leave often', { staff: 2, hire: 1, it: 1 }, 'staff leave often', ['staff.there', 'it.users']), o('audit', 'Audit remarks that come back', { books: 2, cash: 1 }, 'audit remarks come back'), o('complain', 'Complaints from participants or staff', { safe: 2, stores: 1, cashout: 1 }, 'there have been complaints', ['safe.report', 'stores.free', 'cashout.cut']),
    o('fraud', 'A false invoice, a hacked account or lost data', { it: 3 }, 'there has been an attempt at fraud or a loss of data', ['it.change', 'it.login', 'pay.payee']), o('results', 'Results that sound too good', { works: 3, events: 1 }, 'the results sound too good', ['results.number', 'results.quality', 'events.list']), o('none', 'None of this')] },
];
export const QUIZ_MINUTES = 5;
const ALONE = 'none';

/** The checks that are always asked. The rest are for the kinds of items that are in focus. */
export const CORE: Record<string, string[]> = {
  pay: ['invoice', 'approved', 'bank', 'budget'], shared: ['contract', 'key', 'actual', 'double'], tax: ['declared', 'paid', 'people'], proc: ['method', 'compete', 'coi', 'accepted'], goods: ['there', 'same', 'used', 'marked'], fuel: ['log', 'distance', 'receipt'],
  staff: ['person', 'contract', 'pay', 'time'], hire: ['advert', 'same', 'coi', 'checks'], consult: ['chosen', 'contract', 'result', 'rate'], travel: ['approved', 'real', 'rate'], events: ['held', 'call', 'cost'], stores: ['stock', 'list', 'ask'], cashout: ['match', 'got', 'cut'], results: ['done', 'number', 'people'],
  advance: ['purpose', 'time', 'receipts', 'rest'], bank: ['recon', 'all', 'loans'], forward: ['checked', 'arrived', 'papers'], it: ['users', 'login', 'change'], safe: ['plan', 'report', 'names'],
};

const given = (c: Case, q: QuizQ): QuizOption[] => { const a = c.testing.focus?.a[q.id] ?? []; return q.options.filter(x => a.includes(x.id)); };
export const answered = (c: Case) => QUIZ.filter(q => given(c, q).length).length;
/** Advice needs the whole quiz. Half of it would look like an answer. */
export const hasFocus = (c: Case) => answered(c) === QUIZ.length;
export const firstOpen = (c: Case) => { const i = QUIZ.findIndex(q => !given(c, q).length); return i < 0 ? 0 : i; };
/** What a tap does: one answer replaces another; where more can be chosen, "none" stands alone. */
export function pick(q: QuizQ, now: string[], id: string): string[] {
  if (!q.max) return [id]; if (now.includes(id)) return now.filter(x => x !== id); if (id === ALONE) return [id];
  const rest = now.filter(x => x !== ALONE); return rest.length >= q.max ? rest : [...rest, id];
}
/** Answers that follow from what is already entered. Shown as a suggestion, never filled in. */
export function suggestion(c: Case, id: string): string | null {
  const m = c.engagement.modules, k = c.contribution;
  if (id === 'onward') return m.forwarding === 'no' ? 'no' : c.forwarding.length > 2 ? 'many' : m.forwarding === 'yes' || c.forwarding.length ? 'one' : null;
  if (id === 'give') return m.mobile && m.delivery ? 'both' : m.mobile ? 'cash' : m.delivery ? 'goods' : null;
  if (id === 'buy') return m.procurement ? 'much' : null;
  if (id === 'grow' && k.donorAnnual && k.partnerIncome) { const s = k.donorAnnual / k.partnerIncome; return s > 0.5 ? 'much' : s > 0.25 ? 'some' : 'no'; }
  if (id === 'hire' && c.org) { const v = orgFacts(c).vacant; return v > 2 ? 'much' : v > 0 ? 'some' : null; }
  return null;
}

export type Depth = 'high' | 'some' | 'light';
export const DEPTH: Record<Depth, { label: string; text: string }> = { high: { label: 'In focus', text: 'Pick most items here, and ask every question.' }, some: { label: 'Look at some', text: 'Pick a few, and ask the most important questions.' }, light: { label: 'Light', text: 'The random picks are enough.' } };
export const MOST = 4;
export interface ThemeResult { theme: Theme; score: number; depth: Depth; why: string[] }
/** From four points a theme is in focus, and never more than four of them: a focus on everything is no focus. */
export function themes(c: Case): ThemeResult[] {
  const all = THEMES.map(theme => { const hits = QUIZ.flatMap(q => given(c, q)).filter(x => x.p?.[theme.id]).sort((a, b) => b.p![theme.id] - a.p![theme.id]); return { theme, score: hits.reduce((n, x) => n + x.p![theme.id], 0), why: hits.map(x => x.why!).filter(Boolean) }; });
  return all.map((x, i) => ({ ...x, i })).sort((a, b) => b.score - a.score || a.i - b.i).map(({ i: _, ...x }, n) => ({ ...x, depth: x.score >= 4 && n < MOST ? 'high' as const : x.score >= 2 ? 'some' as const : 'light' as const }));
}

export interface PlanRow { area: string; depth: Depth; /** How many to pick. */ n: number; advised: number; /** The checks to ask. */ keys: string[]; advisedKeys: string[] }
export interface Plan { rows: PlanRow[]; themes: ThemeResult[]; /** Payments: in all, and those left to chance. */ need: number; random: number }
const RANK: Record<Depth, number> = { high: 2, some: 1, light: 0 }, WEIGHT: Record<Depth, number> = { high: 6, some: 2, light: 0 };
/** Not payments, so they come on top. */ const BESIDES: Record<string, number> = { hire: 3, it: 3, safe: 2, results: 3, bank: 2 };
/** At least a quarter of the payments are drawn from everything. Otherwise no one would look where the quiz points away from. */
export const CHANCE = 0.25;
export function plan(c: Case, need = spotStats(c).need): Plan {
  const ts = themes(c), must = new Set(QUIZ.flatMap(q => given(c, q)).flatMap(x => x.must ?? [])), f = c.testing.focus;
  const depth = Object.fromEntries(SPOT_AREAS.map(a => [a.id, ts.filter(t => t.theme.areas.includes(a.id)).map(t => t.depth).sort((x, y) => RANK[y] - RANK[x])[0] ?? 'light'])) as Record<string, Depth>;
  // The main kind of a theme counts fully, a second one half.
  const weight = (id: string) => Math.max(0, ...ts.filter(t => t.theme.areas.includes(id)).map(t => WEIGHT[t.depth] / (t.theme.areas[0] === id ? 1 : 2)));
  const money = SPOT_AREAS.filter(a => a.money), sum = money.reduce((n, a) => n + weight(a.id), 0), share = Math.floor(need * (1 - CHANCE)), part = (id: string) => sum ? share * weight(id) / sum : 0;
  const n = Object.fromEntries(money.map(a => [a.id, Math.floor(part(a.id))])); let left = sum ? share - Object.values(n).reduce((a, b) => a + b, 0) : 0;
  for (const a of [...money].filter(a => part(a.id) > 0).sort((x, y) => part(y.id) % 1 - part(x.id) % 1)) if (left > 0) { n[a.id]++; left--; }
  const rows = SPOT_AREAS.map(a => { const d = depth[a.id], advised = a.money ? n[a.id] : d === 'high' ? BESIDES[a.id] ?? 1 : d === 'some' ? 1 : 0;
    const advisedKeys = a.qs.map(q => q.key).filter(k => d === 'high' || CORE[a.id].includes(k) || must.has(`${a.id}.${k}`)), own = f?.keys?.[a.id];
    return { area: a.id, depth: d, n: f?.n?.[a.id] ?? advised, advised, keys: own ? a.qs.map(q => q.key).filter(k => own.includes(k)) : advisedKeys, advisedKeys }; });
  return { rows, themes: ts, need, random: Math.max(0, need - rows.reduce((s, r) => s + (SPOT[r.area].money ? r.n : 0), 0)) };
}
/** The checks for a new item, when the quiz has narrowed them down. */
export function checksFor(c: Case, area: string): { only?: string[] } {
  if (!hasFocus(c)) return {}; const keys = plan(c).rows.find(r => r.area === area)?.keys;
  return keys?.length && keys.length < SPOT[area].qs.length ? { only: keys } : {};
}
/** How many payments of each kind to draw from a ledger. */
export const mixOf = (c: Case, need?: number): Record<string, number> => Object.fromEntries(plan(c, need).rows.filter(r => SPOT[r.area].money && r.n > 0).map(r => [r.area, r.n]));
/** For the report: what the focus was, and what it rests on. */
export function focusText(c: Case): string {
  if (!hasFocus(c)) return ''; const high = themes(c).filter(t => t.depth === 'high');
  return high.length ? `The spot check was planned to focus on ${high.map(t => t.theme.title.toLowerCase().replace(/^it /, 'IT ')).join('; ')}, from answers to ${QUIZ.length} questions about what the partner does and where it works.` : `The answers to ${QUIZ.length} questions about the partner pointed to no area that needs more attention than the others.`;
}
export const blankFocus = (): Focus => ({ a: {} });
