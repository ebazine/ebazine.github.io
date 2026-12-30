// Draws the paper form. The same file can be printed, or filled in on screen.
import { PDFDocument, PDFName, PDFString, rgb, StandardFonts, type PDFObject, type PDFPage, type PDFRef } from 'pdf-lib';
import { BOX, caseTag, CODE, encode, formPages, layout, MARK, MARKS, PAGE, plain, width, type Desc, type Part } from './layout';
import { fieldName } from './names';
import type { Case } from '../engine/types';

type Literal = string | number | PDFObject | Literal[] | { [k: string]: Literal };
const ink = rgb(0.08, 0.1, 0.13), soft = rgb(0.36, 0.4, 0.45), frame = rgb(0.62, 0.65, 0.68), band = rgb(0.92, 0.91, 0.87);
export async function makeForm(pages: Desc[], c?: Case): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // The library's own form fields take most of a minute for thousands of boxes, so they are written directly, sharing one drawing of a cross.
  const ctx = doc.context, fields: PDFRef[] = [];
  const cross = ctx.register(ctx.stream(`q 1.6 w 1 J 2.6 2.6 m ${BOX - 2.6} ${BOX - 2.6} l S 2.6 ${BOX - 2.6} m ${BOX - 2.6} 2.6 l S Q`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, BOX, BOX] }));
  const add = (p: PDFPage, d: Record<string, Literal>) => { const r = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Widget', F: 4, P: p.ref, ...d })); p.node.addAnnot(r); fields.push(r); };
  doc.setTitle(`Lod paper form${c?.partner.name ? ` - ${plain(c.partner.name)}` : ''}`); doc.setCreator('Lod');
  const partner = c?.partner.name ? plain(c.partner.name) : '', tag = caseTag(c?.id);
  pages.forEach((desc, n) => {
    const p: PDFPage = doc.addPage([PAGE.w, PAGE.h]), l = layout(desc), Y = (y: number) => PAGE.h - y;
    const text = (s: string, x: number, y: number, size: number, b = false, color = ink) => p.drawText(s, { x, y: Y(y), size, font: b ? bold : font, color });
    for (const [x, y] of MARKS) p.drawRectangle({ x: x - MARK / 2, y: Y(y + MARK / 2), width: MARK, height: MARK, color: rgb(0, 0, 0) });
    encode(desc, tag).forEach((b, i) => { if (b) p.drawRectangle({ x: CODE.x + i * CODE.cell, y: Y(CODE.y + CODE.h), width: CODE.cell + 0.05, height: CODE.h, color: rgb(0, 0, 0) }); });
    text('LOD', 48, 36, 13, true);
    const at = `Page ${n + 1} of ${pages.length}`; text(at, 547 - width(at, 8.5), 34, 8.5, false, soft);
    let who = partner ? `Partner: ${partner}` : 'Partner: ______________________________'; while (width(who, 8) > 300) who = who.slice(0, -2); text(who, 48, 50, 8, false, soft);
    text(desc.kind === 'cover' ? 'Lod, partner control assessment' : 'Cross the box. Wrong box? Fill it in completely and cross the right one.   * = write why', 48, 814, 7.5, false, soft);
    for (const i of l.ink) {
      if (i.t === 'text') text(i.s, i.x, i.y, i.size, i.bold, i.tone === 'soft' ? soft : ink);
      else if (i.t === 'fill') p.drawRectangle({ x: i.rect.x, y: Y(i.rect.y + i.rect.h), width: i.rect.w, height: i.rect.h, color: band });
      else p.drawLine({ start: { x: i.x, y: Y(i.y) }, end: { x: i.x + i.w, y: Y(i.y) }, thickness: 0.4, color: frame });
    }
    for (const g of l.groups) for (const o of g.options) {
      p.drawRectangle({ x: o.x, y: Y(o.y + BOX), width: BOX, height: BOX, borderWidth: 1, borderColor: rgb(0, 0, 0), color: rgb(1, 1, 1) });
      add(p, { FT: 'Btn', T: PDFString.of(fieldName(g.id, o.value)), TU: PDFString.of(plain(`${g.label}: ${o.label}`)), Rect: [o.x, Y(o.y + BOX), o.x + BOX, Y(o.y)], V: 'Off', AS: 'Off', AP: { N: { Yes: cross } } });
    }
    for (const w of l.writes) {
      const r = w.rect; p.drawRectangle({ x: r.x, y: Y(r.y + r.h), width: r.w, height: r.h, borderWidth: 0.6, borderColor: frame, color: rgb(1, 1, 1) });
      const size = w.kind === 'long' ? 9 : 10;
      add(p, { FT: 'Tx', T: PDFString.of(fieldName(w.id)), TU: PDFString.of(plain(w.label)), Rect: [r.x + 2, Y(r.y + r.h - 1), r.x + r.w - 2, Y(r.y + 1)], DA: PDFString.of(`/Helv ${size} Tf 0.05 0.15 0.45 rg`), Ff: w.kind === 'long' ? 4096 : 0 });
    }
  });
  doc.catalog.set(PDFName.of('AcroForm'), ctx.register(ctx.obj({ Fields: fields, DR: { Font: { Helv: font.ref } }, DA: PDFString.of('/Helv 10 Tf 0 g') })));
  return doc.save({ updateFieldAppearances: false });
}

export const makeCaseForm = (parts: Part[], c?: Case, skipAnswered = false, topics: string[] = []) => makeForm(formPages(parts, c, skipAnswered, topics), c);
