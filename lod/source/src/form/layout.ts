// The paper form. A page is a pure function of its descriptor, and the descriptor is printed on the page as a code.
// The reader decodes it, lays the page out again and knows where every box is. Units: PDF points, origin at the top left of A4.
import { ORG_TYPES, SUPPORT_TYPES, type DacType } from '../engine/dac';
import { applies, controlState } from '../engine/assess';
import { CONTEXT_FACTORS, ELIGIBILITY, engType, FIN_INPUTS, GATE, MUSTS, typesFor } from '../engine/defaults';
import { DEEP, DEEP_AREA, deepInScope, deepState, LEVELS, VERDICTS, type DeepArea } from '../engine/deep';
import { evaluate } from '../engine/decide';
import { CONTROL, CONTROLS, DOMAIN, DOMAINS } from '../engine/library';
import type { Case } from '../engine/types';
import { WIDTHS } from './metrics';

export const PAGE = { w: 595, h: 842 };
/** Centres of the four corner marks: top left, top right, bottom right, bottom left. */
export const MARKS: [number, number][] = [[32, 32], [563, 32], [563, 810], [32, 810]];
export const MARK = 18, BOX = 11, DOCS = 12;
/** The code: 64 cells in one row. */
export const CODE = { x: 169.5, y: 24, cell: 4, h: 10, bits: 64 };

export const KINDS = ['cover', 'basics', 'docs', 'gate', 'context', 'controls', 'budget', 'finance'] as const;
/** Pages for sub-topics came later and have no number of their own: they travel as a controls page whose first control is 127. */
export type Kind = (typeof KINDS)[number] | 'deep';
const DEEP_MARK = 127;
/** There is room for 126 controls in the code of a page. Those that came later travel as a page of basics whose first number is 2, four bits for each control. */
const FIRST_ROOM = 126, LATER = 2;
const later = (id: string) => CONTROLS.findIndex(c => c.id === id) - FIRST_ROOM + 1;
export interface Desc { kind: Kind; ids: string[] }

export interface Rect { x: number; y: number; w: number; h: number }
export interface Option { value: string; label: string; x: number; y: number }
/** Boxes that answer one question. */
export interface Group { id: string; label: string; multi: boolean; options: Option[] }
/** A place to write. */
export interface Write { id: string; label: string; rect: Rect; kind: 'text' | 'long' | 'number' | 'date' }
export type Ink = { t: 'text'; x: number; y: number; s: string; size: number; bold?: boolean; tone?: 'soft' | 'white' } | { t: 'fill'; rect: Rect; tone: 'dark' | 'band' } | { t: 'line'; x: number; y: number; w: number };
export interface Layout { desc: Desc; groups: Group[]; writes: Write[]; ink: Ink[]; bottom: number }

const L = 48, R = 547, W = R - L, TOP = 57, BOTTOM = 802;

/** Only characters the built-in PDF font can show. */
export const plain = (s: string) => s.replace(/≥\s*/g, 'at least ').replace(/≤\s*/g, 'at most ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/→/g, '->').normalize('NFC')
  .replace(/[^\x20-\x7e\xa0-\xff–—…€•]/g, ch => ch.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || '?');
export const width = (s: string, size: number, bold = false) => { const t = bold ? WIDTHS.b : WIDTHS.r; let n = 0; for (const ch of s) n += t[ch.charCodeAt(0) - 32] ?? 600; return n * size / 1000; };
export function wrap(s: string, size: number, max: number, bold = false): string[] {
  const out: string[] = []; let line = '';
  for (const w of plain(s).split(/\s+/)) { const next = line ? line + ' ' + w : w; if (line && width(next, size, bold) > max) { out.push(line); line = w; } else line = next; }
  return line ? [...out, line] : out;
}

class Pen {
  y = TOP; ink: Ink[] = []; groups: Group[] = []; writes: Write[] = [];
  text(s: string, x: number, y: number, size: number, o: { bold?: boolean; tone?: 'soft' | 'white' } = {}) { this.ink.push({ t: 'text', x, y, s: plain(s), size, ...o }); }
  para(s: string, size: number, o: { x?: number; max?: number; bold?: boolean; tone?: 'soft'; gap?: number } = {}) {
    for (const l of wrap(s, size, o.max ?? W, o.bold)) { this.text(l, o.x ?? L, this.y + size, size, o); this.y += size * 1.25; }
    this.y += o.gap ?? 3;
  }
  band(s: string) { this.ink.push({ t: 'fill', rect: { x: L, y: this.y, w: W, h: 15 }, tone: 'band' }); this.text(s, L + 5, this.y + 11, 9.5, { bold: true }); this.y += 20; }
  write(id: string, label: string, rect: Rect, kind: Write['kind'] = 'text') { this.writes.push({ id, label, rect, kind }); }
  /** A box with its words to the right. x, y is the top left of the box. */
  box(g: Group, value: string, label: string, x: number, y: number, show = true, size = 8.3, max = 200) {
    g.options.push({ value, label, x, y });
    if (show) wrap(label, size, max).forEach((l, i) => this.text(l, x + BOX + 5, y + 8.8 + i * (size + 1), size));
  }
  group(id: string, label: string, multi = false): Group { const g = { id, label, multi, options: [] as Option[] }; this.groups.push(g); return g; }
  field(id: string, label: string, x: number, w: number, h = 21, kind: Write['kind'] = 'text') { this.text(label, x, this.y + 8, 8.3, { bold: true }); this.write(id, label, { x, y: this.y + 11, w, h }, kind); }
}

const EVIDENCE: [string, string][] = [['verified', 'I read the documents and tested them'], ['partly', 'I saw some of the evidence'], ['asserted', 'The partner told me'], ['notprovided', 'I asked, but got nothing'], ['scope', 'I could not test it *'], ['na', 'It does not apply to this partner *']];
const TIER = { floor: 'FLOOR CONTROL: must hold on its own', critical: 'CRITICAL CONTROL', standard: '' };

function control(p: Pen, id: string, first: boolean) {
  const c = CONTROL[id];
  if (first) p.band(DOMAIN[c.domain].name);
  p.text(`${id}  ${c.title}`, L, p.y + 9.5, 10, { bold: true });
  if (TIER[c.tier]) p.text(TIER[c.tier], R - width(TIER[c.tier], 7, true), p.y + 9, 7, { bold: true });
  p.y += 13;
  p.para(c.question, 9.2, { gap: 1 });
  p.para(`Ask for: ${c.evidence}`, 7.5, { tone: 'soft', gap: 4 });
  const ev = p.group(`c:${id}:ev`, `${id} What did you see?`);
  EVIDENCE.forEach(([v, l], i) => p.box(ev, v, l, L + (i % 3) * 168, p.y + Math.floor(i / 3) * 16));
  p.y += 33;
  const X1 = R - 72, X2 = R - 26, d = p.group(`c:${id}:d`, `${id} On paper`), o = p.group(`c:${id}:o`, `${id} In practice`);
  if (c.last) p.para(`Ask: ${c.last}`, 7.8, { gap: 3 });
  if (c.parts) {
    const said: [string, string][] = [['yes', 'Yes'], ['part', 'Partly'], ['no', 'No'], ['na', 'Not rel.']], x = (i: number) => R - 137 + i * 42;
    p.text('Is it in place?', L, p.y + 7, 7.5, { bold: true }); said.forEach(([, s], i) => p.text(s, x(i) + BOX / 2 - width(s, 7.2, true) / 2, p.y + 7, 7.2, { bold: true })); p.y += 10;
    for (const y of c.parts) { const ls = wrap(y.text, 8.3, 340), h = Math.max(14, ls.length * 9.6 + 3.5), g = p.group(`c:${id}:${y.key}`, `${id} ${y.text}`); p.ink.push({ t: 'line', x: L, y: p.y, w: W }); ls.forEach((l, i) => p.text(l, L + 2, p.y + 9.9 + i * 9.6, 8.3)); said.forEach(([v, s], i) => p.box(g, v, s, x(i), p.y + (h - BOX) / 2, false)); p.y += h; }
    p.y += 4;
  }
  const two = !!c.paper && !!c.practice;
  p.text(two ? 'What do the rules say?' : 'Which description fits? One box in each column.', L, p.y + 7, 7.5, { bold: true });
  if (!two) p.text('On paper', X1 + BOX / 2 - width('On paper', 7.5, true) / 2, p.y + 7, 7.5, { bold: true }); if (!two) p.text('In practice', X2 + BOX / 2 - width('In practice', 7.5, true) / 2, p.y + 7, 7.5, { bold: true });
  p.y += 10;
  const row = (n: string, s: string) => { const ls = wrap(s, 8.3, X1 - L - 26); const h = Math.max(14, ls.length * 9.6 + 3.5); p.ink.push({ t: 'line', x: L, y: p.y, w: W }); p.text(n, L + 2, p.y + 10, 9, { bold: true }); ls.forEach((l, i) => p.text(l, L + 16, p.y + 9.9 + i * 9.6, 8.3)); const y = p.y + (h - BOX) / 2; p.y += h; return y; };
  if (two) {
    c.paper!.forEach((l, i) => { const y = row(String(i + 1), l), v = String(i + 1); p.box(d, v, v, X2, y, false); });
    p.y += 4; p.text('What did your test and interviews show?', L, p.y + 7, 7.5, { bold: true }); p.y += 10;
    c.practice!.forEach((l, i) => { const y = row(String(i + 1), l), v = String(i + 1); p.box(o, v, v, X2, y, false); });
  } else c.levels.forEach((l, i) => { const y = row(String(i + 1), l), v = String(i + 1); p.box(d, v, v, X1, y, false); p.box(o, v, v, X2, y, false); });
  p.box(o, 'nt', 'Too new to test in practice', X2, row('', 'Too new to test in practice'), false);
  p.y += 4;
  if (c.unit) {
    const n = (k: string, s: string, x: number) => { p.text(s, x, p.y + 13, 7.5, { bold: true }); const w = width(s, 7.5, true) + 5; p.write(`c:${id}:${k}`, `${id} ${s}`, { x: x + w, y: p.y, w: 42, h: 19 }, 'number'); return x + w + 54; };
    p.para(`Your test. Count: ${c.unit}.`, 7.5, { tone: 'soft', gap: 1 });
    let x = n('of', 'How many in all', L); x = n('n', 'Tested', x); x = n('bad', 'Failed', x); p.text('Why', x, p.y + 13, 7.5, { bold: true }); p.write(`c:${id}:what`, `${id} Why they failed`, { x: x + 21, y: p.y, w: R - x - 21, h: 19 }); p.y += 23;
  }
  if (c.tier !== 'standard') {
    p.text('Asked separately (role)', L, p.y + 13, 7.5, { bold: true }); p.write(`c:${id}:a`, `${id} First person asked, role`, { x: L + 90, y: p.y, w: 120, h: 19 }); p.write(`c:${id}:b`, `${id} Second person asked, role`, { x: L + 218, y: p.y, w: 120, h: 19 });
    p.text('Same answer?', L + 348, p.y + 13, 7.5, { bold: true }); const g = p.group(`c:${id}:same`, `${id} Did they give the same answer?`); p.box(g, 'yes', 'Yes', L + 404, p.y + 4); p.box(g, 'no', 'No', L + 450, p.y + 4); p.y += 23;
  }
  p.text('Document no.', L, p.y + 13, 7.5, { bold: true });
  const docs = p.group(`c:${id}:doc`, `${id} Documents`, true);
  for (let i = 1; i <= DOCS; i++) p.box(docs, String(i), String(i), L + 54 + (i - 1) * 27, p.y + 4.5, true, 7.5);
  p.text('Page', L + 382, p.y + 13, 7.5, { bold: true });
  p.write(`c:${id}:page`, `${id} Page or section`, { x: L + 403, y: p.y, w: W - 403, h: 19 });
  p.y += 22;
  p.text('What you saw,', L, p.y + 9, 7.5, { bold: true }); p.text('or why (*)', L, p.y + 18, 7.5, { bold: true });
  p.write(`c:${id}:obs`, `${id} What you saw, or why`, { x: L + 54, y: p.y, w: W - 54, h: 25 }, 'long');
  p.y += 33;
}

/** Room for the summary on the last page of a sub-topic. */
const TAIL = 34, MARKS_X = [0, 1, 2, 3].map(i => R - 150 + i * 42);
function deepTop(p: Pen, a: DeepArea, no: number) {
  p.band(DOMAIN[a.domain].name); p.para(a.title + (no > 1 ? ' (continued)' : ''), 14, { bold: true, gap: 3 });
  if (no === 1) { p.para(a.why, 8.6, { gap: 2 }); p.para(`Talk to: ${a.who}`, 7.4, { tone: 'soft', gap: 0 }); p.para(`Ask to see: ${a.see}`, 7.4, { tone: 'soft', gap: 6 }); }
  VERDICTS.forEach((v, i) => { const s = v.value === 'na' ? 'Not rel.' : v.label; p.text(s, MARKS_X[i] + BOX / 2 - width(s, 7.2, true) / 2, p.y + 7, 7.2, { bold: true }); }); p.y += 10;
}
function deepItem(p: Pen, a: DeepArea, i: number) {
  const q = a.qs[i], g = p.group(`d:${a.id}:${q.key}`, q.q), y = p.y; p.ink.push({ t: 'line', x: L, y, w: W }); p.text(String(i + 1), L, y + 13, 9.6, { bold: true });
  VERDICTS.forEach((v, k) => p.box(g, v.value, v.label, MARKS_X[k], y + 5, false)); p.y += 3;
  p.para(q.q, 9.6, { x: L + 16, max: 325, bold: true, gap: 3 }); p.y = Math.max(p.y, y + 21);
  for (const x of q.points) p.para(`- ${x.q} (${x.look})`, 7.6, { x: L + 16, max: W - 16, tone: 'soft', gap: 0.5 });
  p.write(`d:${a.id}:${q.key}:note`, `Notes: ${q.q}`, { x: L + 16, y: p.y + 2, w: W - 16, h: 34 }, 'long'); p.y += 42;
}
function deepLevels(p: Pen, a: DeepArea) {
  p.text('Which level fits?', L, p.y + 8, 8.3, { bold: true }); p.y += 12; const g = p.group(`d:${a.id}:level`, `${a.title}: level`);
  a.levels.forEach((l, i) => { const ls = wrap(`${LEVELS[i]}. ${l}`, 8, W - 36); p.text(String(i + 1), L + 2, p.y + 9, 9, { bold: true }); p.box(g, String(i + 1), `${i + 1}, ${LEVELS[i]}`, L + 14, p.y, false); ls.forEach((x, k) => p.text(x, L + 32, p.y + 8.8 + k * 9.4, 8)); p.y += Math.max(14.5, ls.length * 9.4 + 4); });
  p.y += 4; p.text('Summary', L, p.y + 10, 8.3, { bold: true }); p.write(`d:${a.id}:sum`, `${a.title}: summary`, { x: L + 54, y: p.y, w: W - 54, h: 26 }, 'long'); p.y += TAIL - 4;
}
const plans = new Map<string, number[][]>();
/** What goes on each page: question numbers, and -1 for the levels and the summary. Found by drawing until a page is full. */
function deepPlan(id: string): number[][] {
  const old = plans.get(id); if (old) return old; const a = DEEP_AREA[id], out: number[][] = [[]]; let p = new Pen(); deepTop(p, a, 1);
  const draw = (i: number) => i < 0 ? deepLevels(p, a) : deepItem(p, a, i);
  for (const i of [...a.qs.keys(), -1]) { draw(i); if (p.y > BOTTOM) { out.push([]); p = new Pen(); deepTop(p, a, out.length); draw(i); } out.at(-1)!.push(i); }
  plans.set(id, out); return out;
}
export const deepPages = (id: string): Desc[] => deepPlan(id).map((_, i) => ({ kind: 'deep' as const, ids: [id, String(i + 1)] }));

const yes = [['yes', 'Yes'], ['no', 'No']] as const;
const BUILD: Record<Kind, (p: Pen, ids: string[]) => void> = {
  cover(p) {
    p.para('Partner control assessment', 24, { bold: true, gap: 4 }); p.para('Paper form', 14, { tone: 'soft', gap: 18 });
    p.para('How to fill it in', 14, { bold: true, gap: 6 });
    for (const s of ['Use a black or blue pen. Put a clear cross in the box.', 'Wrong box? Fill it in completely, then put a cross in the right one.', 'Write inside the frames, in capital letters if you can. Leave the corner marks and the code at the top of each page free.',
      'Give each document you rely on a number, on the page “Documents”. Then cross that number wherever you use it.', 'You can also fill in this file on a computer. What you type is then read exactly as you wrote it.']) { p.text('•', L, p.y + 11, 11); p.para(s, 11, { x: L + 14, max: W - 14, gap: 6 }); }
    p.y += 12; p.para('How to get it into Lod', 14, { bold: true, gap: 6 });
    for (const [i, s] of ['Scan the pages to PDF, or take a sharp photo of each page. All four corner marks must be visible. The order does not matter, and pages may be missing.', 'Open Lod and choose Paper form, then Upload.',
      'Check what Lod has read. Crosses are read automatically. Handwriting is shown as a picture, and you type it in.'].entries()) { p.text(`${i + 1}.`, L, p.y + 11, 11, { bold: true }); p.para(s, 11, { x: L + 14, max: W - 14, gap: 6 }); }
    p.y += 12; p.para('Keep it safe', 14, { bold: true, gap: 6 });
    p.para('A filled-in form can be sensitive. Store and destroy it as your organisation requires. Never write down the identity of a survivor or whistleblower.', 11);
  },
  basics(p, [no]) {
    if (no === TYPES) return types(p);
    p.para('The basics', 18, { bold: true, gap: 8 });
    const pair = (a: [string, string, Write['kind']?], b?: [string, string, Write['kind']?]) => { p.field(a[0], a[1], L, b ? 240 : W, 21, a[2]); if (b) p.field(b[0], b[1], L + 259, 240, 21, b[2]); p.y += 40; };
    p.band('The assessment');
    const t = p.group('type', 'Type of assessment'); typesFor().filter(e => e.id !== 'spot').forEach((e, i) => p.box(t, e.id, e.label, L + (i % 3) * 168, p.y)); p.y += 24;
    pair(['controller', 'Your name (controller)'], ['date', 'Date (year-month-day)', 'date']);
    p.band('The partner');
    pair(['name', 'Legal name'], ['legalForm', 'Legal form']);
    p.field('country', 'Country of registration', L, 240); p.text('Country rules to include', L + 259, p.y + 8, 8.3, { bold: true });
    const o = p.group('overlay', 'Country rules to include'); p.box(o, 'Rwanda', 'Rwanda', L + 259, p.y + 16); p.box(o, 'None', 'None', L + 340, p.y + 16); p.y += 40;
    p.field('ownership', 'Who owns and controls the partner?', L, W, 40, 'long'); p.y += 60;
    p.band('The money');
    pair(['title', 'Name of the contribution'], ['ceiling', 'Largest amount (ceiling)', 'number']); pair(['currency', 'Currency'], ['donorAnnual', 'Grant per year', 'number']); p.field('partnerIncome', "Partner's total income per year", L, 240, 21, 'number'); p.y += 42;
    p.band('What will the partner do with it?');
    p.text('Pass money on to other organisations?', L, p.y + 9, 9); const f = p.group('fwd', 'Pass money on to other organisations?'); yes.forEach(([v, l], i) => p.box(f, v, l, L + 200 + i * 50, p.y)); p.y += 20;
    const m = p.group('mod', 'What the partner will do', true);
    ([['procurement', 'Buy a lot: tenders, construction, large purchases'], ['mobile', 'Pay out cash or mobile money'], ['delivery', 'Hand out goods or build things for people'], ['mfi', 'Work as a licensed financial institution']] as const).forEach(([v, l], i) => p.box(m, v, l, L + (i % 2) * 259, p.y + Math.floor(i / 2) * 18, true, 8.3, 230)); p.y += 36;
  },
  docs(p) {
    p.para('Documents', 18, { bold: true, gap: 4 }); p.para('What do you rely on? Give each document a line here, and use its number on the other pages. Interviews and site visits count too.', 10, { tone: 'soft', gap: 12 });
    for (let i = 1; i <= DOCS; i++) { p.text(String(i), L + 4, p.y + 21, 14, { bold: true }); p.write(`doc:${i}`, `Document ${i}`, { x: L + 30, y: p.y, w: W - 30, h: 32 }); p.y += 48; }
  },
  gate(p) {
    p.para('Basic requirements', 18, { bold: true, gap: 4 }); p.para('Only for appraisals. Every one must be met. A single "no" means the recommendation is rejection.', 10, { tone: 'soft', gap: 12 });
    for (const g of GATE) { p.para(g.label, 10, { bold: true, gap: 4 }); const k = p.group(`g:${g.id}`, g.label.split(': ')[0]); ([...yes, ['pending', 'Not yet'], ...(g.na ? [['na', 'Does not apply *']] : [])] as string[][]).forEach(([v, l], i) => p.box(k, v, l, L + i * 80, p.y)); p.y += 18; p.write(`g:${g.id}:note`, `Note: ${g.label.split(': ')[0]}`, { x: L, y: p.y, w: W, h: 24 }); p.y += 38; }
    p.para('* Write why.', 8.5, { tone: 'soft' });
  },
  context(p) {
    p.para('Context risk', 18, { bold: true, gap: 2 }); p.para('How exposed is the money before you look at the partner\'s own controls? If you don\'t know, write why. It then counts as high.', 9.2, { tone: 'soft', gap: 6 });
    CONTEXT_FACTORS.forEach((f, n) => {
      p.text(`${n + 1}. ${f.label}`, L, p.y + 9, 9.2, { bold: true }); p.y += 14; const g = p.group(`x:${f.id}`, f.label);
      [...f.levels, "I don't know"].forEach((l, i) => p.box(g, i < 4 ? String(i + 1) : 'unknown', l, L + i * 100, p.y, true, 7.4, 80));
      p.y += 21; p.write(`x:${f.id}:note`, `Note: ${f.label}`, { x: L, y: p.y, w: W, h: 15 }); p.y += 21.5;
    });
  },
  controls(p, ids) { ids.forEach((id, i) => { if (i) { p.y -= 2; } control(p, id, !i || CONTROL[id].domain !== CONTROL[ids[i - 1]].domain); }); },
  deep(p, [id, no]) { const a = DEEP_AREA[id]; deepTop(p, a, Number(no)); for (const i of deepPlan(id)[Number(no) - 1]) if (i < 0) deepLevels(p, a); else deepItem(p, a, i); },
  budget(p) {
    p.para('Budget', 18, { bold: true, gap: 8 }); p.band('Is any of this in the budget?');
    p.text('Amount', L + 330, p.y + 6, 7.5, { bold: true }); p.text('Budget line', L + 418, p.y + 6, 7.5, { bold: true }); p.y += 11;
    for (const e of ELIGIBILITY) { wrap(e.label, 8.6, 218).forEach((l, i, a) => p.text(l, L, p.y + (a.length > 1 ? 9 : 14) + i * 10, 8.6)); const g = p.group(`b:${e.id}`, e.label); yes.forEach(([v, l], i) => p.box(g, v, l, L + 232 + i * 46, p.y + 5)); p.write(`b:${e.id}:amount`, `Amount: ${e.label}`, { x: L + 330, y: p.y, w: 80, h: 21 }, 'number'); p.write(`b:${e.id}:ref`, `Budget line: ${e.label}`, { x: L + 418, y: p.y, w: W - 418, h: 21 }); p.y += 29; }
    p.y += 8; p.band('Are these lines there?');
    for (const e of MUSTS) { p.text(e.label, L, p.y + 9, 8.6); const g = p.group(`m:${e.id}`, e.label); [...yes, ['na', 'Does not apply']].forEach(([v, l], i) => p.box(g, v, l, L + 300 + i * 50, p.y, true, 8.3, 90)); p.y += 22; }
  },
  finance(p) {
    p.para('Financial health', 18, { bold: true, gap: 4 }); p.para('Fill in the figures you have, all in the same currency. Leave the rest empty.', 10, { tone: 'soft', gap: 10 });
    FIN_INPUTS.forEach(f => { p.text(f.label, L, p.y + 14, 9.5); p.write(`f:${f.id}`, f.label, { x: L + 330, y: p.y, w: W - 330, h: 21 }, 'number'); p.y += 30; });
  },
};

/** The second page of the basics: what the partner is, and what kind of support it gets. */
export const TYPES = 'types';
function types(p: Pen) {
  p.para('The partner and the support', 18, { bold: true, gap: 4 }); p.para('The names, codes and groups follow the OECD Development Assistance Committee (DAC). Cross one box in each part.', 10, { tone: 'soft', gap: 10 });
  const part = (title: string, id: string, list: DacType[], about: boolean) => {
    p.band(title); const g = p.group(id, title);
    for (const name of new Set(list.map(x => x.group))) {
      p.text(name, L, p.y + 8, 8.3, { bold: true }); p.y += 12; const own = list.filter(x => x.group === name), say = (x: DacType) => x.code === 'other' ? x.name : `${x.code}  ${x.name}`;
      if (about) for (const x of own) { p.box(g, x.code, say(x), L, p.y, true, 8.3, 470); p.y += 14; }
      else { own.forEach((x, i) => p.box(g, x.code, say(x), L + (i % 2) * 259, p.y + Math.floor(i / 2) * 15, true, 7.8, 236)); p.y += Math.ceil(own.length / 2) * 15; }
      p.y += 3;
    }
    p.y += 6;
  };
  part('Type of organisation', 'org', ORG_TYPES, false); part('Type of support', 'support', SUPPORT_TYPES, true);
  p.para('An NGO is international if it is organised on an international level. A national NGO is donor country-based or developing country-based, after the country where it is based and works. Core support (B01) is used at the partner\'s own discretion. A project (C01) has agreed objectives, activities, time and budget. Lod explains each choice on screen.', 8.5, { tone: 'soft' });
}

const cache = new Map<string, Layout>();
export function layout(desc: Desc): Layout {
  const key = desc.kind + desc.ids.join(); let l = cache.get(key);
  if (!l) { const p = new Pen(); BUILD[desc.kind](p, desc.ids); l = { desc, groups: p.groups, writes: p.writes, ink: p.ink, bottom: p.y }; cache.set(key, l); }
  return l;
}

/** Changes when a page's questions or positions change, so an outdated printout is refused rather than misread. */
export function signature(l: Layout): number {
  const s = JSON.stringify([l.groups.map(g => [g.id, g.options.map(o => [o.value, Math.round(o.x * 2), Math.round(o.y * 2)])]), l.writes.map(w => [w.id, Math.round(w.rect.x), Math.round(w.rect.y)]), l.desc.kind === 'deep' ? DEEP_AREA[l.desc.ids[0]].levels : l.desc.kind !== 'controls' ? [] : l.desc.ids.map(id => [CONTROL[id].question, CONTROL[id].paper ?? CONTROL[id].levels, CONTROL[id].practice, CONTROL[id].parts])]);
  return hash(s) & 0xfff;
}
export function hash(s: string): number { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h ^ (h >>> 15)) >>> 0; }
/** 1–4095 for a form printed for one assessment; 0 for a blank form. */
export const caseTag = (id?: string) => id ? hash(id) % 4095 + 1 : 0;

function crc16(bits: number[]) { let c = 0xffff; for (const b of bits) { const x = ((c >>> 15) & 1) ^ b; c = (c << 1) & 0xffff; if (x) c ^= 0x1021; } return c; }
const push = (a: number[], v: number, n: number) => { for (let i = n - 1; i >= 0; i--) a.push((v >>> i) & 1); };
const take = (a: number[], at: number, n: number) => a.slice(at, at + n).reduce((s, b) => s * 2 + b, 0);
export function encode(d: Desc, tag: number): number[] {
  const b: number[] = [], far = d.kind === 'deep';
  if (d.kind === 'controls' && later(d.ids[0]) > 0) { push(b, KINDS.indexOf('basics'), 3); push(b, LATER, 7); for (let i = 0; i < 3; i++) push(b, d.ids[i] ? later(d.ids[i]) : 0, 4); push(b, 0, 2); push(b, signature(layout(d)), 12); push(b, tag, 12); push(b, crc16(b), 16); return b; }
  push(b, KINDS.indexOf(d.kind === 'deep' ? 'controls' : d.kind), 3);
  if (far) { push(b, DEEP_MARK, 7); push(b, DEEP.findIndex(a => a.id === d.ids[0]) * 8 + Number(d.ids[1]), 14); }
  else for (let i = 0; i < 3; i++) push(b, d.ids[i] === TYPES ? 1 : d.ids[i] ? CONTROLS.findIndex(c => c.id === d.ids[i]) + 1 : 0, 7);
  push(b, signature(layout(d)), 12); push(b, tag, 12); push(b, crc16(b), 16); return b;
}
export type Decoded = { desc: Desc; tag: number } | 'outdated' | null;
export function decode(b: number[]): Decoded {
  if (b.length !== CODE.bits || crc16(b.slice(0, 48)) !== take(b, 48, 16)) return null;
  const kind = KINDS[take(b, 0, 3)], idx = [3, 10, 17].map(i => take(b, i, 7)).filter(Boolean);
  if (kind === 'basics' && take(b, 3, 7) === LATER) {
    const ids = [10, 14, 18].map(i => take(b, i, 4)).filter(Boolean).map(i => CONTROLS[FIRST_ROOM + i - 1]?.id), desc: Desc = { kind: 'controls', ids };
    return ids.length && ids.every(Boolean) && signature(layout(desc)) === take(b, 24, 12) ? { desc, tag: take(b, 36, 12) } : 'outdated';
  }
  const second = kind === 'basics' && idx.length === 1 && idx[0] === 1;
  if (!second && (kind === 'controls') !== idx.length > 0) return null;
  let far: Desc | undefined;
  if (kind === 'controls' && idx[0] === DEEP_MARK) { const n = take(b, 10, 14), a = DEEP[n >> 3]; far = a && deepPages(a.id)[(n & 7) - 1]; if (!far) return 'outdated'; }
  else if (idx.some(i => !CONTROLS[i - 1])) return 'outdated';
  const desc: Desc = second ? { kind, ids: [TYPES] } : far ?? { kind, ids: idx.map(i => CONTROLS[i - 1].id) };
  return signature(layout(desc)) === take(b, 24, 12) ? { desc, tag: take(b, 36, 12) } : 'outdated';
}

/** As many controls on a page as fit, at most three. */
export function controlPages(ids: string[]): Desc[] {
  const out: Desc[] = []; let cur: string[] = [];
  for (const id of ids) { const next = [...cur, id]; if (cur.length && (next.length > 3 || later(cur[0]) > 0 !== later(id) > 0 || layout({ kind: 'controls', ids: next }).bottom - 8 > BOTTOM)) { out.push({ kind: 'controls', ids: cur }); cur = [id]; } else cur = next; }
  return cur.length ? [...out, { kind: 'controls', ids: cur }] : out;
}

export type Part = Exclude<Kind, 'cover' | 'docs' | 'deep'>;
/** The sub-topics that can be printed: for one assessment only those that belong to it. */
export function deepChoices(c?: Case, skipAnswered = false): DeepArea[] {
  const ev = c?.engagement.type ? evaluate(c) : null;
  return DEEP.filter(a => (!ev || deepInScope(ev, a)) && !(c && skipAnswered && deepState(c, a).answered >= a.qs.length));
}
/** The pages to print: for one assessment only its own questions, without a case all of them. With sub-topics, the pages go topic by topic: first its controls, then its sub-topics. */
export function formPages(parts: Part[], c?: Case, skipAnswered = false, subs: string[] = []): Desc[] {
  const page = (kind: Kind): Desc => ({ kind, ids: [] }), has = (p: Part) => parts.includes(p), out = [page('cover')];
  if (has('basics')) out.push(page('basics'), { kind: 'basics', ids: [TYPES] });
  if (has('gate') && (!c || !c.engagement.type || engType(c.engagement.type)?.appraisal)) out.push(page('gate'));
  if (has('context')) out.push(page('context'));
  const controls = !has('controls') ? [] : CONTROLS.filter(x => !c || !c.engagement.type || applies(x, c)).filter(x => !(c && skipAnswered) || ['unaddressed', 'out'].includes(controlState(x, c).status));
  const deep = subs.length ? deepChoices(c, skipAnswered).filter(a => subs.includes(a.id)) : [];
  if (controls.length) out.push(page('docs'));
  if (!deep.length) out.push(...controlPages(controls.map(x => x.id)));
  else for (const d of DOMAINS) out.push(...controlPages(controls.filter(x => x.domain === d.code).map(x => x.id)), ...deep.filter(a => a.domain === d.code).flatMap(a => deepPages(a.id)));
  if (has('budget')) out.push(page('budget')); if (has('finance')) out.push(page('finance'));
  return out;
}
