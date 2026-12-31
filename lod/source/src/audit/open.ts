// Opens an audit report in the browser: the text of a PDF, or text recognition (Tesseract) for scanned pages and photos.
// The recognition runs in a worker loaded from Lod's own folder. Nothing leaves the computer and nothing is stored.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { Worker } from 'tesseract.js';
import { extract, type AuditRead } from './extract';
import type { Item, Page } from './lines';
import { itemsOf } from './pdftext';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const LONG = 2600;
type Say = (text: string, share: number) => void;
export class Unreadable extends Error {}

function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); const g = c.getContext('2d', { willReadFrequently: true })!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); return { c, g }; }
function turned(src: HTMLCanvasElement, quarter: number) { const side = quarter % 2, { c, g } = canvas(side ? src.height : src.width, side ? src.width : src.height); g.translate(c.width / 2, c.height / 2); g.rotate(quarter * Math.PI / 2); g.drawImage(src, -src.width / 2, -src.height / 2); return c; }
function blank(c: HTMLCanvasElement) { const { c: s, g } = canvas(200, 200 * c.height / c.width); g.drawImage(c, 0, 0, s.width, s.height); const d = g.getImageData(0, 0, s.width, s.height).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 170) dark++; return dark < 12; }

/** Removes the ruled lines of tables, which the recognition otherwise takes for letters. */
function unrule(src: HTMLCanvasElement) {
  const { c, g } = canvas(src.width, src.height); g.drawImage(src, 0, 0); const img = g.getImageData(0, 0, c.width, c.height), d = img.data, w = c.width, h = c.height, dark = new Uint8Array(w * h), kill = new Uint8Array(w * h);
  for (let i = 0; i < dark.length; i++) dark[i] = d[i * 4] < 165 ? 1 : 0;
  // A line may drift one pixel sideways between steps, as it does on a page that lies slightly askew.
  const trace = (count: number, length: number, at: (i: number, k: number) => number, min: number) => { for (let i = 1; i < count - 1; i++) { let run = 0, side = i, from = 0; const path: number[] = [];
    for (let k = 0; k <= length; k++) { let hit = -1; if (k < length) { if (!run) side = i; for (const o of [side, side - 1, side + 1]) if (o > 0 && o < count - 1 && dark[at(o, k)]) { hit = o; break; } }
      if (hit >= 0) { if (!run) from = k; side = hit; path.push(hit); run++; } else { if (run >= min) for (let q = 0; q < run; q++) for (const o of [-1, 0, 1]) kill[at(path[q] + o, from + q)] = 1; run = 0; path.length = 0; } } } };
  trace(h, w, (y, x) => y * w + x, 150); trace(w, h, (x, y) => y * w + x, 85);
  for (let i = 0; i < kill.length; i++) if (kill[i]) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = 255;
  g.putImageData(img, 0, 0); return c;
}

let engine: Promise<Worker> | null = null;
function recogniser(): Promise<Worker> {
  const at = (f: string) => new URL(`ocr/${f}`, document.baseURI).href;
  return engine ??= import('tesseract.js').then(t => t.createWorker('eng', 1, { workerPath: at('worker.min.js'), corePath: at('tesseract-core-simd-lstm.wasm.js'), langPath: at('').replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none', errorHandler: () => undefined })).catch(e => { engine = null; throw e; });
}
export async function closeRecogniser() { const e = engine; engine = null; if (e) await (await e.catch(() => null))?.terminate(); }

let way = 0; // How the last page lay: the next one usually lies the same way.
async function recognise(c: HTMLCanvasElement, n: number): Promise<Page> {
  if (blank(c)) return { n, items: [], scanned: true };
  const w = await recogniser(), once = async (img: HTMLCanvasElement) => (await w.recognize(unrule(img), { rotateAuto: true }, { blocks: true, text: false })).data;
  let best = await once(way ? turned(c, way) : c), won = way;
  // A page scanned sideways or upside down gives nonsense with low confidence: try the other ways round.
  if (best.confidence < 55) for (const q of [0, 2, 1, 3]) { if (q === way) continue; const d = await once(turned(c, q)); if (d.confidence > best.confidence) { best = d; won = q; } if (best.confidence > 75) break; }
  if (best.confidence > 75) way = won;
  const items: Item[] = [];
  for (const b of best.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    const base = (x: number) => l.baseline.x1 === l.baseline.x0 ? l.baseline.y0 : l.baseline.y0 + (l.baseline.y1 - l.baseline.y0) * (x - l.baseline.x0) / (l.baseline.x1 - l.baseline.x0), h = Math.max(8, (l.bbox.y1 - l.bbox.y0) * 0.85);
    for (const x of l.words) if (x.confidence > 25 && !/^[|_—=~]+$/.test(x.text)) items.push({ s: x.text.replace(/^[|[\]]+(?=\w)|(?<=\w)[|[\]]+$/g, ''), x: x.bbox.x0, y: base(x.bbox.x0), w: x.bbox.x1 - x.bbox.x0, h });
  }
  return { n, items, scanned: true };
}

/** The words on every page of a PDF or picture. Null when the person stopped it. */
export async function readPages(f: File, say: Say, stopped: () => boolean): Promise<Page[] | null> {
  const pages: Page[] = []; way = 0;
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), useWasm: false, useWorkerFetch: false, wasmUrl: new URL('pdf/', document.baseURI).href, verbosity: 0 });
    try {
      const pdf = await task.promise;
      for (let n = 1; n <= pdf.numPages; n++) {
        if (stopped()) return null;
        const p = await pdf.getPage(n); let page = await itemsOf(p, n);
        if (page.items.reduce((a, i) => a + i.s.trim().length, 0) < 60) {
          const ops = (await p.getOperatorList()).fnArray, pictures = [pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageMaskXObject].some(o => ops.includes(o));
          if (pictures) { say(`Page ${n} of ${pdf.numPages} is a scan. Recognising the text…`, (n - 1) / pdf.numPages); const v1 = p.getViewport({ scale: 1 }), viewport = p.getViewport({ scale: LONG / Math.max(v1.width, v1.height) }), { c } = canvas(viewport.width, viewport.height); await p.render({ canvas: c, viewport, background: '#fff' }).promise; const r = await recognise(c, n); if (r.items.length) page = r; }
        }
        pages.push(page); p.cleanup(); say(`Read ${n} of ${pdf.numPages} pages`, n / pdf.numPages);
      }
    } catch (e) {
      const name = (e as Error)?.name; if (name === 'PasswordException') throw new Unreadable('The file is protected by a password. Save it without one and try again.');
      if (name === 'InvalidPDFException') throw new Unreadable('This file cannot be opened as a PDF.'); throw e;
    } finally { await task.destroy(); }
  } else {
    if (/\.(docx?|odt|rtf|xlsx?)$/i.test(f.name)) throw new Unreadable('Lod reads PDF files and pictures. Save the document as a PDF first.');
    const b = await createImageBitmap(f).catch(() => { throw new Unreadable('This picture cannot be opened. Use PDF, JPG or PNG.'); }), s = LONG / Math.max(b.width, b.height), { c, g } = canvas(b.width * s, b.height * s);
    g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height); b.close(); say('Recognising the text…', 0.3); pages.push(await recognise(c, 1));
  }
  return stopped() ? null : pages;
}

export async function readReport(f: File, say: Say, stopped: () => boolean): Promise<AuditRead | null> {
  const pages = await readPages(f, say, stopped); if (!pages) return null;
  const r = extract(pages); if (r.words < 25) throw new Unreadable('No text could be found in this file.');
  return r;
}
