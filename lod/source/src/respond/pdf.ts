// The management response form as a PDF with fields to fill in on screen. Same content and labels as the Word form.
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFHexString, PDFName, rgb, StandardFonts, type PDFFont, type PDFPage, type PDFTextField } from 'pdf-lib';
import { PRIORITIES, priorityOf } from '../engine/plan';
import type { Case } from '../engine/types';
import type { Logo } from '../logo';
import { bytes, FONTS, LOD_MARK } from '../word/brand';
import { BY, FIELDS, formRows, given, HOW, ON, PROPOSAL, proposal, REC, REF } from './form';
import { fieldOf } from './read';

const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4), 16) / 255);
const INK = hex('18212B'), SLATE = hex('17202A'), BRASS = hex('B9802C'), SOFT = hex('56606B'), RULE = hex('C3C8C4'), WELL = hex('F3F4F2'), PAPER = hex('FBF6E6'), WHITE = rgb(1, 1, 1), PALE = hex('DFE4E9');
const TONE: Record<string, string> = { Urgent: 'F2C5BC', High: 'F6DBC3', Medium: 'F3EBC6', Low: 'D9EACF' };
const PW = 595, PH = 842, L = 48, W = PW - 2 * L, LAB = 130, TOP = 74, END = PH - 58;

export async function responsePdf(c: Case, logo?: Logo | null, o: { until?: string; unanswered?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit); const [text, head] = FONTS(), plainFont = { subset: true, features: { liga: false } };
  const body = await doc.embedFont(text.data, plainFont), bold = await doc.embedFont(text.bold, plainFont), big = await doc.embedFont(head.data, plainFont), helv = await doc.embedFont(StandardFonts.Helvetica), known = new Set(body.getCharacterSet()), type = new Set(helv.getCharacterSet());
  const safe = (s: string, set = known) => [...s.normalize('NFC').replace(/≥\s*/g, 'at least ').replace(/≤\s*/g, 'at most ').replace(/→/g, '–').replace(/[^\S\n]/g, ' ')].map(ch => ch === '\n' || set.has(ch.codePointAt(0)!) ? ch : [...ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].map(x => set.has(x.codePointAt(0)!) ? x : /[\p{L}\p{N}\p{S}]/u.test(x) ? '?' : '').join('')).join('');
  const form = doc.getForm(), pic = await doc.embedPng(bytes((logo ?? LOD_MARK).src)), size = logo ?? LOD_MARK, name = c.partner.name || 'Partner', rows = formRows(c, o.unanswered), mark = `CONFIDENTIAL${c.demo ? ' · INVENTED DATA' : ''}`;
  doc.setTitle(`Management response: ${name}`, { showInWindowTitleBar: true }); doc.setCreator('Lod'); doc.setLanguage('en-GB');
  let p: PDFPage, y = 0, within = ''; const pages: PDFPage[] = [];
  const put = (s: string, x: number, at: number, z: number, f: PDFFont = body, color = INK) => p.drawText(s, { x, y: PH - at, size: z, font: f, color });
  const box = (x: number, at: number, w: number, h: number, color = WELL, border?: typeof INK) => p.drawRectangle({ x, y: PH - at - h, width: w, height: h, color, ...(border ? { borderColor: border, borderWidth: 0.7 } : {}) });
  const rule = (at: number, color = RULE, t = 0.6) => p.drawLine({ start: { x: L, y: PH - at }, end: { x: L + W, y: PH - at }, color, thickness: t });
  const wrap = (s: string, z: number, max: number, f: PDFFont = body) => safe(s).split('\n').flatMap(par => { const out: string[] = []; let line = ''; const wide = (t: string) => f.widthOfTextAtSize(t, z) > max;
    for (let w of par.split(/ +/).filter(Boolean)) { if (line && wide(`${line} ${w}`)) { out.push(line); line = ''; } while (wide(w)) { let n = w.length - 1; while (n > 1 && wide(w.slice(0, n))) n--; out.push(w.slice(0, n)); w = w.slice(n); } line = line ? `${line} ${w}` : w; } return line ? [...out, line] : out; });
  const emblem = (x: number, at: number, mw: number, mh: number) => { const k = Math.min(mw / size.w, mh / size.h); p.drawImage(pic, { x, y: PH - at - size.h * k, width: size.w * k, height: size.h * k }); if (!logo) put('LOD', x + size.w * k + mh * 0.18, at + mh * 0.8, mh * 0.8, big, SLATE); };
  const right = (s: string, at: number, z: number, f: PDFFont) => put(s, L + W - f.widthOfTextAtSize(s, z), at, z, f, SOFT);
  const page = (cover = false) => { p = doc.addPage([PW, PH]); pages.push(p); if (!cover) { emblem(L, 28, 110, 18); right(mark, 41, 8, bold); rule(52); } y = TOP; if (within) { put(`${within}, continued`, L, y - 2, 9, bold, SOFT); y += 6; rule(y); } };
  const need = (h: number) => { if (y + h > END) page(); };
  /** Running text that may go on to the next page. */
  const flow = (s: string, z = 10, f: PDFFont = body, color = INK, x = L) => { for (const t of wrap(s, z, L + W - x, f)) { need(z * 1.4); y += z * 1.4; put(t, x, y - z * 0.35, z, f, color); } };
  const describe = (f: { acroField: { dict: { set: (k: PDFName, v: PDFHexString) => void } } }, s: string) => f.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(s));
  const input = (id: string, label: string, value: string, h: number, lines: number) => { const f: PDFTextField = form.createTextField(id); if (lines > 1) f.enableMultiline(); f.setText(safe(value, type)); f.addToPage(p, { x: L + LAB, y: PH - y - h + 3, width: W - LAB, height: h - 6, font: helv, backgroundColor: PAPER, borderColor: BRASS, borderWidth: 0.7, textColor: INK }); f.setFontSize(lines > 1 ? 9.5 : 10); describe(f, label); };
  const label = (s: string, hint = '') => { put(s, L + 6, y + 14, 9.5, bold); wrap(hint, 7.5, LAB - 14).forEach((t, i) => put(t, L + 6, y + 25 + i * 9.5, 7.5, body, SOFT)); };
  const fixed = (k: string, v: string, fill?: string, strong = false) => { const f = strong ? bold : body, z = strong ? 10.5 : 9.5, ls = wrap(v, z, W - LAB - 12, f), h = Math.max(1, ls.length) * z * 1.35 + 9; need(Math.min(h, 200)); if (y + h > END) { ls.splice(Math.floor((END - y - 22) / (z * 1.35)), Infinity, '…'); return row(ls, z, f, k, fill); } row(ls, z, f, k, fill); };
  const row = (ls: string[], z: number, f: PDFFont, k: string, fill?: string) => { const h = Math.max(1, ls.length) * z * 1.35 + 9; box(L, y, LAB - 4, h); if (fill) box(L + LAB, y, W - LAB, h, hex(fill)); label(k); ls.forEach((t, i) => put(t, L + LAB + 6, y + 14 + i * z * 1.35, z, f)); y += h; rule(y); };
  const field = (id: string, k: string, hint: string, value: string, lines: number, tip = `${k}. ${hint}`) => { const h = Math.max(lines * 13 + 14, hint ? 21 + wrap(hint, 7.5, LAB - 14).length * 9.5 : 0, 27); need(h); box(L, y, LAB - 4, h); label(k, hint); input(id, tip, value, h, lines); y += h; rule(y); };

  page(true); emblem(L, 30, 190, 50); right(mark, 58, 8.5, bold);
  const title = [name, c.contribution.title].filter(Boolean).join(': '), sub = [...wrap(title, 13, W).slice(0, 3), ...(c.demo ? ['Example with invented data.'] : [])]; box(0, 96, PW, 74 + sub.length * 18, SLATE); put('Management response', L, 140, 32, big, WHITE); sub.forEach((t, i) => put(t, L, 163 + i * 18, 13, body, PALE)); y = 96 + 74 + sub.length * 18; p!.drawRectangle({ x: 0, y: PH - y - 4, width: PW, height: 4, color: BRASS }); y += 18;
  flow(`The review led to ${rows.length} ${rows.length === 1 ? 'recommendation' : 'recommendations'}. Please say what you will do about ${rows.length === 1 ? 'it' : 'each one'}, who is responsible and by when. Your answers become part of the action plan.`, 10.5); y += 4;
  for (const h of HOW) { need(16); put('•', L + 2, y + 11, 10, bold, BRASS); flow(h, 10, body, INK, L + 14); y += 2; } y += 10; rule(y);
  if (o.until) fixed('Please answer by', o.until, undefined, true);
  field('by', BY.label, 'Name and function', '', 1); field('on', ON.label, '', '', 1); fixed(REF, c.id); y += 6;

  let last = '';
  for (const { a, f } of rows) {
    if (f.id !== last) { last = f.id; if (y > END - 330) page(); else y += 12;
      const ls = wrap(`${f.id} ${f.title}`, 18, W, big); for (const t of ls) { y += 22; put(t, L, y - 4, 18, big); } rule(y + 3, BRASS, 1.5); y += 9;
      flow(f.condition || '–'); if (f.criteria) { y += 3; flow(`What it should be: ${f.criteria}`); } if (f.consequence) { y += 3; flow(`Consequence: ${f.consequence}`); } y += 10; }
    const pr = priorityOf(c, a), now = given(a), prop = proposal(a), tall = wrap(a.text, 10.5, W - LAB - 12, bold).length * 14 + 9;
    // The recommendation stays together with its first fields.
    need(Math.min(tall + 170, END - TOP)); rule(y); within = a.id;
    fixed(`${REC} ${a.id}`, a.text || '–', undefined, true); if (pr) fixed('Priority', `${pr}. ${PRIORITIES.find(x => x.id === pr)!.text}`, TONE[pr]); if (prop) fixed(PROPOSAL, prop);
    for (const x of FIELDS) {
      const id = fieldOf(a.id, x.key), tip = `${a.id} ${x.label}. ${x.hint}`;
      if (x.key !== 'view') { field(id, x.label, x.hint, now[x.key], x.lines, tip); continue; }
      const h = 36; need(h); box(L, y, LAB - 4, h); label(x.label, x.hint); const d = form.createDropdown(id); d.addOptions(['Agree', 'Agree in part', 'Disagree']); if (now.view) d.select(now.view); d.addToPage(p!, { x: L + LAB, y: PH - y - h + 5, width: 170, height: h - 10, font: helv, backgroundColor: PAPER, borderColor: BRASS, borderWidth: 0.7, textColor: INK }); d.setFontSize(10); describe(d, tip); y += h; rule(y);
    }
    y += 18; within = '';
  }
  pages.forEach((q, i) => { p = q; put(safe(`Management response: ${name}`).slice(0, 90), L, PH - 28, 8, body, SOFT); right(`${i + 1} of ${pages.length}`, PH - 28, 8, body); });
  form.updateFieldAppearances(helv); return doc.save();
}
