// The page that the PDF forms are drawn on: Lod's look, running text, fixed rows and fields to fill in on screen.
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, PDFHexString, PDFName, rgb, StandardFonts, type PDFFont, type PDFPage, type PDFTextField } from 'pdf-lib';
import type { Logo } from '../logo';
import { fileLook } from '../look';
import { bytes, FONTS, LOD_MARK } from '../word/brand';

const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4), 16) / 255);
const PAPER = hex('FBF6E6'), WHITE = rgb(1, 1, 1);
const PW = 595, PH = 842, L = 48, W = PW - 2 * L, LAB = 130, TOP = 74, END = PH - 58;

export async function sheet(o: { title: string; name: string; lines: string; demo?: boolean; logo?: Logo | null }) {
  const logo = o.logo, look = fileLook(), INK = hex(look.ink), SLATE = hex(look.deep), BRASS = hex(look.accent), SOFT = hex(look.soft), RULE = hex(look.rule), WELL = hex(look.well), PALE = hex(look.pale);
  const doc = await PDFDocument.create(); doc.registerFontkit(fontkit); const [text, head] = FONTS(), plainFont = { subset: true, features: { liga: false } };
  const body = await doc.embedFont(text.data, plainFont), bold = await doc.embedFont(text.bold, plainFont), big = await doc.embedFont(head.data, plainFont), helv = await doc.embedFont(StandardFonts.Helvetica), known = new Set(body.getCharacterSet()), type = new Set(helv.getCharacterSet());
  const safe = (s: string, set = known) => [...s.normalize('NFC').replace(/≥\s*/g, 'at least ').replace(/≤\s*/g, 'at most ').replace(/→/g, '–').replace(/[^\S\n]/g, ' ')].map(ch => ch === '\n' || set.has(ch.codePointAt(0)!) ? ch : [...ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].map(x => set.has(x.codePointAt(0)!) ? x : /[\p{L}\p{N}\p{S}]/u.test(x) ? '?' : '').join('')).join('');
  const form = doc.getForm(), pic = await doc.embedPng(bytes((logo ?? LOD_MARK).src)), size = logo ?? LOD_MARK, mark = `CONFIDENTIAL${o.demo ? ' · INVENTED DATA' : ''}`, about = `${o.title}${o.name ? `: ${o.name}` : ''}`;
  doc.setTitle(about, { showInWindowTitleBar: true }); doc.setCreator('Lod'); doc.setLanguage('en-GB');
  let p: PDFPage, y = 0, within = ''; const pages: PDFPage[] = [];
  const put = (s: string, x: number, at: number, z: number, f: PDFFont = body, color = INK) => p.drawText(s, { x, y: PH - at, size: z, font: f, color });
  const box = (x: number, at: number, w: number, h: number, color = WELL, border?: typeof INK) => p.drawRectangle({ x, y: PH - at - h, width: w, height: h, color, ...(border ? { borderColor: border, borderWidth: 0.7 } : {}) });
  const rule = (at: number, color = RULE, t = 0.6) => p.drawLine({ start: { x: L, y: PH - at }, end: { x: L + W, y: PH - at }, color, thickness: t });
  const wrap = (s: string, z: number, max: number, f: PDFFont = body) => safe(s).split('\n').flatMap(par => { const out: string[] = []; let line = ''; const wide = (t: string) => f.widthOfTextAtSize(t, z) > max;
    for (let w of par.split(/ +/).filter(Boolean)) { if (line && wide(`${line} ${w}`)) { out.push(line); line = ''; } while (wide(w)) { let n = w.length - 1; while (n > 1 && wide(w.slice(0, n))) n--; out.push(w.slice(0, n)); w = w.slice(n); } line = line ? `${line} ${w}` : w; } return line ? [...out, line] : out; });
  const emblem = (x: number, at: number, mw: number, mh: number) => { const k = Math.min(mw / size.w, mh / size.h); p.drawImage(pic, { x, y: PH - at - size.h * k, width: size.w * k, height: size.h * k }); };
  const right = (s: string, at: number, z: number, f: PDFFont) => put(s, L + W - f.widthOfTextAtSize(s, z), at, z, f, SOFT);
  const page = (cover = false) => { p = doc.addPage([PW, PH]); pages.push(p); if (!cover) { emblem(L, logo ? 28 : 30, 110, logo ? 18 : 14); right(mark, 41, 8, bold); rule(52); } y = TOP; if (within) { put(`${within}, continued`, L, y - 2, 9, bold, SOFT); y += 6; rule(y); } };
  const need = (h: number) => { if (y + h > END) page(); };
  /** Running text that may go on to the next page. */
  const flow = (s: string, z = 10, f: PDFFont = body, color = INK, x = L) => { for (const t of wrap(s, z, L + W - x, f)) { need(z * 1.4); y += z * 1.4; put(t, x, y - z * 0.35, z, f, color); } };
  const describe = (f: { acroField: { dict: { set: (k: PDFName, v: PDFHexString) => void } } }, s: string) => f.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(s));
  const input = (id: string, label: string, value: string, h: number, lines: number) => { const f: PDFTextField = form.createTextField(id); if (lines > 1) f.enableMultiline(); f.setText(safe(value, type)); f.addToPage(p, { x: L + LAB, y: PH - y - h + 3, width: W - LAB, height: h - 6, font: helv, backgroundColor: PAPER, borderColor: BRASS, borderWidth: 0.7, textColor: INK }); f.setFontSize(lines > 1 ? 9.5 : 10); describe(f, label); };
  const label = (s: string, hint = '') => { put(s, L + 6, y + 14, 9.5, bold); wrap(hint, 7.5, LAB - 14).forEach((t, i) => put(t, L + 6, y + 25 + i * 9.5, 7.5, body, SOFT)); };
  const fixed = (k: string, v: string, fill?: string, strong = false) => { const f = strong ? bold : body, z = strong ? 10.5 : 9.5, ls = wrap(v, z, W - LAB - 12, f), h = Math.max(1, ls.length) * z * 1.35 + 9; need(Math.min(h, 200)); if (y + h > END) { ls.splice(Math.floor((END - y - 22) / (z * 1.35)), Infinity, '…'); return row(ls, z, f, k, fill); } row(ls, z, f, k, fill); };
  const row = (ls: string[], z: number, f: PDFFont, k: string, fill?: string) => { const h = Math.max(1, ls.length) * z * 1.35 + 9; box(L, y, LAB - 4, h); if (fill) box(L + LAB, y, W - LAB, h, hex(fill)); label(k); ls.forEach((t, i) => put(t, L + LAB + 6, y + 14 + i * z * 1.35, z, f)); y += h; rule(y); };
  const field = (id: string, k: string, hint: string, value: string, lines: number, tip = `${k}. ${hint}`) => { const h = Math.max(lines * 13 + 14, hint ? 21 + wrap(hint, 7.5, LAB - 14).length * 9.5 : 0, 27); need(h); box(L, y, LAB - 4, h); label(k, hint); input(id, tip, value, h, lines); y += h; rule(y); };
  const list = (id: string, k: string, hint: string, options: string[], value: string, width: number, tip = `${k}. ${hint}`) => { const h = Math.max(36, hint ? 21 + wrap(hint, 7.5, LAB - 14).length * 9.5 : 0); need(h); box(L, y, LAB - 4, h); label(k, hint); const d = form.createDropdown(id); d.addOptions(options); if (value) d.select(value); d.addToPage(p!, { x: L + LAB, y: PH - y - 31, width, height: 26, font: helv, backgroundColor: PAPER, borderColor: BRASS, borderWidth: 0.7, textColor: INK }); d.setFontSize(10); describe(d, tip); y += h; rule(y); };

  page(true); emblem(L, logo ? 30 : 36, 190, logo ? 50 : 36); right(mark, 58, 8.5, bold);
  const sub = [...wrap(o.lines, 13, W).slice(0, 3), ...(o.demo ? ['Example with invented data.'] : [])]; box(0, 96, PW, 74 + sub.length * 18, SLATE); put(o.title, L, 138, 27, big, WHITE); sub.forEach((t, i) => put(t, L, 163 + i * 18, 13, body, PALE)); y = 96 + 74 + sub.length * 18; p!.drawRectangle({ x: 0, y: PH - y - 4, width: PW, height: 4, color: hex(look.mark) }); y += 18;
  return {
    flow, fixed, field, list,
    space: (h: number) => { y += h; }, line: () => rule(y), need: (h: number) => need(Math.min(h, END - TOP)),
    points: (xs: string[]) => { for (const h of xs) { need(16); put('•', L + 2, y + 11, 10, bold, BRASS); flow(h, 10, body, INK, L + 14); y += 2; } },
    /** A heading that keeps `room` below it. */
    head: (t: string, room: number) => { if (y > END - room) page(); else y += 12; for (const x of wrap(t, 16, W, big)) { y += 22; put(x, L, y - 4, 16, big); } rule(y + 3, BRASS, 1.5); y += 9; },
    /** How high a fixed row with strong text will be. */
    tall: (s: string) => wrap(s, 10.5, W - LAB - 12, bold).length * 14 + 9,
    /** What the page breaks belong to, for the line “continued”. */
    within: (s: string) => { within = s; },
    save: () => { pages.forEach((q, i) => { p = q; put(safe(about).slice(0, 90), L, PH - 28, 8, body, SOFT); right(`${i + 1} of ${pages.length}`, PH - 28, 8, body); }); form.updateFieldAppearances(helv); return doc.save(); },
  };
}
