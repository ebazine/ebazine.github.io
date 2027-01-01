// The management response form: the partner's part of the action plan. What it asks, what the answers mean, and how they go into the case.
import { today as now } from '../engine/newCase';
import { CLOSED } from '../engine/defaults';
import { dueOf } from '../engine/decide';
import { partnerPlan, responseLabel, suggestedDue } from '../engine/plan';
import type { Action, Case, Finding } from '../engine/types';
import { nextId } from '../ui/kit';

export type Key = 'view' | 'text' | 'plan' | 'owner' | 'person' | 'due' | 'proof';
/** The labels are printed in the form and looked for when it comes back, so they must not wrap or change. */
export const FIELDS: { key: Key; label: string; ask: string; hint: string; lines: number }[] = [
  { key: 'view', label: 'Response', ask: 'Choose: Agree, Agree in part or Disagree', hint: 'Choose one', lines: 1 },
  { key: 'text', label: 'Comment', ask: 'Write your comment here. Give the reason if you do not agree fully', hint: 'The reason, if you do not agree fully', lines: 4 },
  { key: 'plan', label: 'Agreed action', ask: 'Write here what you will do, in steps that can be checked', hint: 'What you will do, in steps that can be checked', lines: 7 },
  { key: 'owner', label: 'Responsible function', ask: 'Write one function here, such as Finance manager', hint: 'A function, not a person', lines: 1 },
  { key: 'person', label: 'Contact person', ask: 'Write a name here', hint: '', lines: 1 },
  { key: 'due', label: 'Deadline', ask: 'Write a date here, such as 31 March 2027', hint: 'A date, such as 31 March 2027', lines: 1 },
  { key: 'proof', label: 'Proof', ask: 'Write here which document or test will show that it is done', hint: 'What will show that it is done', lines: 2 },
];
export const BY = { label: 'Answered by', ask: 'Write name and function here' }, ON = { label: 'Date of the answer', ask: 'Write the date here' };
export const REF = 'Form reference', PROPOSAL = 'Our proposal', REC = 'Recommendation';
export const HOW = ['Answer every recommendation. Write only in the fields: comments elsewhere are not picked up.', 'One function should answer for each action, and the deadline should be a date that you can keep.', 'If you do not agree, say why. A reasoned disagreement is better than a promise that will not be kept.', 'Save the file and send it back as it is. Do not print it to fill it in by hand, because handwriting cannot be read.'];

export interface Row { a: Action; f: Finding }
/** What goes into the form. Suspicions, the donor's own measures and closed matters stay out: see partnerPlan. */
export const formRows = (c: Case, unanswered = false): Row[] => partnerPlan(c).rows.filter(({ a }) => !CLOSED(a.status) && !(unanswered && a.response?.view));
/** Earlier answers are filled in again. What the reviewer only proposes is shown beside the empty fields, so that the partner takes a stand on it. */
export const given = (a: Action): Record<Key, string> => a.response?.view ? { view: responseLabel(a), text: a.response.text, plan: a.plan ?? '', owner: a.owner, person: a.person ?? '', due: dueOf(a), proof: a.proof ?? '' } : { view: '', text: '', plan: '', owner: '', person: '', due: '', proof: '' };
export const proposal = (a: Action) => a.response?.view ? '' : [a.owner.trim(), dueOf(a) && `by ${dueOf(a)}`, a.proof?.trim() && `Proof: ${a.proof.trim()}`].filter(Boolean).join('. ').replace(/^([^.]+)\. by/, '$1, by').replace(/^b/, 'B');

// ── What came back ────────────────────────────────────────────────────
/** One answer, in the partner's own words. "rec" is the recommendation as it stood in the form. */
export type Answer = Record<Key, string> & { id: string; rec: string };
export interface Reply { ref: string; by: string; on: string; answers: Answer[] }

export const norm = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Cleans what was read from a field, and takes away the help text that stood in it. */
export function tidier(asks: string[]) {
  const empty = new Set(['Click or tap here to enter text', 'Choose an item', 'Click or tap to enter a date', ...asks].map(norm));
  return (s: string) => { const t = s.replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); if (empty.has(norm(t)) || /^\[[^\]]*\]$/.test(t)) return '';
    // Some programs turn the grey help text into ordinary text, and the answer is then written before or after it.
    for (const e of asks) if (t.startsWith(e)) return t.slice(e.length).replace(/^[.\s]+/, ''); else if (t.endsWith(e)) return t.slice(0, -e.length).trim(); return t; };
}
const tidy = tidier([...FIELDS.map(f => f.ask), BY.ask, ON.ask]);

/** Rows of a label and what stands beside it. Word, PDF and the older action plan all end up here. */
export function fromRows(rows: [string, string][]): Reply {
  const r: Reply = { ref: '', by: '', on: '', answers: [] }; let cur: Answer | null = null;
  for (const [l, v] of rows) {
    const label = l.replace(/\s+/g, ' ').trim(), id = /^Recommendation (A-\d+)$/i.exec(label)?.[1].toUpperCase(), f = FIELDS.find(x => x.label.toLowerCase() === label.toLowerCase());
    if (id) { const old = r.answers.find(x => x.id === id); cur = old ?? { id, rec: tidy(v), view: '', text: '', plan: '', owner: '', person: '', due: '', proof: '' }; if (!old) r.answers.push(cur); }
    else if (label === REF) r.ref = v.trim(); else if (label === BY.label) r.by = tidy(v); else if (label === ON.label) r.on = tidy(v);
    else if (f && cur && !cur[f.key]) { let t = tidy(v); if (f.key === 'owner') { const m = /^([\s\S]*?),? ?contact person: ?([\s\S]*)$/.exec(t); if (m) { t = tidy(m[1]); cur.person = tidy(m[2]); } } if (t !== '–') cur[f.key] = f.key === 'text' || f.key === 'plan' ? t : t.replace(/\s*\n\s*/g, ' '); }
  }
  return r;
}

export type View = '' | 'agree' | 'part' | 'no';
export function viewOf(s: string): View { const t = s.toLowerCase(); return /disagree|not agree|do(es)? not accept|reject|désaccord/.test(t) ? 'no' : /\bpart/.test(t) ? 'part' : /agree|accept|d'accord|^yes\b/.test(t) ? 'agree' : ''; }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], FRENCH = ['janv', 'fev', 'mars', 'avr', 'mai', 'juin', 'juil', 'aout', 'sept', 'oct', 'nov', 'dec'];
/** A date as people write it. "sure" is false when it could mean another day. */
export function dateOf(s: string): { iso: string; sure: boolean } | null {
  const t = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/(\d)(st|nd|rd|th|er)\b/g, '$1').trim(), pad = (n: number) => String(n).padStart(2, '0');
  const make = (y: number, m: number, d: number, sure = true) => { const x = new Date(Date.UTC(y, m - 1, d)); return y > 1999 && y < 2100 && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? { iso: `${y}-${pad(m)}-${pad(d)}`, sure } : null; };
  const month = (w: string) => { const i = MONTHS.findIndex(x => w.startsWith(x)); return (i < 0 ? FRENCH.findIndex(x => w.startsWith(x)) : i) + 1; }, last = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  // Two dates in one field: the partner has to say which one counts.
  const years = t.match(/\b20\d\d\b/g)?.length ?? 0, sure = years < 2;
  let m = /\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(t); if (m) return make(+m[1], +m[2], +m[3], sure);
  m = /\b(\d{1,2})[-/. ](\d{1,2})[-/. ](20\d\d|\d\d)\b/.exec(t); if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3], a = +m[1], b = +m[2]; return b > 12 ? make(y, a, b, sure) : make(y, b, a, sure && (a > 12 || a === b)); }
  m = /\b(\d{1,2})[ .-]*(?:de |of )?([a-z]{3,})[ .,-]*(20\d\d)\b/.exec(t); if (m && month(m[2])) return make(+m[3], month(m[2]), +m[1], sure);
  m = /\b([a-z]{3,})\.? (\d{1,2}),? (20\d\d)\b/.exec(t); if (m && month(m[1])) return make(+m[3], month(m[1]), +m[2], sure);
  // Only a month or a quarter: its last day.
  m = /\b([a-z]{3,})[ .,-]*(20\d\d)\b/.exec(t); if (m && month(m[1])) return make(+m[2], month(m[1]), last(+m[2], month(m[1])), false);
  m = /\bq([1-4])[ ,/-]*(20\d\d)\b/.exec(t); return m ? make(+m[2], +m[1] * 3, last(+m[2], +m[1] * 3), false) : null;
}

export const blank = (x: Answer) => FIELDS.every(f => !x[f.key].trim());
const same = (a: string, b: string) => norm(a) === norm(b);
/** Was the recommendation reworded after the form was made? */
export const reworded = (a: Action, x: Answer) => !!x.rec && !same(a.text, x.rec);
/** Everything the partner wrote is in Lod already. */
export const already = (a: Action, x: Answer) => { const g = given(a); return !!a.response?.view && viewOf(x.view) === a.response.view && FIELDS.every(f => f.key === 'view' || !x[f.key] || (f.key === 'due' ? dateOf(x.due)?.iso === g.due : same(x[f.key], g[f.key]))); };

/** What the reviewer should look at before accepting an answer. */
export function remarks(c: Case, a: Action, x: Answer, today: string): string[] {
  const v = viewOf(x.view), d = dateOf(x.due), asked = a.response?.view ? '' : dueOf(a) || suggestedDue(c, a);
  return [
    reworded(a, x) && 'You have changed this recommendation since the form was made. Check that the answer still fits.',
    !v && (x.view ? `The response “${x.view}” is not clear.` : 'No response was chosen.'), (v === 'no' || v === 'part') && !x.text && 'There is no reason for not agreeing fully.', v !== 'no' && !x.plan && 'It does not say what they will do.',
    x.due && !d && `The deadline “${x.due}” is not a date.`, d && !d.sure && `The deadline was written as “${x.due}”. Check the date.`, !x.due && v !== 'no' && (dueOf(a) ? `No deadline was given, so ${dueOf(a)} stays.` : 'No deadline was given.'),
    d && asked && d.iso > asked && `The deadline is later than ${dueOf(a) ? 'you proposed' : 'the priority allows'} (${asked}).`, d && d.iso < today && 'The deadline has already passed.', !x.owner && v !== 'no' && (a.owner.trim() ? `No responsible function was given, so “${a.owner.trim()}” stays.` : 'No responsible function was given.'),
  ].filter(Boolean) as string[];
}

/** Puts accepted answers into the action plan. An empty field never erases anything. Returns what was changed, for the audit trail. */
export function applyAnswers(c: Case, list: Answer[], who: { by: string; on: string }, document: string): string {
  const said: string[] = [];
  for (const x of list) {
    const a = c.actions.find(y => y.id === x.id); if (!a) continue; const old = a.response, v = viewOf(x.view) || old?.view || '', d = dateOf(x.due)?.iso, was = dueOf(a);
    a.response = { view: v, text: x.text || old?.text || '', by: who.by || old?.by || '', date: dateOf(who.on)?.iso ?? old?.date ?? '', reply: old?.reply ?? '' };
    if (x.plan) a.plan = x.plan; if (x.owner) a.owner = x.owner; if (x.person) a.person = x.person; if (x.proof) a.proof = x.proof;
    // The first answer sets the deadline. A later one asks for more time, and that has to be explained.
    if (d && d !== was) { if (old?.view && a.originalDue) a.revisedDue = d; else { a.originalDue = d; a.revisedDue = ''; } }
    said.push(`${a.id} ${responseLabel(a).toLowerCase() || 'no response chosen'}${d && d !== was ? `, deadline ${was ? `${was} changed to ` : ''}${d}` : ''}`);
  }
  if (document && !c.evidence.some(d => d.title === document)) c.evidence.push({ id: nextId('D', c.evidence.map(d => d.id)), title: document, type: 'Management response', date: dateOf(who.on)?.iso ?? '', received: now(), source: 'Partner', classification: 'Normal', note: '' });
  return said.join('; ');
}
