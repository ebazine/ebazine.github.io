// What goes on the slides, before they are drawn. Here it is decided what the partner may see, and what does not fit on a slide.
import { CONCLUSION_LABEL } from '../engine/assess';
import { dueOf, evaluate, spotSummary, VERDICT } from '../engine/decide';
import { CLOSED, engType } from '../engine/defaults';
import { CONTROL, DOMAIN } from '../engine/library';
import { CAP_ANSWERS, CAP_RESULT, CAPACITY, capacity, orgFacts, orgUsed } from '../engine/org';
import { findingOf, partnerPlan, planOrder, priorityOf, responseLabel, schedule } from '../engine/plan';
import type { Action, Case, Finding } from '../engine/types';
import { fileLook } from '../look';

export interface SlideChoice { stage: 'before' | 'after'; reader: 'partner' | 'own'; only: 'all' | 'severe' }
export interface Cell { t: string; tone?: string; bold?: boolean; soft?: boolean }
interface Base { title: string; /** The whole text, where the slide had to shorten it. */ notes: string }
export interface Cover extends Base { kind: 'cover'; lines: string[]; mark: string }
/** What is counted, one dot for each, in rows from the most serious to the least. */
export interface Row { label: string; tone: string; ids: string[] }
export interface Dots extends Base { kind: 'dots'; rows: Row[]; points: string[] }
/** One dot for each post, filled or vacant. */
export interface Posts extends Base { kind: 'posts'; rows: { label: string; posts: number; filled: number }[]; points: string[] }
export interface Steps extends Base { kind: 'steps'; points: string[] }
export interface Grid extends Base { kind: 'table'; intro?: string; /** The finding it is about. */ ref?: string; tags?: Cell[]; head: string[]; widths: number[]; rows: Cell[][]; /** Of the text, in points. */ size: number }
export interface Detail extends Base { kind: 'finding'; ref: string; tags: Cell[]; parts: { head: string; text: string }[]; side: { text: string; sub: string; tone?: string }[] }
export type Slide = Cover | Dots | Posts | Steps | Grid | Detail;
/** The width of a slide between its margins, and where its content must end. In inches. */
export const WIDE = 11.53, END = 6.7;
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

// How much room a text takes. Only an estimate, so it is on the careful side, above all for a typeface other than Arial. Widths are in inches.
export const lines = (s: string, wide: number, size: number, em = fileLook().font ? 0.55 : 0.49) => s.split('\n').reduce((a, p) => a + Math.max(1, Math.ceil(p.length / Math.max(4, wide * 72 / (size * em)))), 0);
const LARGEST = 15, SMALLEST = 12, tall = (row: Cell[], widths: number[], z: number) => Math.max(...row.map((c, i) => lines(c.t, widths[i] - 0.2, z, fileLook().font ? 0.53 : 0.46))) * z * 1.2 / 72 + 0.13;
/** The title stands at the same place on every slide. A long one is smaller. */
export const TITLE = { y: 0.95, w: 9.6 }, titleSize = (t: string) => t.length > 95 ? 20 : t.length > 52 ? 24 : 28;
/** Where the content under a title begins. */
export const under = (t: string) => Math.max(1.95, TITLE.y + lines(t, TITLE.w, titleSize(t)) * titleSize(t) * 1.2 / 72 + 0.4);
/** The overview and the last slide have their title in a coloured field at the left. */
export const FIELD = { w: 3.15, size: 26 }, fieldUnder = (t: string) => TITLE.y + lines(t, FIELD.w * 0.92, FIELD.size) * FIELD.size * 1.2 / 72 + 0.35;
/** How high the text above a table is, with the space under it. */
export const introRoom = (t?: string) => t ? lines(t, 9.6, 16) * 0.28 + 0.35 : 0;
/** The text is as large as the slide allows. A table that is too long even for small text goes on to the next slide. */
function grid(x: Omit<Grid, 'kind' | 'size'>): Grid[] {
  const sum = x.widths.reduce((a, b) => a + b, 0), g = { ...x, widths: x.widths.map(w => w * WIDE / sum) }, rest = END - under(`${g.title} (1 of 2)`), first = rest - introRoom(g.intro), pages: Cell[][][] = [[]], all = (z: number) => [g.head.map(t => ({ t })), ...g.rows].reduce((a, r) => a + tall(r, g.widths, z), 0); let used = 0.4, size = LARGEST; while (size > SMALLEST && all(size) > first) size--;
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
  const group = (xs: { id: string; label: string; tone: string }[]): Row[] => [...new Set(xs.map(x => x.label))].map(l => ({ label: l, tone: xs.find(x => x.label === l)!.tone, ids: xs.filter(x => x.label === l).map(x => x.id) }));
  const facts = (xs: string[]) => ({ points: xs, notes: xs.join(' ').length > 420 ? xs.join('\n') : '' });
  out.push({ kind: 'dots', title: findings.length ? `${many(findings.length, 'finding')}: ${list(sevs.map(x => `${x.k} ${label(x.s).toLowerCase()}`))}` : 'No findings', rows: group(findings.map(f => ({ id: f.id, label: label(f.severity), tone: f.severity || 'none' }))),
    ...facts([period, spot ? (partner ? '' : spotSummary(c)) : rated ? `We looked at ${many(rated, 'control')}.` : '', `The findings lead to ${many(actions.length, 'recommendation')}.`, total ? `The findings concern ${n(total)} ${ccy}.` : '', o.only === 'severe' ? 'Only critical and high findings are shown here.' : '',
      ...(partner ? [] : [`${VERDICT[ev.verdict].text}.`, ...(spot ? [] : [`Overall conclusion on internal control: ${CONCLUSION_LABEL[ev.overall]}.`])])].filter(Boolean)) });
  const org = orgFacts(c), level = c.org?.practice, staffed = org.rows.filter(r => r.posts > 0 && r.filled !== null), k = capacity(c), cap = orgUsed(c) ? CAPACITY.filter(q => c.org?.cap[q.id]?.v) : [];
  if (staffed.length) out.push({ kind: 'posts', title: org.vacant ? `${org.vacant} of ${many(org.posts, 'post')} ${org.vacant === 1 ? 'is' : 'are'} vacant` : `All ${many(org.posts, 'post')} are filled`, rows: staffed.map(r => ({ label: r.name, posts: r.posts, filled: Math.min(r.posts, r.filled!) })),
    points: [`${org.office} of ${org.filled} people in post work in management, finance and administration.`, orgUsed(c) && level ? { essential: 'We measured against essential practice, which fits a small organisation with a limited grant.', standard: 'We measured against standard practice: in place, but not necessarily best practice.', advanced: 'We measured against advanced practice, because of the size of the grant or the risk.' }[level] : ''].filter(Boolean), notes: partner ? '' : c.org!.vacant });
  // The reviewer's own remarks are not for the partner.
  if (cap.length) out.push(...grid({ title: k.result ? `Administrative capacity: ${CAP_RESULT[k.result].label.toLowerCase()}` : 'Administrative capacity', notes: '', head: ['Area', 'Assessment', ...(partner ? [] : ['Basis']), 'What can help'], widths: partner ? [2.4, 1.5, 5.3] : [2.1, 1.4, 2.6, 3.1],
    rows: cap.map(q => { const a = c.org!.cap[q.id], v = a.v as keyof typeof CAP_ANSWERS; return [{ t: q.label }, { t: CAP_ANSWERS[v], tone: { yes: 'Low', part: 'Medium', no: 'Critical' }[v] }, ...(partner ? [] : [{ t: cut(a.note || '–', 160) }]), { t: v === 'yes' ? '–' : cut(q.help, 170) }]; }) }));
  if (findings.length > 1) out.push(...grid({ title: 'All findings at a glance', head: ['No.', 'Finding', 'Topic', 'Severity', 'Amount'], widths: [0.85, 3.4, 2.15, 1.2, 1.63], notes: '',
    rows: findings.map(f => [{ t: f.id, bold: true }, { t: cut(f.title || f.condition, 140) }, { t: cut(topics(f).join(', '), 70), soft: true }, { t: label(f.severity), tone: f.severity || 'none' }, { t: amount(f) || '–' }]) }));

  if (after) {
    const rec = actions.filter(need), by = (v: string) => rec.filter(a => (a.response?.view ?? '') === v).length, yes = by('agree'), part = by('part'), no = by('no'), none = by('');
    const order = (a: Action) => ['agree', 'part', 'no', ''].indexOf(a.response?.view ?? '');
    if (rec.length) out.push({ kind: 'dots', title: none === rec.length ? 'Management has not answered yet' : `Management agrees with ${yes} of ${many(rec.length, 'recommendation')}`, rows: group([...rec].sort((a, b) => order(a) - order(b)).map(a => ({ id: a.id, label: answer(a), tone: answerTone(a) }))),
      ...facts([part + no ? `${many(part + no, 'recommendation')} ${part + no === 1 ? 'is' : 'are'} not fully agreed. The reasons follow.` : '', none ? `An answer is missing for ${list(rec.filter(a => !a.response?.view).map(a => a.id))}.` : 'Every recommendation has an answer.'].filter(Boolean)) });
  }
  for (const f of findings) {
    const as = own(f), full = [`${f.id} ${f.title}`, f.condition && `What we found: ${f.condition}`, f.criteria && `What it should be: ${f.criteria}`, f.cause && `Why it happened: ${f.cause}`, f.consequence && `What it leads to: ${f.consequence}`, ...as.map(a => [`${a.id} ${a.text}`, after && need(a) && `Response: ${answer(a)}. ${a.response?.text ?? ''}`, after && a.plan && `Agreed action: ${a.plan}`, `Responsible: ${a.owner || 'not set'}. Deadline: ${dueOf(a) || 'not set'}.`].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
    if (!after || !as.length) { out.push({ kind: 'finding', title: name(f), ref: f.id, tags: tags(f), notes: full, parts: fitParts([['What we found', f.condition], ['What it should be', f.criteria], ['Why it happened', f.cause], ['What it leads to', f.consequence]]),
      side: as.slice(0, 3).map(a => ({ text: cut(a.text || 'Recommendation not written', as.length > 2 ? 140 : as.length > 1 ? 230 : 330), sub: [a.owner, dueOf(a) && `by ${dueOf(a)}`].filter(Boolean).join(', ') || 'Function and deadline to be agreed', tone: priorityOf(c, a) || undefined })) });
      if (as.length > 3) out.push(...grid({ title: `More recommendations for ${f.id}`, head: ['No.', 'Recommendation', 'Responsible', 'Deadline'], widths: [0.8, 5.2, 1.8, 1.43], notes: '', rows: as.slice(3).map(a => [{ t: a.id, bold: true }, { t: cut(a.text, 320) }, { t: a.owner || 'To be agreed' }, { t: dueOf(a) || 'To be agreed' }]) })); continue; }
    out.push(...grid({ title: name(f), ref: f.id, tags: tags(f), intro: cut(f.condition || 'What was found is not written yet.', 330), notes: full, head: ['We recommend', 'Answer', 'What will be done', 'Who and by when'], widths: [2.9, 1.35, 3.1, 1.88],
      rows: as.map(a => [{ t: cut(`${a.id} ${a.text}`, 260) }, { t: answer(a), tone: answerTone(a), bold: true }, { t: cut(a.plan || (need(a) ? '–' : 'Done by us'), 260) }, { t: [a.owner, dueOf(a)].filter(Boolean).join('\n') || '–' }]) }));
  }
  if (after) {
    const open = actions.filter(a => a.response?.view === 'no' || a.response?.view === 'part');
    if (open.length) out.push(...grid({ title: 'Where we do not fully agree', notes: open.map(a => `${a.id} ${a.text}\n${responseLabel(a)}: ${a.response!.text}${!partner && a.response!.reply ? `\nOur comment: ${a.response!.reply}` : ''}`).join('\n\n'), head: ['Recommendation', 'Response', 'Reason from management', ...(partner ? [] : ['Our comment'])], widths: partner ? [3.6, 1.35, 4.28] : [2.7, 1.3, 2.7, 2.53],
      rows: open.map(a => [{ t: cut(`${a.id} ${a.text}`, 220) }, { t: responseLabel(a), tone: answerTone(a) }, { t: cut(a.response!.text || 'No reason given', 320) }, ...(partner ? [] : [{ t: cut(a.response!.reply || '–', 300) }])]) }));
  }
  const live = actions.filter(a => !CLOSED(a.status) && !(after && a.response?.view === 'no')).sort((a, b) => (dueOf(a) || '9').localeCompare(dueOf(b) || '9'));
  if (live.length) out.push(...grid({ title: after ? 'Who does what, and by when' : 'What we recommend, by deadline', notes: '', head: ['By when', 'What', 'Who', 'Priority', ...(after ? ['Proof that it is done'] : [])], widths: after ? [1.4, 3.3, 1.6, 1.08, 1.85] : [1.4, 4.9, 1.8, 1.13],
    rows: live.map(a => [{ t: dueOf(a) || 'To be agreed', bold: true }, { t: cut(after && a.plan ? `${a.id} ${a.plan}` : `${a.id} ${a.text}`, 200) }, { t: a.owner || 'To be agreed' }, { t: priorityOf(c, a) || '–', tone: priorityOf(c, a) || 'none' }, ...(after ? [{ t: cut(a.proof || '–', 110) }] : [])]) }));
  const dates = schedule({ ...c, actions: live }).slice(0, 8), r = c.reporting;
  if (after && dates.length) out.push(...grid({ title: 'How progress is reported', intro: [r?.frequency && `Progress is reported ${r.frequency.toLowerCase()}`, r?.to && `to ${r.to}`].filter(Boolean).join(' ') || undefined, notes: '', head: ['Report due', 'Proof due for'], widths: [1.6, 7.63], rows: dates.map(d => [{ t: d.date, bold: true }, { t: d.actions.length ? d.actions.map(a => a.id).join(', ') : 'Progress on all open recommendations' }]) }));
  if (!after && actions.some(need)) out.push({ kind: 'steps', title: partner ? 'What we need from you' : 'What happens next', notes: '', points: partner ? ['Read each finding, and tell us if a fact is wrong.', 'For each recommendation, say whether you agree, agree in part or disagree. If you do not agree fully, say why.', 'Say what you will do, which function is responsible, and by when.', 'Say what will show that it is done.', 'Send the response form back to us.']
    : ['We send the partner the form for the management response.', 'The partner says for each recommendation whether it agrees, what it will do, who does it and by when.', 'We agree on deadlines and proof, and the action plan is final.'] });
  return out;
}
/** What was found stands first and large. The other three stand beside each other below it, so each is short. */
function fitParts(xs: [string, string][]) { return xs.filter(x => /[\p{L}\p{N}]/u.test(x[1])).map(([head, t]) => ({ head, text: cut(t, head === 'What we found' ? 460 : 140) })); }
/** The largest size at which the text fits in the box. */
export function sizeFor(texts: string[], wide: number, high: number, from: number, least: number, extra = 0): number { for (let z = from; z > least; z--) if (texts.reduce((a, t) => a + (lines(t, wide, z) + extra) * z * 1.22 / 72, 0) <= high) return z; return least; }
