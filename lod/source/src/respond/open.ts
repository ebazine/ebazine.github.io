// Opens a returned form in the browser. Nothing leaves the computer, and the file is not kept.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { Unreadable } from '../audit/open';
import { itemsOf } from '../audit/pdftext';
import { fromRows, type Reply } from './form';
import { fromPdf, wordRows } from './read';
import { selfPdf, selfRows, untouched, type SelfReply } from './self';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export { Unreadable };
type Pages = Parameters<typeof fromPdf>[0];
/** The rows of a Word file, or the pages and fields of a PDF. */
type Opened = { rows: [string, string][] } | { pages: Pages; fields: Record<string, string> };
async function open(f: File, form: string, instead: string): Promise<Opened> {
  if (/\.docx$/i.test(f.name)) {
    const xml = await (await import('jszip')).default.loadAsync(await f.arrayBuffer()).then(z => z.file('word/document.xml')?.async('string')).catch(() => undefined);
    if (!xml) throw new Unreadable('This Word file is damaged or has a password. Save it again without one.'); return { rows: wordRows(xml) };
  }
  if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), useWasm: false, useWorkerFetch: false, wasmUrl: new URL('pdf/', document.baseURI).href, verbosity: 0 });
    try {
      const pdf = await task.promise, pages = [], fields: Record<string, string> = {};
      for (let n = 1; n <= pdf.numPages; n++) { const p = await pdf.getPage(n); pages.push({ ...await itemsOf(p, n), h: p.getViewport({ scale: 1 }).height });
        for (const a of await p.getAnnotations()) if (a.fieldName) { const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue; fields[a.fieldName] = typeof v === 'string' ? v : ''; } }
      if (pages.reduce((x, p) => x + p.items.length, 0) < 10) throw new Unreadable(`This is a scan or a picture, and Lod cannot read handwriting. Ask for the file itself${instead}.`);
      return { pages, fields };
    } catch (e) { const name = (e as Error)?.name; if (name === 'PasswordException') throw new Unreadable('The file is protected by a password. Save it without one and try again.'); if (name === 'InvalidPDFException') throw new Unreadable('This file cannot be opened as a PDF.'); throw e; }
    finally { await task.destroy(); }
  }
  throw new Unreadable(/\.(doc|odt|rtf|pages)$/i.test(f.name) ? 'Lod reads Word files that end in .docx, and PDF files. Open the file and save it as one of them.' : `Choose the ${form} as a Word file (.docx) or a PDF.`);
}
export async function readReply(f: File): Promise<Reply> {
  const o = await open(f, 'response form', ', or type in the answers under Recommendations below'), r = 'rows' in o ? fromRows(o.rows) : fromPdf(o.pages, o.fields);
  if (!r.answers.length) throw new Unreadable('No answers to recommendations were found in this file. Is it the response form that you sent?'); return r;
}
export async function readSelf(f: File): Promise<SelfReply> {
  const o = await open(f, 'self-assessment form', ''), r = 'rows' in o ? selfRows(o.rows) : selfPdf(o.pages, o.fields);
  if (!r) throw new Unreadable('This is not a self-assessment form from Lod. The management response form is uploaded under Action plan.');
  if (untouched(r)) throw new Unreadable('No question in the form has been answered. If it was filled in by hand, Lod cannot read it. Ask for a copy filled in on a computer.'); return r;
}
