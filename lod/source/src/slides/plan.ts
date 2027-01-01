// What goes on the slides, before they are drawn. Here it is decided what the partner may see, and what does not fit on a slide.
import { CONCLUSION_LABEL } from '../engine/assess';
import { dueOf, evaluate, spotSummary, VERDICT } from '../engine/decide';
import { CLOSED, engType } from '../engine/defaults';
import { CONTROL, DOMAIN } from '../engine/library';
import { findingOf, partnerPlan, planOrder, priorityOf, responseLabel, schedule } from '../engine/plan';
import type { Action, Case, Finding } from '../engine/types';
import { fileLook } from '../look';

export interface SlideChoice { stage: 'before' | 'after'; reader: 'partner' | 'own'; only: 'all' | 'severe' }
export interface Cell { t: string; tone?: string; bold?: boolean; soft?: boolean }
interface Base { title: string; /** The whole text, where the slide had to shorten it. */ notes: string }
export interface Cover extends Base { kind: 'cover'; lines: string[]; mark: string }
export interface Tiles extends Base { kind: 'tiles'; tiles: { n: number; label: string; tone?: string }[]; points: string[] }
export interface Grid extends Base { kind: 'table'; intro?: string; tags?: Cell[]; head: string[]; widths: number[]; rows: Cell[][]; /** Of the text, in points. */ size: number }
export interface Detail extends Base { kind: 'finding'; tags: Cell[]; parts: { head: string; text: string }[]; side: { text: string; sub: string; tone?: string }[] }
export type Slide = Cover | Tiles | Grid | Detail;

const SEV = ['Critical', 'High', 'Medium', 'Low', ''] as const;
const n = (x: number) => Math.round(x).toLocaleString('en-GB'), many = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
/** Shortens at a word. The whole text then stands in the notes under the slide. */
export const cut = (s: string, max: number) => { const t = s.replace(/\s+/g, ' ').trim(); if (t.length <= max) return t; const u = t.slice(0, max - 1), at = u.lastIndexOf(' '); return `${(at > max * 0.6 ? u.slice(0, at) : u).replace(/[\s,;:.–-]+$/, '')}…`; };

/** What the reader may see. For the partner it is the same selection as in the action plan: nothing about a reported suspicion and none of the donor's own measures. */
export function visible(c: Case, o: SlideChoice): { findings: Finding[]; actions: Action[] } {
  const rows = partnerPlan(c), open = o.reader === 'partner' ? c.findings.filter(f => !rows.secret.includes(f)) : c.findings;
  const findings = open.filter(f => o.only === 'all' || f.severity === 'Critical' || f.severity === 'High').sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity));
  const mine = o.reader === 'partner' ? new Set(rows.rows.map(x => x.a)) : null;
  return { findings, actions: planOrder(c).filter(a => findings.includes(findingOf(c, a)!) && (!mine || mine.has(a))) };
}

// How much room a text takes. Only an estimate, so it is on the careful side, above all for a typeface other than Calibri. Widths are in inches.
const lines = (s: string, wide: number, size: number, em = fileLook().font ? 0.55 : 0.47) => s.split('\n').reduce((a, p) => a + Math.max(1, Math.ceil(p.length / Math.max(4, wide * 72 / (size * em)))), 0);
const ROOM = 5.2, LARGEST = 18, SMALLEST = 13, tall = (row: Cell[], widths: number[], z: number) => Math.max(...row.map((c, i) => lines(c.t, widths[i] - 0.24, z))) * z * 1.22 / 72 + 0.16;
/** The text is as large as the slide allows. A table that is too long even for small text goes on to the next slide. */
function grid(g: Omit<Grid, 'kind' | 'size'>): Grid[] {
  const rest = ROOM - (g.tags ? 0.42 : 0), first = rest - (g.intro ? 0.2 + 0.28 * Math.ceil(g.intro.length / 120) : 0), pages: Cell[][][] = [[]], all = (z: number) => [g.head.map(t => ({ t })), ...g.rows].reduce((a, r) => a + tall(r, g.widths, z), 0); let used = 0.4, size = LARGEST; while (size > SMALLEST && all(size) > first) size--;
  for (const r of g.rows) { const h = tall(r, g.widths, size); if (used + h > (pages.length > 1 ? rest : first) && pages.at(-1)!.length) { pages.push([]); used = 0.4; } pages.at(-1)!.push(r); used += h; }
  return pages.map((rows, i) => ({ ...g, kind: 'table', size, rows, intro: i ? undefined : g.intro, title: pages.length > 1 ? `${g.title} (${i + 1} of ${pages.length})` : g.title, notes: i ? '' : g.notes }));
}

export function planSlides(c: Case, o: SlideChoice): Slide[] {
  const { findings, actions } = visible(c, o), partner = o.reader === 'partner', after = o.stage === 'after', ccy = c.contribution.currency;
  const spot = c.engagement.type === 'spot', ev = evaluate(c), asked = new Set(partnerPlan(c).rows.map(x => x.a)), need = (a: Action) => asked.has(a) || !a.type;
  const sevs = SEV.map(s => ({ s, k: findings.filter(f => f.severity === s).length })).filter(x => x.k), label = (s: string) => s || 'Not graded';
  const topics = (f: Finding) => [...new Set(f.controls.map(id => CONTROL[id] && DOMAIN[CONTROL[id].domain].name).filter(Boolean))], amount = (f: Finding) => f.amount ? `${n(f.amount)} ${ccy}`.trim() : '';
  const own = (f: Finding) => actions.filter(a => a.findingId === f.id), name = (f: Finding) => `${f.id} ${cut(f.title || 'Finding without a title', 120)}`;
  const tags = (f: Finding): Cell[] => [{ t: label(f.severity), tone: f.severity || 'none', bold: true }, ...topics(f).slice(0, 2).map(t => ({ t, soft: true })), ...(amount(f) ? [{ t: amount(f), soft: true }] : [])];
  const answer = (a: Action) => need(a) ? responseLabel(a) || 'No answer yet' : 'Our own measure', answerTone = (a: Action) => ({ agree: 'Low', part: 'Medium', no: 'Critical' } as Record<string, string>)[a.response?.view ?? ''] ?? 'none';
  const type = engType(c.engagement.type)?.label ?? 'Review', out: Slide[] = [];
  out.push({ kind: 'cover', title: after ? 'Findings and management response' : 'Findings and recommendations', lines: [c.partner.name || 'Partner', [type, c.contribution.title].filter(Boolean).join(': '), [c.engagement.date, !after && 'Before the management response'].filter(Boolean).join(' · ')].filter(Boolean),
    mark: [partner ? 'Confidential' : 'Internal. Not for the partner', c.demo && 'Invented data'].filter(Boolean).join('. '), notes: '' });

  const total = findings.reduce((a, f) => a + (f.amount ?? 0), 0), period = c.engagement.periodFrom && c.engagement.periodTo ? `The review covers ${c.engagement.periodFrom} to ${c.engagement.periodTo}.` : '';
  const rated = ev.states.filter(s => s.inScope && s.status !== 'unaddressed').length;
  out.push({ kind: 'tiles', title: findings.length ? `${many(findings.length, 'finding')}: ${list(sevs.map(x => `${x.k} ${label(x.s).toLowerCase()}`))}` : 'No findings', tiles: sevs.map(x => ({ n: x.k, label: label(x.s), tone: x.s || 'none' })),
    points: [period, spot ? (partner ? '' : spotSummary(c)) : rated ? `We looked at ${many(rated, 'control')}.` : '', `The findings lead to ${many(actions.length, 'recommendation')}.`, total ? `The findings concern ${n(total)} ${ccy}.` : '', o.only === 'severe' ? 'Only critical and high findings are shown here.' : '',
      ...(partner ? [] : [`${VERDICT[ev.verdict].text}.`, ...(spot ? [] : [`Overall conclusion on internal control: ${CONCLUSION_LABEL[ev.overall]}.`])])].filter(Boolean), notes: '' });
  if (findings.length > 1) out.push(...grid({ title: 'All findings at a glance', head: ['No.', 'Finding', 'Topic', 'Severity', 'Amount'], widths: [0.9, 5, 2.9, 1.3, 2], notes: '',
    rows: findings.map(f => [{ t: f.id, bold: true }, { t: cut(f.title || f.condition, 140) }, { t: cut(topics(f).join(', '), 70), soft: true }, { t: label(f.severity), tone: f.severity || 'none' }, { t: amount(f) || '–' }]) }));

  if (after) {
    const rec = actions.filter(need), by = (v: string) => rec.filter(a => (a.response?.view ?? '') === v).length, yes = by('agree'), part = by('part'), no = by('no'), none = by('');
    if (rec.length) out.push({ kind: 'tiles', title: none === rec.length ? 'Management has not answered yet' : `Management agrees with ${yes} of ${many(rec.length, 'recommendation')}`, tiles: [{ n: yes, label: 'Agree', tone: 'Low' }, { n: part, label: 'Agree in part', tone: 'Medium' }, { n: no, label: 'Disagree', tone: 'Critical' }, ...(none ? [{ n: none, label: 'No answer yet', tone: 'none' }] : [])],
      points: [part + no ? `${many(part + no, 'recommendation')} ${part + no === 1 ? 'is' : 'are'} not fully agreed. The reasons follow.` : '', none ? `An answer is missing for ${list(rec.filter(a => !a.response?.view).map(a => a.id))}.` : 'Every recommendation has an answer.'].filter(Boolean), notes: '' });
  }
  for (const f of findings) {
    const as = own(f), full = [`${f.id} ${f.title}`, f.condition && `What we found: ${f.condition}`, f.criteria && `What it should be: ${f.criteria}`, f.cause && `Why it happened: ${f.cause}`, f.consequence && `What it leads to: ${f.consequence}`, ...as.map(a => [`${a.id} ${a.text}`, after && need(a) && `Response: ${answer(a)}. ${a.response?.text ?? ''}`, after && a.plan && `Agreed action: ${a.plan}`, `Responsible: ${a.owner || 'not set'}. Deadline: ${dueOf(a) || 'not set'}.`].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
    if (!after) { out.push({ kind: 'finding', title: name(f), tags: tags(f), notes: full, parts: fitParts([['What we found', f.condition], ['What it should be', f.criteria], ['Why it happened', f.cause], ['What it leads to', f.consequence]]),
      side: as.slice(0, 4).map(a => ({ text: cut(a.text || 'Recommendation not written', as.length > 2 ? 150 : 300), sub: [a.owner, dueOf(a) && `by ${dueOf(a)}`].filter(Boolean).join(', ') || 'Function and deadline to be agreed', tone: priorityOf(c, a) || undefined })) });
      if (as.length > 4) out.push(...grid({ title: `${f.id}: more recommendations`, head: ['No.', 'Recommendation', 'Responsible', 'Deadline'], widths: [0.9, 7.1, 2.5, 1.6], notes: '', rows: as.slice(4).map(a => [{ t: a.id, bold: true }, { t: cut(a.text, 320) }, { t: a.owner || 'To be agreed' }, { t: dueOf(a) || 'To be agreed' }]) })); continue; }
    out.push(...grid({ title: name(f), tags: tags(f), intro: cut(f.condition || 'What was found is not written yet.', 330), notes: full, head: ['Recommendation', 'Response', 'What will be done', 'Who', 'By when'], widths: [3.7, 1.4, 3.7, 1.7, 1.6],
      rows: as.length ? as.map(a => [{ t: cut(`${a.id} ${a.text}`, 260) }, { t: answer(a), tone: answerTone(a) }, { t: cut(a.plan || (need(a) ? '–' : 'Done by us'), 260) }, { t: a.owner || '–' }, { t: dueOf(a) || '–' }]) : [[{ t: 'No recommendation', soft: true }, { t: '' }, { t: '' }, { t: '' }, { t: '' }]] }));
  }
  if (after) {
    const open = actions.filter(a => a.response?.view === 'no' || a.response?.view === 'part');
    if (open.length) out.push(...grid({ title: 'Where we do not fully agree', notes: open.map(a => `${a.id} ${a.text}\n${responseLabel(a)}: ${a.response!.text}${!partner && a.response!.reply ? `\nOur comment: ${a.response!.reply}` : ''}`).join('\n\n'), head: ['Recommendation', 'Response', 'Reason from management', ...(partner ? [] : ['Our comment'])], widths: partner ? [4.8, 1.5, 5.8] : [3.6, 1.4, 3.7, 3.4],
      rows: open.map(a => [{ t: cut(`${a.id} ${a.text}`, 220) }, { t: responseLabel(a), tone: answerTone(a) }, { t: cut(a.response!.text || 'No reason given', 320) }, ...(partner ? [] : [{ t: cut(a.response!.reply || '–', 300) }])]) }));
  }
  const live = actions.filter(a => !CLOSED(a.status) && !(after && a.response?.view === 'no')).sort((a, b) => (dueOf(a) || '9').localeCompare(dueOf(b) || '9'));
  if (live.length) out.push(...grid({ title: after ? 'Who does what, and by when' : 'What we recommend, by deadline', notes: '', head: ['By when', 'What', 'Who', 'Priority', ...(after ? ['Proof that it is done'] : [])], widths: after ? [1.6, 4.8, 2.1, 1.2, 2.4] : [1.6, 6.9, 2.3, 1.3],
    rows: live.map(a => [{ t: dueOf(a) || 'To be agreed', bold: true }, { t: cut(after && a.plan ? `${a.id} ${a.plan}` : `${a.id} ${a.text}`, 200) }, { t: a.owner || 'To be agreed' }, { t: priorityOf(c, a) || '–', tone: priorityOf(c, a) || 'none' }, ...(after ? [{ t: cut(a.proof || '–', 110) }] : [])]) }));
  const dates = schedule({ ...c, actions: live }).slice(0, 8), r = c.reporting;
  if (after && dates.length) out.push(...grid({ title: 'How progress is reported', intro: [r?.frequency && `Progress is reported ${r.frequency.toLowerCase()}`, r?.to && `to ${r.to}`].filter(Boolean).join(' ') || undefined, notes: '', head: ['Report due', 'Proof due for'], widths: [2, 10.1], rows: dates.map(d => [{ t: d.date, bold: true }, { t: d.actions.length ? d.actions.map(a => a.id).join(', ') : 'Progress on all open recommendations' }]) }));
  if (!after && actions.some(need)) out.push({ kind: 'tiles', title: partner ? 'What we need from you' : 'What happens next', tiles: [], notes: '', points: partner ? ['Read each finding, and tell us if a fact is wrong.', 'For each recommendation, say whether you agree, agree in part or disagree. If you do not agree fully, say why.', 'Say what you will do, which function is responsible, and by when.', 'Say what will show that it is done.', 'Send the response form back to us.']
    : ['We send the partner the form for the management response.', 'The partner says for each recommendation whether it agrees, what it will do, who does it and by when.', 'We agree on deadlines and proof, and the action plan is final.'] });
  return out;
}
/** Shares the room on the slide between the parts. What was found gets the most. */
function fitParts(xs: [string, string][]) { const ps = xs.filter(x => /[\p{L}\p{N}]/u.test(x[1])), MAX = 1350, sum = ps.reduce((a, x) => a + x[1].length, 0); return ps.map(([head, t], i) => ({ head, text: sum <= MAX ? t.trim() : cut(t, Math.max(160, Math.floor(MAX * (i ? 0.6 / Math.max(1, ps.length - 1) : ps.length > 1 ? 0.4 : 1)))) })); }
/** The largest size at which the text fits in the box. */
export function sizeFor(texts: string[], wide: number, high: number, from: number, least: number, extra = 0): number { for (let z = from; z > least; z--) if (texts.reduce((a, t) => a + (lines(t, wide, z) + extra) * z * 1.22 / 72, 0) <= high) return z; return least; }
