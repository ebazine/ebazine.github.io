// The self-assessment form: what the partner fills in, how it is read, and how it goes into the case.
// Word and PDF share these labels. They are looked for when the form comes back, so they must stay on one line and not change.
import { today as now } from '../engine/newCase';
import { ORG_TYPES, orgLabel } from '../engine/dac';
import { OWN, OWN_LABEL, topicsOf, type OwnQuestion } from '../engine/own';
import { CAP_ANSWERS, CAPACITY, orgIn, POSTS, type CapId, type Post } from '../engine/org';
import type { Case, OwnAnswer } from '../engine/types';
import { nextId } from '../ui/kit';
import { BY, dateOf, norm, ON, REF, tidier } from './form';
import { pageRows, type Marks } from './read';

export type FactKey = 'name' | 'type' | 'form' | 'country' | 'reg' | 'owner' | 'lead' | 'income' | 'passes' | 'mobile' | 'buys' | 'goods' | 'before' | 'stopped' | 'improve' | `post_${Post}` | 'vacant' | `cap_${CapId}`;
export interface Fact { key: FactKey; label: string; ask: string; hint: string; lines: number; options?: string[]; end?: true; /** Under “Your people”. */ people?: true }
const YESNO = ['Yes', 'No'];
export const FACTS: Fact[] = [
  { key: 'name', label: 'Legal name', ask: 'Write the name as it is registered', hint: 'As it is registered', lines: 1 },
  { key: 'type', label: 'Type of organisation', ask: 'Choose the type that fits best. The recipient country is where the project takes place', hint: 'OECD DAC list. The recipient country is where the project takes place', lines: 1, options: ORG_TYPES.map(t => orgLabel(t.code)) },
  { key: 'form', label: 'Legal form', ask: 'Write the legal form, such as association or company', hint: 'Such as association, foundation or company', lines: 1 },
  { key: 'country', label: 'Country', ask: 'Write the country where you are registered', hint: 'Where you are registered', lines: 1 },
  { key: 'reg', label: 'Registration number', ask: 'Write the number and date of registration', hint: 'Number and date', lines: 1 },
  { key: 'owner', label: 'Owners and control', ask: 'Write who owns or controls the organisation, and related organisations', hint: 'Who decides over you, and related organisations', lines: 2 },
  { key: 'lead', label: 'Leaders', ask: 'Write the names of the director, the chair of the board and the head of finance', hint: 'Director, chair of the board and head of finance', lines: 2 },
  { key: 'income', label: 'Income last year', ask: 'Write the amount and the currency, such as 1,450,000 USD', hint: 'Total from all sources, with currency, such as 1,450,000 USD', lines: 1 },
  { key: 'passes', label: 'Passes money on', ask: 'Do you pass donor money on to other organisations? Choose Yes or No', hint: 'Do you pass donor money on to other organisations?', lines: 1, options: YESNO },
  { key: 'mobile', label: 'Cash or mobile money', ask: 'Do you pay out cash or mobile money? Choose Yes or No', hint: 'Do you pay out cash or mobile money?', lines: 1, options: YESNO },
  { key: 'buys', label: 'Large purchases', ask: 'Do you hold tenders, build, or buy for large amounts? Choose Yes or No', hint: 'Do you hold tenders, build, or buy for large amounts?', lines: 1, options: YESNO },
  { key: 'goods', label: 'Goods to people', ask: 'Do you hand out goods or build things for people? Choose Yes or No', hint: 'Do you hand out goods or build things for people?', lines: 1, options: YESNO },
  { key: 'before', label: 'Earlier donors', ask: 'Write your main donors in the last three years', hint: 'The main ones in the last three years', lines: 2 },
  ...POSTS.map((p): Fact => ({ key: `post_${p.id}`, label: p.label, ask: `Write such as: 4 posts, 3 filled. ${p.about}`, hint: `Such as 4 posts, 3 filled. ${p.about}`, lines: 1, people: true })),
  { key: 'vacant', label: 'Vacant posts', ask: 'Write which posts are vacant, since when, and who does the work now', hint: 'Which ones, since when, and who does the work now', lines: 3, people: true },
  ...CAPACITY.map((q): Fact => ({ key: `cap_${q.id}`, label: q.label, ask: `${q.own} Choose: Enough, Only just or Not enough`, hint: q.own, lines: 1, options: Object.values(CAP_ANSWERS), people: true })),
  { key: 'stopped', label: 'Money claimed back', ask: 'Has a donor stopped payments or asked for money back in the last three years? Write which one and why, or None', hint: 'Has a donor stopped payments or asked for money back in the last three years? Write which one and why, or None', lines: 3, end: true },
  { key: 'improve', label: 'What to improve', ask: 'Write what you most want to do better, and what help you need for it', hint: 'What do you most want to do better, and what help do you need?', lines: 4, end: true },
];
export const QUESTION = 'Question', ANSWER = { label: 'Answer', ask: 'Choose: Yes, Partly, No or Does not apply', hint: 'Choose one' }, WORKS = { label: 'How it works', ask: 'Write in one or two sentences what you do, or what is missing', hint: 'Or what is missing' }, SHOWS = { label: 'Document', ask: 'Write the name and date of a document that shows it', hint: 'That shows it' };
export const showAsk = (q: OwnQuestion) => `${SHOWS.ask}, such as: ${q.show}`;
export const ANSWERS = [OWN_LABEL.yes, OWN_LABEL.part, OWN_LABEL.no, OWN_LABEL.na];
export const SELF_INTRO = 'This is your own picture of how your organisation works. It helps the reviewer to prepare and to ask better questions. It is not an exam: “No” and “Partly” are useful answers, and every organisation has some.';
export const SELF_HOW = ['Let the people who do the work help with the answers. Answer for how things are today, not for how they are planned to be.', 'Write only in the fields. Answer every question, and choose “Does not apply” where that is true.', 'Name one document for each “Yes”, and send the documents with the form if you can. The reviewer will ask to see them.', 'Do not write about a suspicion here, and never the name of a person who has reported wrongdoing or been harmed. Use the reporting channel for that.', 'Save the file and send it back as it is. Do not fill it in by hand, because handwriting cannot be read.'];
export const SELF_HEADS = { about: 'About your organisation', people: 'Your people and capacity', end: 'Finally' };
/** What we know already is filled in, for the partner to correct. The reviewer's own remarks are left out. */
export const known = (c: Case): Partial<Record<FactKey, string>> => ({ name: c.partner.name, type: ORG_TYPES.some(t => t.code === c.partner.type) ? orgLabel(c.partner.type) : '', form: c.partner.legalForm, country: c.partner.country, reg: c.partner.regNo });
export const fieldName = (id: string, part: 'v' | 'text' | 'doc') => `q/${id.replace('.', '-')}/${part}`;

// ── What came back ────────────────────────────────────────────────────
export interface SelfReply { ref: string; by: string; on: string; facts: Partial<Record<FactKey, string>>; answers: ({ id: string } & OwnAnswer)[] }
const tidy = tidier([...FACTS.map(f => f.ask), ANSWER.ask, WORKS.ask, ...OWN.map(showAsk), SHOWS.ask, BY.ask, ON.ask]), flat = (s: string) => s.replace(/\s*\n\s*/g, ' '), KNOWN = new Set(OWN.map(q => q.id));
export function ownAnswer(s: string): OwnAnswer['v'] { const t = s.trim().toLowerCase(); return /not (apply|applicable|relevant)|^n\.?\/?a\b/.test(t) ? 'na' : /\bpart/.test(t) ? 'part' : /^yes\b/.test(t) ? 'yes' : /^no\b/.test(t) ? 'no' : ''; }
/** Null when it is another kind of file. */
export function selfRows(rows: [string, string][]): SelfReply | null {
  const r: SelfReply = { ref: '', by: '', on: '', facts: {}, answers: [] }; let cur: SelfReply['answers'][number] | null = null;
  for (const [l, v] of rows) {
    const label = l.replace(/\s+/g, ' ').trim(), id = /^Question ([A-Z]\.\d\d)$/i.exec(label)?.[1].toUpperCase(), f = FACTS.find(x => x.label === label);
    if (id) { cur = null; if (KNOWN.has(id) && !r.answers.some(a => a.id === id)) r.answers.push(cur = { id, v: '', text: '', doc: '' }); }
    else if (label === REF) r.ref = v.trim(); else if (label === BY.label) r.by = flat(tidy(v)); else if (label === ON.label) r.on = flat(tidy(v));
    else if (f) { cur = null; r.facts[f.key] = f.lines > 1 ? tidy(v) : flat(tidy(v)); }
    else if (cur && label === ANSWER.label) { const t = tidy(v); cur.v = ownAnswer(t); if (t && !cur.v) cur.text = t; }
    else if (cur && label === WORKS.label) cur.text = [cur.text, tidy(v)].filter(Boolean).join('. '); else if (cur && label === SHOWS.label) { const d = flat(tidy(v)); cur.doc = /^[-–]$|^none\.?$/i.test(d) ? '' : d; }
  }
  return r.answers.length ? r : null;
}
const HEADS = new Set([...topicsOf(OWN).map(t => t.name), ...Object.values(SELF_HEADS)]), LABELS = new Set([...FACTS.map(f => f.label), ANSWER.label, WORKS.label, SHOWS.label, BY.label, ON.label, REF, 'Please answer by']);
const MARKS: Marks = { label: s => LABELS.has(s) || /^Question [A-Z]\.\d\d$/.test(s), first: /^(Legal name|Question [A-Z]\.\d\d)$/, stop: s => HEADS.has(s) };
export function selfPdf(pages: Parameters<typeof pageRows>[0], fields: Record<string, string>): SelfReply | null {
  const own = Object.keys(fields).filter(k => k.startsWith('q/')); if (!own.length) return selfRows(pageRows(pages, MARKS));
  const ref = selfRows(pageRows(pages, MARKS))?.ref ?? '', at = (k: string) => (fields[k] ?? '').replace(/\r\n?/g, '\n'), rows: [string, string][] = [[REF, ref], [BY.label, at('by')], [ON.label, at('on')], ...FACTS.map(f => [f.label, at(`f/${f.key}`)] as [string, string])];
  for (const id of new Set(own.map(k => k.split('/')[1].replace('-', '.')))) rows.push([`${QUESTION} ${id}`, ''], [ANSWER.label, at(fieldName(id, 'v'))], [WORKS.label, at(fieldName(id, 'text'))], [SHOWS.label, at(fieldName(id, 'doc'))]);
  return selfRows(rows);
}

/** An amount as people write it: 1,450,000 USD, RWF 1.450.000, 1.45 million euros. */
export function amountOf(s: string): { n: number; ccy: string } | null {
  const m = /\d[\d.,'’\s\u00a0]*/.exec(s); if (!m) return null; let t = m[0].replace(/[\s\u00a0'’]/g, '').replace(/[.,]+$/, ''); const big = /\b(billion|bn)\b/i.test(s) ? 1e9 : /million|\bmn?\b|\bmio\b/i.test(s) ? 1e6 : 1;
  const parts = t.split(/[.,]/), last = parts.at(-1)!; t = parts.length === 1 ? t : last.length === 3 && !(big > 1 && parts.length === 2) ? parts.join('') : `${parts.slice(0, -1).join('')}.${last}`;
  const n = Math.round(Number(t) * big), ccy = /\b(?!DAC)[A-Z]{3}\b/.exec(s)?.[0] ?? (/€|\beuros?\b/i.test(s) ? 'EUR' : /£/.test(s) ? 'GBP' : /rwandan? francs?|\bfrw\b/i.test(s) ? 'RWF' : ''); return Number.isFinite(n) && n > 0 ? { n, ccy } : null;
}

/** "4 and 3", "4 posts, 3 filled". One number alone says only how many posts there are. */
export function postsOf(s: string): { posts: number; filled: number | null } | null {
  const n = (s.match(/\d+/g) ?? []).map(Number).filter(x => x < 100_000); if (!n.length) return /^\s*(none|no|nobody|nil|[-–])\b|^\s*[-–]\s*$/i.test(s) ? { posts: 0, filled: 0 } : null;
  return n.length === 1 ? { posts: n[0], filled: n[0] ? null : 0 } : { posts: Math.max(n[0], n[1]), filled: Math.min(n[0], n[1]) };
}
const capOf = (s: string) => (/not enough|^no\b/i.test(s) ? 'no' : /just|part/i.test(s) ? 'part' : /^(yes|enough)\b/i.test(s.trim()) ? 'yes' : '') as '' | 'yes' | 'part' | 'no';

/** One fact from the form beside what stands in the case. `put` is missing when it has to be entered by hand. */
export interface FactRow { key: FactKey; label: string; said: string; now: string; same: boolean; note: string; put?: (c: Case) => void }
export function factRows(c: Case, r: SelfReply): FactRow[] {
  const out: FactRow[] = [], p = c.partner, m = c.engagement.modules, say = (b: boolean) => b ? 'Yes' : '';
  for (const f of FACTS) {
    const said = r.facts[f.key]?.trim(); if (!said || f.end) continue;
    const add = (now: string, put?: (x: Case) => void, note = '', same = norm(now) === norm(said)) => out.push({ key: f.key, label: f.label, said, now, same, note, put }), text = (k: 'name' | 'legalForm' | 'country' | 'regNo' | 'ownership' | 'leaders' | 'history') => add(p[k], x => { x.partner[k] = said; });
    const yes = ownAnswer(said), flag = (k: 'procurement' | 'mobile' | 'delivery', what: string) => add(say(m[k]), yes === 'yes' || yes === 'no' ? x => { x.engagement.modules[k] = yes === 'yes'; } : undefined, yes === 'yes' && !m[k] ? what : '', (yes === 'yes') === m[k]);
    if (f.key.startsWith('post_')) { const id = f.key.slice(5), x = postsOf(said), now = c.org?.posts[id], show = (y?: { posts: number | null; filled: number | null }) => typeof y?.posts === 'number' ? `${y.posts} ${y.posts === 1 ? 'post' : 'posts'}, ${y.filled ?? 'unknown'} filled` : ''; add(show(now), x ? y => { orgIn(y).posts[id] = x; } : undefined, !x ? 'No number was found. Enter it under Organisation and capacity.' : x.filled === null ? 'Only one number. Ask how many are in post.' : `Read as ${show(x)}.`, !!x && show(now) === show(x)); }
    else if (f.key === 'vacant') add(c.org?.vacant ?? '', x => { orgIn(x).vacant = said; });
    else if (f.key.startsWith('cap_')) { const id = f.key.slice(4), v = capOf(said), now = c.org?.said?.[id]; add(now ? CAP_ANSWERS[now] : '', v ? x => { const o = orgIn(x); o.said = { ...o.said, [id]: v }; } : undefined, 'Shown beside your own answer. It does not set it.', !!v && now === v); }
    else if (f.key === 'name') text('name'); else if (f.key === 'form') text('legalForm'); else if (f.key === 'country') text('country'); else if (f.key === 'reg') text('regNo'); else if (f.key === 'owner') text('ownership'); else if (f.key === 'lead') text('leaders'); else if (f.key === 'before') text('history');
    else if (f.key === 'type') { const t = ORG_TYPES.find(x => norm(orgLabel(x.code)) === norm(said) || norm(x.name) === norm(said) || said.includes(`(${x.code})`)); add(orgLabel(p.type), t && (x => { x.partner.type = t.code; }), t ? '' : 'This is not one of the types on the list. Choose it under The basics.', !!t && t.code === p.type); }
    else if (f.key === 'income') { const a = amountOf(said), own = c.contribution.currency, fits = a && a.ccy === own; add(c.contribution.partnerIncome ? `${c.contribution.partnerIncome.toLocaleString('en-GB')} ${own}` : '', a && (fits || !a.ccy) ? x => { x.contribution.partnerIncome = a.n; } : undefined, !a ? 'No amount was found. Enter it under The basics.' : !a.ccy ? `No currency was given. Check that it is ${own || 'the currency of the agreement'}.` : fits ? `Read as ${a.n.toLocaleString('en-GB')} ${a.ccy}.` : `The assessment is in ${own || 'another currency'}. Convert the amount and enter it under The basics.`, !!a && !!fits && a.n === c.contribution.partnerIncome); }
    else if (f.key === 'passes') add(m.forwarding === 'yes' ? 'Yes' : m.forwarding === 'no' ? 'No' : '', yes === 'yes' || yes === 'no' ? x => { x.engagement.modules.forwarding = yes; } : undefined, yes === 'yes' && m.forwarding !== 'yes' ? 'Adds the questions on forwarding of funds.' : '', m.forwarding === yes);
    else if (f.key === 'mobile') flag('mobile', 'Adds the question on mobile money.'); else if (f.key === 'buys') flag('procurement', 'Adds the questions on large purchases.'); else if (f.key === 'goods') flag('delivery', 'Adds the questions on delivery.');
  }
  return out;
}
/** Ticked from the start: only what fills an empty place and has no question mark. */
export const preset = (x: FactRow) => !!x.put && !x.same && !x.now && !/No currency/.test(x.note);

/** Nothing but what we filled in ourselves. */
export const untouched = (r: SelfReply) => !given(r).length && !FACTS.some(f => r.facts[f.key]?.trim() && !(['name', 'type', 'form', 'country', 'reg'] as FactKey[]).includes(f.key));
export const given = (r: SelfReply) => r.answers.filter(a => a.v || a.text || a.doc);
/** Puts the partner's answers beside the controls. It never touches a rating. Returns what was done, for the audit trail. */
export function applySelf(c: Case, r: SelfReply, take: FactKey[], who: { by: string; on: string }, document: string): string {
  const facts = factRows(c, r).filter(f => take.includes(f.key) && f.put && !f.same), list = given(r); for (const f of facts) f.put!(c);
  if (list.length || r.facts.stopped || r.facts.improve) c.own = { by: who.by || c.own?.by || '', on: who.on || c.own?.on || '', answers: { ...c.own?.answers, ...Object.fromEntries(list.map(({ id, ...a }) => [id, a])) }, stopped: r.facts.stopped || c.own?.stopped || '', improve: r.facts.improve || c.own?.improve || '' };
  if (document && !c.evidence.some(d => d.title === document)) c.evidence.push({ id: nextId('D', c.evidence.map(d => d.id)), title: document, type: 'Self-assessment', date: dateOf(who.on)?.iso ?? '', received: now(), source: 'Partner', classification: 'Normal', note: '' });
  return [`${list.length} ${list.length === 1 ? 'answer' : 'answers'}`, facts.length && `filled in ${facts.map(f => f.label.toLowerCase()).join(', ')}`].filter(Boolean).join('; ');
}
