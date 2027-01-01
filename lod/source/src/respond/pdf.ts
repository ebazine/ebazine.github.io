// The forms for the partner as PDF, with fields to fill in on screen. Same content and labels as the Word forms.
import { ownQuestions, topicsOf } from '../engine/own';
import { PRIORITIES, priorityOf } from '../engine/plan';
import type { Case } from '../engine/types';
import type { Logo } from '../logo';
import { BY, FIELDS, formRows, given, HOW, ON, PROPOSAL, proposal, REC, REF } from './form';
import { fieldOf } from './read';
import { ANSWER, ANSWERS, FACTS, fieldName, known, QUESTION, SELF_HEADS, SELF_HOW, SELF_INTRO, SHOWS, WORKS, type Fact } from './self';
import { sheet } from './sheet';
import { DOT } from '../look';


export async function responsePdf(c: Case, logo?: Logo | null, o: { until?: string; unanswered?: boolean } = {}): Promise<Uint8Array> {
  const name = c.partner.name || 'Partner', rows = formRows(c, o.unanswered), s = await sheet({ title: 'Management response', name, lines: [name, c.contribution.title].filter(Boolean).join(': '), demo: c.demo, logo });
  s.flow(`The review led to ${rows.length} ${rows.length === 1 ? 'recommendation' : 'recommendations'}. Please say what you will do about ${rows.length === 1 ? 'it' : 'each one'}, who is responsible and by when. Your answers become part of the action plan.`, 10.5); s.space(4);
  s.points(HOW); s.space(10); s.line();
  if (o.until) s.fixed('Please answer by', o.until, undefined, true);
  s.field('by', BY.label, 'Name and function', '', 1); s.field('on', ON.label, '', '', 1); s.fixed(REF, c.id); s.space(6);

  let last = '';
  for (const { a, f } of rows) {
    if (f.id !== last) { last = f.id; s.head(`${f.id} ${f.title}`, 330);
      s.flow(f.condition || '–'); if (f.criteria) { s.space(3); s.flow(`What it should be: ${f.criteria}`); } if (f.consequence) { s.space(3); s.flow(`Consequence: ${f.consequence}`); } s.space(10); }
    const pr = priorityOf(c, a), now = given(a), prop = proposal(a);
    // The recommendation stays together with its first fields.
    s.need(s.tall(a.text) + 170); s.line(); s.within(a.id);
    s.fixed(`${REC} ${a.id}`, a.text || '–', undefined, true); if (pr) s.fixed('Priority', `${pr}. ${PRIORITIES.find(x => x.id === pr)!.text}`, DOT[pr]); if (prop) s.fixed(PROPOSAL, prop);
    for (const x of FIELDS) { const id = fieldOf(a.id, x.key), tip = `${a.id} ${x.label}. ${x.hint}`;
      if (x.key === 'view') s.list(id, x.label, x.hint, ['Agree', 'Agree in part', 'Disagree'], now.view, 170, tip); else s.field(id, x.label, x.hint, now[x.key], x.lines, tip); }
    s.space(18); s.within('');
  }
  return s.save();
}

/** The partner's self-assessment. Without a case it is a blank form with every question. */
export async function selfPdf(c?: Case, logo?: Logo | null, o: { until?: string } = {}): Promise<Uint8Array> {
  const name = c?.partner.name ?? '', now = c ? known(c) : {}, list = ownQuestions(c), s = await sheet({ title: 'Self-assessment', name, lines: [name, c?.contribution.title].filter(Boolean).join(': ') || 'For partner organisations', demo: c?.demo, logo });
  const fact = (f: Fact) => f.options ? s.list(`f/${f.key}`, f.label, f.hint, f.options, now[f.key] ?? '', f.options.length > 3 ? 369 : 170) : s.field(`f/${f.key}`, f.label, f.hint, now[f.key] ?? '', f.lines);
  s.flow(SELF_INTRO, 10.5); s.space(4); s.points(SELF_HOW); s.space(10); s.line();
  if (o.until) s.fixed('Please answer by', o.until, undefined, true);
  s.field('by', BY.label, 'Name and function', '', 1); s.field('on', ON.label, '', '', 1); if (c) s.fixed(REF, c.id);
  s.head(SELF_HEADS.about, 200); s.line(); FACTS.filter(f => !f.end && !f.people).forEach(fact);
  s.head(SELF_HEADS.people, 200); s.line(); FACTS.filter(f => f.people).forEach(fact);
  for (const t of topicsOf(list)) { s.head(t.name, 190);
    for (const q of t.list) { s.need(s.tall(q.q) + 112); s.line();
      s.fixed(`${QUESTION} ${q.id}`, q.q, undefined, true); s.list(fieldName(q.id, 'v'), ANSWER.label, ANSWER.hint, ANSWERS, '', 170, `${q.id} ${q.q}`);
      s.field(fieldName(q.id, 'text'), WORKS.label, WORKS.hint, '', 2, `${q.id} ${WORKS.label}`); s.field(fieldName(q.id, 'doc'), SHOWS.label, `Such as ${q.show.replace(/^[A-Z](?=[a-z ])/, x => x.toLowerCase())}`, '', 1, `${q.id} ${SHOWS.label}`); s.space(12); } }
  s.head(SELF_HEADS.end, 200); s.line(); FACTS.filter(f => f.end).forEach(fact);
  return s.save();
}
