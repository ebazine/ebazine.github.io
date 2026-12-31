// Opens a returned form in the browser. Nothing leaves the computer, and the file is not kept.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { Unreadable } from '../audit/open';
import { itemsOf } from '../audit/pdftext';
import { fromRows, type Reply } from './form';
import { fromPdf, wordRows } from './read';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
export { Unreadable };
const NOT = 'No answers to recommendations were found in this file. Is it the response form that you sent?';
export async function readReply(f: File): Promise<Reply> {
  let r: Reply;
  if (/\.docx$/i.test(f.name)) {
    const xml = await (await import('jszip')).default.loadAsync(await f.arrayBuffer()).then(z => z.file('word/document.xml')?.async('string')).catch(() => undefined);
    if (!xml) throw new Unreadable('This Word file is damaged or has a password. Save it again without one.'); r = fromRows(wordRows(xml));
  } else if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) {
    const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()), useWasm: false, useWorkerFetch: false, wasmUrl: new URL('pdf/', document.baseURI).href, verbosity: 0 });
    try {
      const pdf = await task.promise, pages = [], fields: Record<string, string> = {};
      for (let n = 1; n <= pdf.numPages; n++) { const p = await pdf.getPage(n); pages.push({ ...await itemsOf(p, n), h: p.getViewport({ scale: 1 }).height });
        for (const a of await p.getAnnotations()) if (a.fieldName) { const v = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue; fields[a.fieldName] = typeof v === 'string' ? v : ''; } }
      if (pages.reduce((x, p) => x + p.items.length, 0) < 10) throw new Unreadable('This is a scan or a picture, and Lod cannot read handwriting. Ask for the file itself, or type in the answers under Recommendations below.');
      r = fromPdf(pages, fields);
    } catch (e) { const name = (e as Error)?.name; if (name === 'PasswordException') throw new Unreadable('The file is protected by a password. Save it without one and try again.'); if (name === 'InvalidPDFException') throw new Unreadable('This file cannot be opened as a PDF.'); throw e; }
    finally { await task.destroy(); }
  } else throw new Unreadable(/\.(doc|odt|rtf|pages)$/i.test(f.name) ? 'Lod reads Word files that end in .docx, and PDF files. Open the file and save it as one of them.' : 'Choose the response form as a Word file (.docx) or a PDF.');
  if (!r.answers.length) throw new Unreadable(NOT); return r;
}
