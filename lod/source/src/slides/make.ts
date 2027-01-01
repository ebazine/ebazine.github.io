// Draws the slides as a PowerPoint file. Everything in it is ordinary text, shapes and tables, so the user can change it.
//
// The design holds back: one typeface in its regular weight, wide margins, and hairlines only where they separate something. Colour comes from
// the two colours under Appearance, in flat fields: the cover, the field at the left of the overview and the last slide, and behind what we
// recommend. Severity is a small dot of its own colour, always with the word.
import PptxGen from 'pptxgenjs';
import JSZip from 'jszip';
import type { Case } from '../engine/types';
import type { Logo } from '../logo';
import { DOT, fileLook } from '../look';
import { END, FIELD, fieldUnder, introRoom, planSlides, sizeFor, TITLE, titleSize, under, WIDE, type Cell, type SlideChoice } from './plan';

// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
const NONE = { type: 'none' as const };
/** The grid, in inches on a slide of 13.33 by 7.5: the left margin, and where the wide and the narrow right column begin. */
const X = 0.9, EDGE = 4.45, LOW = 4.95, PW = 13.34, PH = 7.5, MID = 4.9, SIDE = 8.1, RIGHT = X + WIDE, FOOT = 6.95;

export async function slidesPptx(c: Case, o: SlideChoice, logo?: Logo | null, water = ''): Promise<Uint8Array> {
  const slides = planSlides(c, o), k = fileLook(), font = k.font || 'Arial', p = new PptxGen(), T = p.ShapeType;
  p.layout = 'LAYOUT_WIDE'; p.title = clean(`${slides[0].title}: ${c.partner.name}`); p.author = 'Lod'; p.company = ''; p.subject = ''; p.theme = { headFontFace: font, bodyFontFace: font };
  const mark = slides[0].kind === 'cover' ? slides[0].mark : '', foot = clean([c.partner.acronym || c.partner.name, mark].filter(Boolean).join('. ')).slice(0, 110);
  /** The user's own logo, or nothing. */
  const image = (w: number, h: number, at: (w: number) => { x: number; y: number }) => { if (!logo) return []; const s = Math.min(w / logo.w, h / logo.h), b = { w: logo.w * s, h: logo.h * s }; return [{ image: { ...at(b.w), ...b, data: logo.src, altText: 'Logo' } as never }]; };
  // On the layouts, so that it lies behind the text and can be removed in few places.
  const across = (color = '808080', transparency = 86) => water ? [{ text: { text: water, options: { x: 0.67, y: 2.5, w: 12, h: 2.5, rotate: 332, fontFace: font, fontSize: water.length < 8 ? 166 : water.length < 14 ? 110 : 72, color, transparency, align: 'center' as const, valign: 'middle' as const, margin: 0 } } }] : [];
  const title = (b: { x: number; y: number; w: number; h: number }, fontSize: number, valign: 'top' | 'bottom' = 'top', color = k.deep) => ({ placeholder: { options: { name: 'title', type: 'title' as const, ...b, fontFace: font, fontSize, bold: false, color, align: 'left' as const, valign, margin: 0 }, text: '' } });
  const small = { h: 0.25, fontFace: font, fontSize: 10, color: k.soft, margin: 0, valign: 'middle' as const };
  const field = (x: number, y: number, w: number, h: number, color: string) => ({ rect: { x, y, w, h, fill: { color } } });
  const page = (name: string, fields: unknown[], t: unknown, at = X, tone = k.soft, mark = across()) => p.defineSlideMaster({ title: name, background: { color: 'FFFFFF' }, slideNumber: { ...small, color: tone, x: RIGHT - 0.6, y: FOOT, w: 0.6, align: 'right' }, objects: [...fields, ...mark, { text: { text: foot, options: { ...small, color: tone, x: at, y: FOOT, w: 6.5 } } }, ...image(1.3, 0.45, w => ({ x: RIGHT - w, y: 0.5 })), t] as never });
  const wide = title({ x: X, ...TITLE, h: 1.1 }, 28), narrow = (color: string) => title({ x: X, y: TITLE.y, w: FIELD.w, h: 2.6 }, FIELD.size, 'top', color);
  // A logo often has a white ground of its own, so it stands on white above the coloured field.
  const from = logo ? 1.9 : 0;
  p.defineSlideMaster({ title: 'Cover', background: { color: 'FFFFFF' }, objects: [field(0, from, PW, PH - from, k.deep), field(11.2, from, PW - 11.2, PH - from, k.mark), ...across('FFFFFF', 88), ...image(2.8, 0.8, () => ({ x: X, y: 0.55 })), title({ x: X, y: 2.1, w: 9.6, h: 2.3 }, 48, 'bottom', 'FFFFFF')] as never });
  page('Overview', [field(0, 0, EDGE, PH, k.wash)], narrow(k.deep), MID);
  page('Last', [field(0, 0, EDGE, PH, k.deep)], narrow('FFFFFF'), MID);
  page('Page', [], wide);
  page('Finding with recommendation', [field(0, LOW, PW, PH - LOW, k.wash)], title({ x: X, ...TITLE, h: 1.1 }, 28), X, k.ink);

  type S = PptxGen.Slide; type Opt = PptxGen.TextPropsOptions; type Run = PptxGen.TextProps;
  const write = (s: S, t: string | Run[], at: Opt) => s.addText(typeof t === 'string' ? clean(t) : t.map(x => ({ ...x, text: clean(x.text ?? '') })), { isTextBox: true, fontFace: font, color: k.ink, margin: 0, valign: 'top', align: 'left', fit: 'none', ...at });
  const rule = (s: S, x: number, y: number, w: number) => s.addShape(T.line, { x, y, w, h: 0, line: { color: k.rule, width: 0.75 } });
  /** A filled dot, or a ring for what is not graded or not answered. */
  const dot = (s: S, x: number, y: number, d: number, tone: string, name: string) => s.addShape(T.ellipse, { x, y, w: d, h: d, ...(tone === 'none' ? { fill: { color: 'FFFFFF' }, line: { color: k.soft, width: 1 } } : { fill: { color: DOT[tone] } }), objectName: name, altText: name } as never);
  /** Above the title of a finding: how serious it is, its number, what it is about. */
  const above = (s: S, ref: string, tags: Cell[]) => { dot(s, X, 0.635, 0.13, tags[0].tone ?? 'none', tags[0].t); write(s, [{ text: tags[0].t, options: { color: k.ink } }, { text: ['', ref, ...tags.slice(1).map(t => t.t)].join('      ') }], { x: X + 0.24, y: 0.58, w: 9, h: 0.25, fontSize: 12, color: k.soft, valign: 'middle' }); };

  for (const d of slides) {
    const s = p.addSlide({ masterName: d.kind === 'cover' ? 'Cover' : d.kind === 'dots' || d.kind === 'posts' ? 'Overview' : d.kind === 'steps' ? 'Last' : d.kind === 'finding' && d.side.length ? 'Finding with recommendation' : 'Page' }), ref = d.kind === 'finding' || d.kind === 'table' ? d.ref : undefined, head = ref && d.title.startsWith(`${ref} `) ? d.title.slice(ref.length + 1) : d.title, top = under(head);
    // The size stands on the text itself, because a placeholder keeps its own.
    s.addText([{ text: clean(head), options: { fontSize: d.kind === 'cover' ? 48 : d.kind === 'dots' || d.kind === 'posts' || d.kind === 'steps' ? FIELD.size : titleSize(head) } }], { placeholder: 'title' });
    if (d.notes) s.addNotes(clean(d.notes));
    if (d.kind === 'cover') {
      write(s, d.lines.map((t, i) => ({ text: t, options: { fontSize: i ? 14 : 20, color: i ? k.pale : 'FFFFFF', breakLine: true, paraSpaceAfter: i ? 4 : 10 } })), { x: X, y: 4.75, w: 9.6, h: 1.6 });
      write(s, d.mark, { x: X, y: FOOT, w: 9.6, h: 0.25, fontSize: 10, color: k.pale, valign: 'middle' });
    }
    if (d.kind === 'dots' || d.kind === 'posts') {
      const text = d.points.map(t => t.trim()), at = fieldUnder(head), q = sizeFor(text, FIELD.w, END - at, 15, 11, 0.6);
      write(s, text.map(t => ({ text: t, options: { breakLine: true, paraSpaceAfter: 9 } })), { x: X, y: at, w: FIELD.w, h: END - at, fontSize: q });
    }
    if (d.kind === 'posts') {
      // A dot for each post, and a ring where nobody is in post. Where there are too many for that, a bar.
      const start = logo ? 1.35 : 0.95, tall = Math.min(0.72, (END - 0.45 - start) / d.rows.length), from = MID + 2.75, room = RIGHT - 1.15 - from, most = Math.max(...d.rows.map(r => r.posts)), step = Math.min(0.3, room / most), dots = step >= 0.19, size = Math.min(0.19, step * 0.72);
      d.rows.forEach((r, i) => { const y = start + i * tall, mid = y + tall / 2, name = `${r.label}: ${r.filled} of ${r.posts} filled`;
        rule(s, MID, y, RIGHT - MID); write(s, r.label, { x: MID, y: mid - 0.25, w: 2.6, h: 0.5, fontSize: 14, valign: 'middle' }); write(s, `${r.filled} of ${r.posts}`, { x: RIGHT - 1.05, y: mid - 0.15, w: 1.05, h: 0.3, fontSize: 14, align: 'right', valign: 'middle', color: r.filled < r.posts ? k.ink : k.soft });
        if (dots) for (let j = 0; j < r.posts; j++) s.addShape(T.ellipse, { x: from + j * step, y: mid - size / 2, w: size, h: size, ...(j < r.filled ? { fill: { color: k.accent } } : { fill: { color: 'FFFFFF' }, line: { color: k.ink, width: 1.25 } }), objectName: name, altText: j < r.filled ? 'Filled post' : 'Vacant post' } as never);
        else { const w = Math.max(0.06, room * r.posts / most), full = w * r.filled / r.posts; if (w - full > 0.01) s.addShape(T.rect, { x: from + full, y: mid - 0.08, w: w - full, h: 0.16, fill: { color: 'FFFFFF' }, line: { color: k.ink, width: 1 }, objectName: name, altText: name } as never); if (full > 0.01) s.addShape(T.rect, { x: from, y: mid - 0.08, w: full, h: 0.16, fill: { color: k.accent }, objectName: name, altText: name } as never); } });
      const y = start + d.rows.length * tall + 0.14; rule(s, MID, y - 0.14, RIGHT - MID);
      [[k.accent, 'Filled'], ['', 'Vacant']].forEach(([color, t], i) => { const x = from + i * 1.1; s.addShape(T.ellipse, { x, y: y + 0.055, w: 0.14, h: 0.14, ...(color ? { fill: { color } } : { fill: { color: 'FFFFFF' }, line: { color: k.ink, width: 1.25 } }), objectName: t, altText: t } as never); write(s, t, { x: x + 0.22, y, w: 0.8, h: 0.25, fontSize: 11, color: k.soft, valign: 'middle' }); });
    }
    if (d.kind === 'dots') {
      const start = logo ? 1.35 : 0.95, tall = Math.min(1.2, (END - start) / Math.max(1, d.rows.length)), from = MID + 1.95;
      d.rows.forEach((r, i) => { const y = start + i * tall, large = r.ids.length <= 9, step = large ? 0.62 : 0.29, size = large ? 0.3 : 0.19, each = Math.floor((RIGHT - from) / step);
        rule(s, MID, y, RIGHT - MID); write(s, r.label, { x: MID, y: y + 0.17, w: 1.8, h: 0.3, fontSize: 16, valign: 'middle' });
        r.ids.forEach((id, j) => { const x = from + (j % each) * step, at = y + 0.17 + Math.floor(j / each) * step; dot(s, x, at, size, r.tone, `${id}: ${r.label}`); if (large) write(s, id, { x: x - 0.01, y: at + 0.37, w: step, h: 0.2, fontSize: 10, color: k.soft }); }); });
    }
    if (d.kind === 'steps') {
      const start = logo ? 1.35 : 0.95, tall = Math.min(1.05, (END - start) / d.points.length);
      d.points.forEach((t, i) => { const y = start + i * tall; rule(s, MID, y, RIGHT - MID); write(s, `${i + 1}`, { x: MID, y: y + 0.17, w: 0.5, h: 0.3, fontSize: 16, color: k.accent }); write(s, t, { x: MID + 0.6, y: y + 0.17, w: RIGHT - MID - 0.6, h: tall - 0.2, fontSize: 16 }); });
    }
    if (d.kind === 'finding') {
      above(s, d.ref, d.tags); const lead = d.parts[0]?.head === 'What we found' ? d.parts[0] : undefined, rest = lead ? d.parts.slice(1) : d.parts, m = d.side.length, low = m ? LOW : END;
      write(s, lead ? lead.text : 'What was found is not written yet.', { x: X, y: top, w: 6.3, h: low - top - 0.15, fontSize: lead ? sizeFor([lead.text], 6.3, low - top - 0.2, 20, 14) : 20, ...(!lead && { color: k.soft }) });
      if (rest.length) { const room = low - top - 0.15, w = RIGHT - SIDE, q = sizeFor(rest.map(x => x.text), w, room - rest.length * 0.36, 14, 11); write(s, rest.flatMap(x => [{ text: x.head, options: { fontSize: 11, color: k.accent, breakLine: true, paraSpaceAfter: 2 } }, { text: x.text, options: { fontSize: q, breakLine: true, paraSpaceAfter: 9 } }]), { x: SIDE, y: top + 0.04, w, h: room }); }
      if (m) { write(s, 'We recommend', { x: X, y: low + 0.2, w: 4, h: 0.2, fontSize: 11, color: k.ink });
        const say = (x: typeof d.side[number]) => [x.tone && `${x.tone} priority`, x.sub].filter(Boolean) as string[];
        if (m === 1) { const x = d.side[0]; write(s, x.text, { x: X, y: low + 0.47, w: 6.3, h: 1.35, fontSize: sizeFor([x.text], 6.3, 1.3, 18, 13), color: k.deep }); write(s, say(x).map(t => ({ text: t, options: { breakLine: true, paraSpaceAfter: 3 } })), { x: SIDE, y: low + 0.5, w: RIGHT - SIDE, h: 1.3, fontSize: 13 }); }
        else { const w = (WIDE - 0.45 * (m - 1)) / m, q = Math.min(...d.side.map(x => sizeFor([x.text, say(x).join('. ')], w, 1.25, 15, 11))); d.side.forEach((x, i) => write(s, [{ text: x.text, options: { fontSize: q, color: k.deep, breakLine: true, paraSpaceAfter: 4 } }, { text: say(x).join('. '), options: { fontSize: Math.max(10, q - 2) } }], { x: X + i * (w + 0.45), y: low + 0.47, w, h: 1.4 })); } }
    }
    if (d.kind === 'table') {
      let y = top; if (d.ref && d.tags) above(s, d.ref, d.tags);
      if (d.intro) { const h = introRoom(d.intro); write(s, d.intro, { x: X, y, w: TITLE.w, h: h - 0.2, fontSize: 16 }); y += h; }
      const ink = { type: 'solid' as const, pt: 1, color: k.accent }, thin = { type: 'solid' as const, pt: 0.5, color: k.rule }, pad = (i: number): [number, number, number, number] => [0.065, 0.2, 0.065, i ? 0.02 : 0];
      s.addTable([d.head.map((t, i) => ({ text: t, options: { color: k.accent, fontSize: 11, valign: 'bottom' as const, margin: pad(i), border: [NONE, NONE, ink, NONE] as never } })), ...d.rows.map(r => r.map((x, i) => { const color = x.soft ? k.soft : k.ink, t = clean(x.t); return { text: (x.tone ? [{ text: '● ', options: { color: DOT[x.tone], fontFace: 'Arial' } }, { text: t, options: { color } }] : t) as never, options: { color, margin: pad(i) } }; }))],
        { x: X, y, w: WIDE, colW: d.widths, fontFace: font, fontSize: d.size, valign: 'top', border: [NONE, NONE, thin, NONE] });
    }
  }
  return pack(await p.write({ outputType: 'uint8array' }) as Uint8Array, [k.ink, 'FFFFFF', k.deep, k.well, k.accent, k.mark, DOT.Critical, DOT.High, DOT.Medium, DOT.Low, k.link, k.soft]);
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
