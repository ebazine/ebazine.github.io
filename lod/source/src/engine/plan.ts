// The action plan: recommendation, management response, agreed action, deadline, and when the donor is told.
import { dueOf, overdueDays } from './decide';
import { CLOSED } from './defaults';
import type { Action, Case, Finding } from './types';

export type Priority = 'Urgent' | 'High' | 'Medium' | 'Low';
export const PRIORITIES: { id: Priority; days: number; text: string }[] = [
  { id: 'Urgent', days: 30, text: 'Money, people or trust are at risk now. Within 30 days.' },
  { id: 'High', days: 90, text: 'A key control is weak. Within 3 months.' },
  { id: 'Medium', days: 180, text: 'A weakness that should be corrected in the ordinary work. Within 6 months.' },
  { id: 'Low', days: 365, text: 'An improvement. Within 12 months.' },
];
export const RESPONSES = [{ value: 'agree', label: 'Agree' }, { value: 'part', label: 'Agree in part' }, { value: 'no', label: 'Disagree' }];
export const responseLabel = (a: Action) => RESPONSES.find(r => r.value === a.response?.view)?.label ?? '';
export const FREQUENCIES: { id: string; months: number }[] = [{ id: 'Monthly', months: 1 }, { id: 'Quarterly', months: 3 }, { id: 'Every six months', months: 6 }, { id: 'Yearly', months: 12 }];

export const findingOf = (c: Case, a: Action) => c.findings.find(f => f.id === a.findingId);
/** What the reviewer chose, or else what follows from how serious the finding is. */
export function priorityOf(c: Case, a: Action): Priority | '' { const s = findingOf(c, a)?.severity; return (a.priority as Priority) || (s === 'Critical' ? 'Urgent' : s || ''); }

const iso = (d: Date) => d.toISOString().slice(0, 10), parse = (s: string) => { const d = new Date(`${s}T00:00:00Z`); return isNaN(+d) ? null : d; };
export function addMonths(s: string, n: number): string { const d = parse(s); if (!d) return ''; const day = d.getUTCDate(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate())); return iso(d); }
export function suggestedDue(c: Case, a: Action): string { const p = PRIORITIES.find(x => x.id === priorityOf(c, a)), d = parse(c.engagement.date); if (!p || !d) return ''; d.setUTCDate(d.getUTCDate() + p.days); return iso(d); }

/** The dates of the progress reports, from the first one until every deadline has been covered. */
export function reportDates(c: Case): string[] {
  const r = c.reporting, step = FREQUENCIES.find(f => f.id === r?.frequency)?.months; if (!r?.first || !step || !parse(r.first)) return [];
  const last = c.actions.filter(a => !CLOSED(a.status)).map(dueOf).filter(Boolean).sort().at(-1) ?? r.first, out = [r.first];
  while (out.at(-1)! < last && out.length < 36) out.push(addMonths(r.first, step * out.length));
  return out;
}
/** When the donor is to be told about an action: the date set for it, or else the first progress report on or after its deadline. */
export const reportDue = (c: Case, a: Action) => a.reportBy || (dueOf(a) && reportDates(c).find(d => d >= dueOf(a))) || '';
export const schedule = (c: Case) => { const open = c.actions.filter(a => !CLOSED(a.status)), days = [...new Set([...reportDates(c), ...open.map(a => reportDue(c, a)).filter(Boolean)])].sort(); return days.map(date => ({ date, actions: open.filter(a => reportDue(c, a) === date) })); };

// ── What the partner may see ──────────────────────────────────────────
const PARTNER = ['cp', 'sc', 'info', 'ml', 'financial'];
/** A finding with a reporting obligation is a suspicion. Telling the partner could warn the wrong person or harm a reporter. */
export const confidential = (c: Case, f: Finding) => c.actions.some(a => a.findingId === f.id && a.type === 'report');
export function partnerPlan(c: Case): { rows: { a: Action; f: Finding }[]; secret: Finding[]; own: Action[] } {
  const secret = c.findings.filter(f => confidential(c, f)), open = c.findings.filter(f => !secret.includes(f));
  const all = open.flatMap(f => c.actions.filter(a => a.findingId === f.id).map(a => ({ a, f })));
  return { rows: all.filter(x => PARTNER.includes(x.a.type)), secret, own: all.filter(x => !PARTNER.includes(x.a.type)).map(x => x.a) };
}

const ORDER = ['Urgent', 'High', 'Medium', 'Low', ''];
export const planOrder = (c: Case) => [...c.actions].sort((a, b) => Number(CLOSED(a.status)) - Number(CLOSED(b.status)) || ORDER.indexOf(priorityOf(c, a)) - ORDER.indexOf(priorityOf(c, b)) || (dueOf(a) || '9').localeCompare(dueOf(b) || '9'));

/** What an action still lacks before it can be followed up. */
export function planGaps(c: Case, a: Action): string[] {
  if (CLOSED(a.status)) return [];
  const r = a.response, partner = PARTNER.includes(a.type);
  return [
    !a.text.trim() && 'a recommendation', !priorityOf(c, a) && 'a priority', !a.owner.trim() && 'a responsible function', !dueOf(a) && 'a deadline',
    partner && !r?.view && 'a management response', partner && r?.view && r.view !== 'no' && !a.plan?.trim() && 'an agreed action',
    (r?.view === 'no' || r?.view === 'part') && !r.text.trim() && 'the reason for not agreeing', r?.view === 'no' && !r.reply.trim() && 'your comment on the disagreement',
    partner && !a.proof?.trim() && 'what will show that it is done', !reportDue(c, a) && 'a date for reporting to the donor',
  ].filter(Boolean) as string[];
}
export function planStats(c: Case) {
  const open = c.actions.filter(a => !CLOSED(a.status)), asked = partnerPlan(c).rows;
  return { all: c.actions.length, open: open.length, closed: c.actions.length - open.length, late: open.filter(a => overdueDays(a) > 0).length, asked: asked.length, answered: asked.filter(x => x.a.response?.view).length, disagreed: asked.filter(x => x.a.response?.view === 'no').length, urgent: open.filter(a => priorityOf(c, a) === 'Urgent').length };
}
