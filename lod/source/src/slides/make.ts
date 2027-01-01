// Draws the slides as a PowerPoint file. Everything in it is ordinary text and tables, so the user can change it.
import PptxGen from 'pptxgenjs';
import JSZip from 'jszip';
import type { Case } from '../engine/types';
import type { Logo } from '../logo';
import { fileLook } from '../look';
import { planSlides, sizeFor, type Cell, type SlideChoice } from './plan';

const TONE: Record<string, string> = { Critical: 'F2C5BC', Urgent: 'F2C5BC', High: 'F6DBC3', Medium: 'F3EBC6', Low: 'D9EACF', none: 'E8E4E7' };
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const X = 0.6, W = 12.13;

export async function slidesPptx(c: Case, o: SlideChoice, logo?: Logo | null, water = ''): Promise<Uint8Array> {
  const slides = planSlides(c, o), k = fileLook(), font = k.font || 'Calibri', p = new PptxGen();
  /** The user's own logo, or nothing. */
  const image = (w: number, h: number, at: (w: number, h: number) => { x: number; y: number }) => { if (!logo) return []; const s = Math.min(w / logo.w, h / logo.h), b = { w: logo.w * s, h: logo.h * s }; return [{ image: { ...at(b.w, b.h), ...b, data: logo.src, altText: 'Logo' } as never }]; };
  // On the master, so that it lies behind the text and can be removed in one place.
  const across = (color: string, transparency: number) => water ? [{ text: { text: water, options: { x: 0.67, y: 2.5, w: 12, h: 2.5, rotate: 332, fontFace: font, fontSize: water.length < 8 ? 166 : water.length < 14 ? 110 : 76, bold: true, color, transparency, align: 'center' as const, valign: 'middle' as const, margin: 0 } } }] : [];
  p.layout = 'LAYOUT_WIDE'; p.title = clean(`${slides[0].title}: ${c.partner.name}`); p.author = 'Lod'; p.company = ''; p.subject = ''; p.theme = { headFontFace: font, bodyFontFace: font };
  const mark = slides[0].kind === 'cover' ? slides[0].mark : '';
  p.defineSlideMaster({ title: 'Cover', background: { color: k.deep }, objects: [
    { rect: { x: 0, y: 0, w: 13.34, h: 1.75, fill: { color: 'FFFFFF' } } }, ...image(3.2, 0.95, (_, h) => ({ x: X, y: 0.875 - h / 2 })), { rect: { x: 0, y: 7.3, w: 13.34, h: 0.2, fill: { color: k.mark } } }, ...across('FFFFFF', 86),
    { placeholder: { options: { name: 'title', type: 'title', x: X, y: 2.45, w: W, h: 1.5, fontFace: font, fontSize: 44, bold: true, color: 'FFFFFF', align: 'left', valign: 'bottom', margin: 0 }, text: '' } }] });
  p.defineSlideMaster({ title: 'Page', background: { color: 'FFFFFF' }, objects: [
    { rect: { x: 0, y: 0, w: 0.16, h: 7.5, fill: { color: k.deep } } }, { line: { x: X, y: 6.92, w: W, h: 0, line: { color: k.rule, width: 0.75 } } }, ...image(1.5, 0.36, (w, h) => ({ x: X + W - w, y: 7.2 - h / 2 })), ...across('808080', 78),
    { text: { text: clean([c.partner.acronym || c.partner.name, mark].filter(Boolean).join(' · ')).slice(0, 110), options: { x: X + 0.6, y: 7.02, w: 9, h: 0.36, fontFace: font, fontSize: 11, color: k.soft, margin: 0, valign: 'middle' } } },
    { placeholder: { options: { name: 'title', type: 'title', x: X, y: 0.35, w: W, h: 0.95, fontFace: font, fontSize: 28, bold: true, color: k.deep, align: 'left', valign: 'middle', margin: 0 }, text: '' } }], slideNumber: { x: X, y: 7.02, w: 0.5, h: 0.36, fontFace: font, fontSize: 11, color: k.soft, margin: 0, valign: 'middle' } });
  const pills = (s: PptxGen.Slide, tags: Cell[], y: number) => { let x = X; for (const t of tags) { const w = Math.min(5, clean(t.t).length * 0.098 + 0.34); if (x + w > X + W) break; s.addText(clean(t.t), { shape: p.ShapeType.roundRect, rectRadius: 0.08, x, y, w, h: 0.34, fontFace: font, fontSize: 13, bold: t.bold, color: k.ink, fill: { color: t.tone ? TONE[t.tone] : k.well }, align: 'center', valign: 'middle', margin: 0, fit: 'none' }); x += w + 0.12; } };
  for (const d of slides) {
    const s = p.addSlide({ masterName: d.kind === 'cover' ? 'Cover' : 'Page' });
    s.addText(clean(d.title), { placeholder: 'title', ...(d.kind !== 'cover' && { fontSize: d.title.length > 130 ? 20 : d.title.length > 75 ? 24 : 28 }) });
    if (d.notes) s.addNotes(clean(d.notes));
    if (d.kind === 'cover') { s.addText(d.lines.map((t, i) => ({ text: clean(t), options: { fontSize: i ? 18 : 24, bold: !i, breakLine: true, paraSpaceAfter: 6 } })), { x: X, y: 4.15, w: W, h: 2, fontFace: font, color: k.pale, valign: 'top', margin: 0 });
      s.addText(clean(d.mark), { x: X + 6.5, y: 0.55, w: W - 6.5, h: 0.65, fontFace: font, fontSize: 13, bold: true, color: k.soft, align: 'right', valign: 'middle', margin: 0 }); }
    if (d.kind === 'tiles') {
      const w = Math.min(2.85, (W - 0.25 * (d.tiles.length - 1)) / Math.max(1, d.tiles.length)), y = d.tiles.length ? 3.75 : 1.65;
      d.tiles.forEach((t, i) => s.addText([{ text: String(t.n), options: { fontSize: 44, bold: true, breakLine: true } }, { text: t.label, options: { fontSize: 16 } }], { shape: p.ShapeType.rect, x: X + i * (w + 0.25), y: 1.6, w, h: 1.75, fontFace: font, color: k.ink, fill: { color: TONE[t.tone ?? 'none'] }, align: 'left', valign: 'middle', margin: 14 }));
      const high = 6.7 - y, z = sizeFor(d.points, W - 0.5, high, 20, 14, 0.5);
      if (d.points.length) s.addText(d.points.map(t => ({ text: clean(t), options: { bullet: { indent: 18 }, breakLine: true, paraSpaceAfter: z * 0.5 } })), { x: X, y, w: W, h: high, fontFace: font, fontSize: z, color: k.ink, valign: 'top', margin: 0 });
    }
    if (d.kind === 'finding') {
      pills(s, d.tags, 1.38); const high = 4.75, y = 1.98, lw = d.side.length ? 7.1 : W, z = sizeFor(d.parts.flatMap(x => [x.head, x.text]), lw, high, 20, 12, 0.3);
      s.addText(d.parts.length ? d.parts.flatMap(x => [{ text: x.head, options: { bold: true, color: k.accent, breakLine: true } }, { text: clean(x.text).replace(/\s*\n\s*/g, '\n'), options: { breakLine: true, paraSpaceAfter: z * 0.5 } }]) : [{ text: 'The finding is not written yet.', options: {} }], { x: X, y, w: lw, h: high, fontFace: font, fontSize: z, color: k.ink, valign: 'top', margin: 0 });
      if (d.side.length) { const sx = X + lw + 0.35, sw = W - lw - 0.35, q = sizeFor(d.side.flatMap(x => [x.text, x.sub]), sw - 0.5, high - 0.85, 18, 11, 0.35);
        s.addText([{ text: 'We recommend', options: { bold: true, color: k.accent, fontSize: 16, breakLine: true, paraSpaceAfter: 6 } }, ...d.side.flatMap(x => [{ text: clean(x.text), options: { breakLine: true, paraSpaceAfter: 2 } }, { text: clean([x.tone && `${x.tone} priority`, x.sub].filter(Boolean).join('. ')), options: { color: k.soft, fontSize: Math.max(11, q - 2), breakLine: true, paraSpaceAfter: q * 0.7 } }])],
          { shape: p.ShapeType.rect, x: sx, y, w: sw, h: high, fontFace: font, fontSize: q, color: k.ink, fill: { color: k.well }, valign: 'top', margin: 14 }); }
    }
    if (d.kind === 'table') {
      let y = 1.5; if (d.tags) { pills(s, d.tags, 1.38); y = 1.92; }
      if (d.intro) { const h = 0.1 + 0.28 * Math.ceil(d.intro.length / 120); s.addText(clean(d.intro), { x: X, y, w: W, h, fontFace: font, fontSize: 16, color: k.ink, valign: 'top', margin: 0 }); y += h + 0.1; }
      const edge = { type: 'solid' as const, pt: 0.75, color: k.rule }, no = { type: 'none' as const };
      s.addTable([d.head.map(t => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: k.deep } } })), ...d.rows.map(r => r.map(x => ({ text: clean(x.t), options: { bold: x.bold, color: x.soft ? k.soft : k.ink, ...(x.tone && { fill: { color: TONE[x.tone] } }) } })))],
        { x: X, y, w: W, colW: d.widths.map(w => w * W / d.widths.reduce((a, b) => a + b, 0)), fontFace: font, fontSize: d.size, valign: 'top', border: [edge, no, edge, no], margin: [0.05, 0.1, 0.05, 0.1] });
    }
  }
  // Two things that PowerPoint can object to are put right: entries for folders, and mentions of parts that are not in the file.
  const from = await JSZip.loadAsync(await p.write({ outputType: 'uint8array' }) as Uint8Array), to = new JSZip();
  for (const [name, f] of Object.entries(from.files)) if (!f.dir) to.file(name, name === '[Content_Types].xml' ? (await f.async('string')).replace(/<Override PartName="\/([^"]+)"[^>]*\/>/g, (m, part: string) => from.files[part] ? m : '') : await f.async('uint8array'), { createFolders: false });
  return to.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
