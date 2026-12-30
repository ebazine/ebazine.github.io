// Opens scans (PDF or pictures) in the browser and reads each page. Nothing leaves the computer and nothing is stored.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { fieldName } from './names';
import { readPage, straighten, type PageRead } from './read';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const LONG = 2200, VIEW = 2;

export interface Scan { from: string; image: string; page?: PageRead; why?: string; /** Values typed into the PDF itself. */ ticked: Set<string>; typed: Record<string, string> }
const WHY = { corners: 'The four corner marks are not all visible.', code: 'The code at the top cannot be read. Scan it again, a little sharper.', outdated: 'This page was printed from another version of Lod, and its questions have changed since. Print it again, or enter it by hand.' };

function canvas(w: number, h: number) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
function picture(data: Uint8ClampedArray, w: number, h: number) { const c = canvas(w, h); c.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0); return c.toDataURL('image/jpeg', 0.62); }

function read(c: HTMLCanvasElement, from: string, fields: Record<string, string>): Scan {
  const { width: w, height: h } = c, rgba = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data, grey = new Uint8Array(w * h);
  for (let i = 0, k = 0; k < grey.length; i += 4, k++) grey[k] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  const r = readPage({ data: grey, w, h }), ticked = new Set<string>(), typed: Record<string, string> = {};
  if (!r.ok) { const s = 500 / Math.max(w, h), small = canvas(w * s, h * s); small.getContext('2d')!.drawImage(c, 0, 0, small.width, small.height); return { from, image: small.toDataURL('image/jpeg', 0.6), why: WHY[r.why], ticked, typed }; }
  for (const g of r.page.groups) for (const o of g.group.options) if (fields[fieldName(g.group.id, o.value)] === 'Yes') ticked.add(`${g.group.id}=${o.value}`);
  for (const t of r.page.layout.writes) { const v = fields[fieldName(t.id)]?.trim(); if (v) typed[t.id] = v; }
  const flat = straighten(rgba, w, h, r.page.warp, VIEW);
  return { from, image: picture(flat.data, flat.w, flat.h), page: r.page, ticked, typed };
}

/** Hands over each page as soon as it is read. */
export async function readFiles(files: File[], onPage: (s: Scan, done: number, total: number) => void, stopped: () => boolean): Promise<void> {
  let done = 0, total = files.length; const breathe = () => new Promise(r => setTimeout(r));
  const fail = (from: string, why: string) => onPage({ from, image: '', why, ticked: new Set(), typed: {} }, ++done, total);
  for (const f of files) {
    if (stopped()) return;
    if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
      const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), useWasm: false, useWorkerFetch: false, wasmUrl: new URL('pdf/', document.baseURI).href, verbosity: 0 });
      try {
        const pdf = await task.promise; total += pdf.numPages - 1;
        for (let n = 1; n <= pdf.numPages; n++) {
          if (stopped()) return;
          const from = `${f.name}, page ${n}`;
          try {
            const p = await pdf.getPage(n), v1 = p.getViewport({ scale: 1 }), viewport = p.getViewport({ scale: LONG / Math.max(v1.width, v1.height) }), c = canvas(viewport.width, viewport.height);
            await p.render({ canvas: c, viewport, background: '#fff' }).promise;
            const fields: Record<string, string> = {};
            for (const a of await p.getAnnotations()) if (a.fieldName && typeof a.fieldValue === 'string') fields[a.fieldName] = a.fieldValue;
            onPage(read(c, from, fields), ++done, total); p.cleanup();
          } catch { fail(from, 'This page is damaged and cannot be opened.'); }
          await breathe();
        }
      } catch (e) { fail(f.name, (e as Error)?.name === 'PasswordException' ? 'The file is protected by a password. Save it without one and try again.' : 'This file cannot be opened as a PDF.'); }
      finally { await task.destroy(); }
    } else {
      try {
        const b = await createImageBitmap(f), s = Math.min(1.6, LONG / Math.max(b.width, b.height)), c = canvas(b.width * s, b.height * s), g = c.getContext('2d', { willReadFrequently: true })!;
        g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close(); onPage(read(c, f.name, {}), ++done, total);
      } catch { fail(f.name, 'This picture cannot be opened. Use JPG, PNG or PDF. On an iPhone, HEIC pictures must be changed to JPG first.'); }
      await breathe();
    }
  }
}
