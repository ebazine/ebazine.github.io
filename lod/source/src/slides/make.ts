// Draws the slides as a PowerPoint file. Everything in it is ordinary text, shapes and tables, so the user can change it.
//
// The design has one idea, the plumb line. A true vertical runs down every slide. On the left of it stands what the slide is about, on the
// right what there is to say. A finding pulls its line away from true: the more serious, the further it leans. There are no boxes and no icons.
import PptxGen from 'pptxgenjs';
import JSZip from 'jszip';
import type { Case } from '../engine/types';
import type { Logo } from '../logo';
import { fileLook } from '../look';
import { cut as short, introRoom, LEAN, lines, planSlides, sizeFor, WIDE, type Cell, type SlideChoice } from './plan';

/** Pale, behind text in a table. */
const TONE: Record<string, string> = { Critical: 'F2C5BC', Urgent: 'F2C5BC', High: 'F6DBC3', Medium: 'F3EBC6', Low: 'D9EACF', none: 'E8E4E7' };
/** Strong, for the leaning lines. They must show on white and on any dark main colour. The meaning also stands in words beside them. */
const STRONG: Record<string, string> = { Critical: 'E8503A', High: 'F08C3E', Medium: 'F0C033', Low: '86BF7C', none: 'B9AEB6' };
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
/** The left edge, the line, and the left edge of what stands to the right of it. In inches, on a slide of 13.33 by 7.5. */
const NONE = { type: 'none' as const };
const X = 0.6, LINE = 3.1, R = 3.5, MARGIN = 2.25, PW = 13.34, PH = 7.5, FOOT = 7.02;

export async function slidesPptx(c: Case, o: SlideChoice, logo?: Logo | null, water = ''): Promise<Uint8Array> {
  const slides = planSlides(c, o), k = fileLook(), font = k.font || 'Arial', p = new PptxGen(), T = p.ShapeType;
  p.layout = 'LAYOUT_WIDE'; p.title = clean(`${slides[0].title}: ${c.partner.name}`); p.author = 'Lod'; p.company = ''; p.subject = ''; p.theme = { headFontFace: font, bodyFontFace: font };
  const mark = slides[0].kind === 'cover' ? slides[0].mark : '', foot = clean([c.partner.acronym || c.partner.name, mark].filter(Boolean).join(' · ')).slice(0, 110);
  /** The user's own logo, or nothing. */
  const image = (w: number, h: number, at: (w: number, h: number) => { x: number; y: number }) => { if (!logo) return []; const s = Math.min(w / logo.w, h / logo.h), b = { w: logo.w * s, h: logo.h * s }; return [{ image: { ...at(b.w, b.h), ...b, data: logo.src, altText: 'Logo' } as never }]; };
  // On the layouts, so that it lies behind the text and can be removed in few places.
  const across = (color: string, transparency: number) => water ? [{ text: { text: water, options: { x: 0.67, y: 2.5, w: 12, h: 2.5, rotate: 332, fontFace: font, fontSize: water.length < 8 ? 166 : water.length < 14 ? 110 : 72, bold: true, color, transparency, align: 'center' as const, valign: 'middle' as const, margin: 0 } } }] : [];
  const title = (b: { x: number; y: number; w: number; h: number }, fontSize: number, color: string, valign: 'top' | 'bottom' = 'top') => ({ placeholder: { options: { name: 'title', type: 'title' as const, ...b, fontFace: font, fontSize, bold: true, color, align: 'left' as const, valign, margin: 0 }, text: '' } });
  const plumb = (color: string) => ({ line: { x: LINE, y: 0, w: 0, h: PH, line: { color, width: 1 } } });
  const footer = (x: number, color: string) => [{ text: { text: foot, options: { x, y: FOOT, w: 7, h: 0.3, fontFace: font, fontSize: 10, color, margin: 0, valign: 'middle' as const } } }];
  const number = (color: string) => ({ x: PW - X - 0.6, y: FOOT, w: 0.6, h: 0.3, fontFace: font, fontSize: 10, color, align: 'right' as const, margin: 0, valign: 'middle' as const });
  const page = (name: string, dark: boolean, objects: unknown[]) => p.defineSlideMaster({ title: name, background: { color: dark ? k.deep : 'FFFFFF' }, objects: objects as never, ...(name !== 'Cover' && { slideNumber: number(dark || name === 'Finding with recommendation' ? k.pale : k.soft) }) });
  const side = { x: X, y: 0.6, w: MARGIN, h: 4.6 }, top = { x: R, y: 0.55, w: logo ? WIDE - 1.6 : WIDE, h: 1.2 }, corner = image(1.3, 0.5, w => ({ x: PW - X - w, y: 0.58 })), low = image(1.5, 0.36, (_, h) => ({ x: X, y: FOOT + 0.15 - h / 2 }));
  const fall = (w: number, color: string) => ({ text: { text: '', options: { shape: T.rtTriangle, x: 8.75, y: 0, w, h: PH, fill: { color } } } });
  page('Cover', false, [fall(PW - 8.75, k.mark), fall(PW - 9.35, k.deep), ...across('808080', 82), ...image(3.2, 0.95, () => ({ x: X, y: 0.6 })), title({ x: X, y: 1.9, w: 7.7, h: 2.5 }, 44, k.deep, 'bottom')]);
  page('Lines', true, [...across('FFFFFF', 88), ...footer(X, k.pale), title({ x: X, y: 5.0, w: PW - 2 * X, h: 0.75 }, 32, 'FFFFFF')]);
  page('Table', false, [plumb(k.deep), ...across('808080', 82), ...footer(R, k.soft), ...low, title(side, 24, k.deep)]);
  page('Steps', true, [plumb(k.pale), ...across('FFFFFF', 88), ...footer(R, k.pale), title(side, 28, 'FFFFFF')]);
  page('Finding', false, [plumb(k.deep), ...across('808080', 82), ...footer(R, k.soft), ...corner, title(top, 26, k.deep)]);
  page('Finding with recommendation', false, [plumb(k.deep), { rect: { x: LINE, y: 5.0, w: PW - LINE, h: PH - 5, fill: { color: k.deep } } }, ...across('808080', 82), ...footer(R, k.pale), ...corner, title(top, 26, k.deep)]);

  type S = PptxGen.Slide; type Opt = PptxGen.TextPropsOptions; type Run = PptxGen.TextProps;
  const write = (s: S, t: string | Run[], at: Opt) => s.addText(typeof t === 'string' ? clean(t) : t.map(x => ({ ...x, text: clean(x.text ?? '') })), { isTextBox: true, fontFace: font, color: k.ink, margin: 0, valign: 'top', align: 'left', fit: 'none', ...at });
  /** A line that leans: a tall thin triangle that hangs from its point. `back` turns it to the left of the line. */
  const lean = (s: S, x: number, h: number, w: number, tone: string, back: boolean, name: string) => { if (w > 0) s.addShape(T.rtTriangle, { x: back ? x - w : x, y: 0, w, h, flipH: back, fill: { color: STRONG[tone] ?? STRONG.none }, objectName: name, altText: name } as never); };
  /** The margin of a finding: its number, how serious it is, and what it is about. */
  const margin = (s: S, ref: string, tags: Cell[]) => { const tone = tags[0].tone ?? 'none'; lean(s, LINE, PH, 1.9 * (LEAN[tone] ?? 0), tone, true, `Leaning line: ${tags[0].t}`);
    write(s, [{ text: ref, options: { fontSize: ref.length > 5 ? 26 : 36, bold: true, color: k.deep, breakLine: true } }, { text: tags[0].t, options: { fontSize: 18, bold: true, breakLine: true, paraSpaceAfter: 10 } }, ...tags.slice(1).map(t => ({ text: t.t, options: { fontSize: 12, color: k.soft, breakLine: true, paraSpaceAfter: 6 } }))], { x: X, y: 0.5, w: 1.62, h: 3.2 }); };

  for (const d of slides) {
    const about = d.kind === 'finding' || d.kind === 'table' ? d.ref : undefined, layout = d.kind === 'cover' ? 'Cover' : d.kind === 'hang' ? 'Lines' : d.kind === 'steps' ? 'Steps' : d.kind === 'finding' && d.side.length ? 'Finding with recommendation' : about ? 'Finding' : 'Table';
    const s = p.addSlide({ masterName: layout }), head = about && d.title.startsWith(`${about} `) ? d.title.slice(about.length + 1) : d.title, z = head.length;
    // The size stands on the text itself, because a placeholder keeps its own.
    const long = Math.max(...head.split(' ').map(w => w.length)), size = about ? z > 100 ? 20 : z > 70 ? 22 : 26 : layout === 'Table' ? long > 12 ? 18 : z > 45 ? 20 : 24 : layout === 'Lines' ? z > 62 ? 26 : 32 : layout === 'Steps' ? 28 : 44;
    s.addText([{ text: clean(head), options: { fontSize: size } }], { placeholder: 'title' });
    /** Where the text under the title of a finding begins. */
    const under = Math.min(1.85, 0.55 + lines(head, top.w * 0.9, size) * size * 1.2 / 72 + 0.3);
    if (d.notes) s.addNotes(clean(d.notes));
    if (d.kind === 'cover') {
      write(s, d.lines.map((t, i) => ({ text: t, options: { fontSize: i ? 15 : 22, bold: !i, color: i ? k.soft : k.ink, breakLine: true, paraSpaceAfter: 6 } })), { x: X, y: 4.65, w: 7.4, h: 1.9 });
      write(s, d.mark, { x: X, y: FOOT - 0.1, w: 7.4, h: 0.3, fontSize: 12, bold: true, color: k.soft });
    }
    if (d.kind === 'hang') {
      const n = Math.max(1, d.lines.length), slot = Math.min(3.4, (PW - 2 * X) / n), end = 3.35, words = n <= 6, size = n > 14 ? 10 : n > 8 ? 12 : 16;
      if (!d.lines.length) s.addShape(T.line, { x: X, y: 0, w: 0, h: end, line: { color: 'FFFFFF', width: 1.5 } });
      d.lines.forEach((l, i) => { const x = X + i * slot; lean(s, x, end, l.lean * Math.min(1.9, slot * 0.8), l.tone, false, `${l.id}: ${l.label}`);
        s.addShape(T.line, { x, y: 0, w: 0, h: end, line: { color: l.lean || l.tone === 'none' ? 'FFFFFF' : STRONG[l.tone], width: l.lean || l.tone === 'none' ? 1 : 5, dashType: l.tone === 'none' ? 'dash' : 'solid' } });
        write(s, [{ text: l.id, options: { bold: true, fontSize: size, breakLine: true } }, ...(n <= 12 ? [{ text: l.label, options: { bold: true, fontSize: Math.min(14, size), breakLine: true } }] : []), ...(words && l.text ? [{ text: short(l.text, Math.round(slot * 24)), options: { fontSize: 13, color: k.pale } }] : [])], { x, y: end + 0.12, w: slot - 0.15, h: 1.35, color: 'FFFFFF' }); });
      const text = d.points.join(' '); write(s, text.length > 420 ? short(text, 420) : text, { x: X, y: 5.8, w: PW - 2 * X, h: 1.1, fontSize: sizeFor([text.slice(0, 420)], PW - 2 * X, 1.05, 16, 12), color: k.pale });
    }
    if (d.kind === 'steps') {
      const q = sizeFor(d.points, WIDE - 1, 4.6, 20, 16, 0.6);
      s.addTable(d.points.map((t, i) => [{ text: `${i + 1}`, options: { bold: true, color: k.mark } }, { text: clean(t), options: { color: 'FFFFFF' } }]), { x: R, y: 0.5, w: WIDE, colW: [0.7, WIDE - 0.7], fontFace: font, fontSize: q, valign: 'top', border: [NONE, NONE, NONE, NONE], rowH: Math.min(1.2, 6 / d.points.length), margin: [0.06, 0.1, 0.06, 0] });
    }
    if (d.kind === 'finding') {
      margin(s, d.ref, d.tags); const first = d.parts[0], lead = first?.head === 'What we found' ? first : undefined, rest = lead ? d.parts.slice(1) : d.parts, more = d.side.length ? 0 : 1.2;
      write(s, lead ? lead.text : rest.length ? '' : 'The finding is not written yet.', { x: R, y: under, w: WIDE, h: 3.3 + more / 2 - under, fontSize: lead ? sizeFor([lead.text], WIDE, 3.25 + more / 2 - under, 24, 14) : 18 });
      const w = (WIDE - 0.35 * (rest.length - 1)) / Math.max(1, rest.length), q = sizeFor(rest.reduce<string[]>((a, x) => x.text.length > (a[0]?.length ?? -1) ? [x.text] : a, []), w, 1.1 + more / 2, 16, 12);
      rest.forEach((x, i) => write(s, [{ text: x.head, options: { bold: true, fontSize: 12, color: k.accent, breakLine: true, paraSpaceAfter: 3 } }, { text: x.text, options: { fontSize: q } }], { x: R + i * (w + 0.35), y: 3.45 + more / 2, w, h: 1.4 + more / 2 }));
      if (d.side.length) { const m = d.side.length, sw = (WIDE - 0.35 * (m - 1)) / m, z2 = Math.min(...d.side.map(x => sizeFor([x.text, `High priority. ${x.sub}`], sw, 1.36, 18, 12)));
        write(s, 'We recommend', { x: R, y: 5.2, w: WIDE, h: 0.25, fontSize: 12, bold: true, color: k.mark });
        d.side.forEach((x, i) => write(s, [{ text: x.text, options: { fontSize: z2, bold: m === 1, breakLine: true, paraSpaceAfter: 4 } }, { text: [x.tone && `${x.tone} priority`, x.sub].filter(Boolean).join('. '), options: { fontSize: Math.max(11, z2 - 4), color: k.pale } }], { x: R + i * (sw + 0.35), y: 5.5, w: sw, h: 1.42, color: 'FFFFFF' })); }
    }
    if (d.kind === 'table') {
      let y = 0.5; if (d.ref && d.tags) { margin(s, d.ref, d.tags); y = under - 0.05; }
      if (d.intro) { const h = introRoom(d.intro); write(s, d.intro, { x: R, y: y + 0.05, w: WIDE, h: h - 0.15, fontSize: 16 }); y += h; }
      const ink = { type: 'solid' as const, pt: 1.25, color: k.deep }, thin = { type: 'solid' as const, pt: 0.5, color: k.rule };
      s.addTable([d.head.map(t => ({ text: t, options: { bold: true, color: k.soft, fontSize: 11, valign: 'bottom' as const, border: [NONE, NONE, ink, NONE] as never } })), ...d.rows.map(r => r.map(x => ({ text: clean(x.t), options: { bold: x.bold, color: x.soft ? k.soft : k.ink, ...(x.tone && { fill: { color: TONE[x.tone] } }) } })))],
        { x: R, y, w: WIDE, colW: d.widths.map(w => w * WIDE / d.widths.reduce((a, b) => a + b, 0)), fontFace: font, fontSize: d.size, valign: 'top', border: [NONE, NONE, thin, NONE], margin: [0.06, 0.12, 0.06, 0.06] });
    }
  }
  return pack(await p.write({ outputType: 'uint8array' }) as Uint8Array, [k.ink, 'FFFFFF', k.deep, k.pale, k.accent, k.mark, STRONG.Critical, STRONG.High, STRONG.Medium, STRONG.Low, k.link, k.soft]);
}

/** Gives the file the user's colours to choose from in PowerPoint, and puts two things right that PowerPoint can object to: entries for folders, and mentions of parts that are not in the file. */
async function pack(b: Uint8Array, colours: string[]): Promise<Uint8Array> {
  const from = await JSZip.loadAsync(b), to = new JSZip(), names = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  const scheme = `<a:clrScheme name="Report">${names.map((n, i) => `<a:${n}><a:srgbClr val="${colours[i].toUpperCase()}"/></a:${n}>`).join('')}</a:clrScheme>`;
  for (const [name, f] of Object.entries(from.files)) { if (f.dir) continue;
    to.file(name, name === '[Content_Types].xml' ? (await f.async('string')).replace(/<Override PartName="\/([^"]+)"[^>]*\/>/g, (m, part: string) => from.files[part] ? m : '')
      : /^ppt\/theme\/theme\d+\.xml$/.test(name) ? (await f.async('string')).replace(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/, scheme) : await f.async('uint8array'), { createFolders: false }); }
  return to.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
