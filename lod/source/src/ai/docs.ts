// Reads manuals and guidelines in the browser: PDF, scans and pictures as for audit reports, and Word and plain text files.
import type { Page } from '../audit/lines';
import { documentLines } from '../audit/lines';

/** A page of a PDF, or a section of a Word or text file. "id" is what the AI uses to say where it found something. */
export interface Part { id: string; label: string; text: string }
export interface Doc { name: string; title: string; parts: Part[]; scanned: number }
type Raw = { label: string; text: string }[];

export function fromPages(pages: Page[]): Raw {
  const by = new Map<number, string[]>(); for (const l of documentLines(pages)) by.set(l.page, [...by.get(l.page) ?? [], l.text]);
  return [...by].map(([n, t]) => ({ label: `page ${n}`, text: t.join('\n') }));
}
const entity = (s: string) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()] ?? m);
/** Word files have no fixed pages, so the nearest heading says where a text stands. */
export function fromWord(xml: string): Raw {
  const out: Raw = []; let label = 'the beginning', text: string[] = [], size = 0;
  const close = () => { if (text.length) out.push({ label, text: text.join('\n') }); text = []; size = 0; };
  for (const [p] of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const t = entity([...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?: [^>]*)?\/>/g)].map(m => m[2] ? ' ' : m[1]).join('')).replace(/\s+/g, ' ').trim(); if (!t) continue;
    const heading = t.length < 140 && /<w:pStyle w:val="[^"]*(heading|rubrik|titre|title|berschrift)|<w:outlineLvl /i.test(p);
    if (heading && size > 300 || size > 5000) { close(); }
    if (heading) label = `the section “${t.slice(0, 80)}”`;
    text.push(t); size += t.length;
  }
  close(); return out;
}
export function fromText(s: string): Raw {
  const out: Raw = [], lines = s.split(/\r?\n/); let from = 0, size = 0;
  lines.forEach((l, i) => { size += l.length + 1; if (size > 4000 || i === lines.length - 1) { const text = lines.slice(from, i + 1).join('\n').trim(); if (text) out.push({ label: `line ${from + 1} and on`, text }); from = i + 1; size = 0; } });
  return out;
}
export const titleOf = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim() || name;

export async function readDoc(f: File, say: (t: string, share: number) => void, stopped: () => boolean): Promise<Doc | null> {
  const { readPages, Unreadable } = await import('../audit/open'); let raw: Raw, scanned = 0;
  if (/\.docx$/i.test(f.name)) {
    try { const { default: JSZip } = await import('jszip'), z = await JSZip.loadAsync(await f.arrayBuffer()); raw = fromWord(await z.file('word/document.xml')!.async('string')); } catch { throw new Unreadable('This file cannot be opened as a Word document. Save it as a PDF and try again.'); }
  } else if (/\.(txt|md|csv)$/i.test(f.name) || f.type === 'text/plain') raw = fromText(await f.text());
  else if (/\.(doc|odt|rtf|xlsx?|pptx?)$/i.test(f.name)) throw new Unreadable('Lod reads PDF, Word (.docx), text files and pictures. Save the document as a PDF first.');
  else { const pages = await readPages(f, say, stopped); if (!pages) return null; scanned = pages.filter(p => p.scanned).length; raw = fromPages(pages); }
  if (raw.reduce((n, p) => n + p.text.length, 0) < 60) throw new Unreadable('No text could be found in this file.');
  return { name: f.name, title: titleOf(f.name), scanned, parts: raw.map((p, i) => ({ id: String(i + 1), ...p })) };
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
/** Takes out what must not be sent. It happens before anything leaves the computer. */
export function hide(text: string, words: string[], numbers: boolean): string {
  let t = text; const list = words.map(w => w.trim()).filter(w => w.length > 1).sort((a, b) => b.length - a.length);
  if (list.length) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(literal).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), '[hidden]');
  if (numbers) t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+\w/g, '[e-mail]').replace(/(?<!\w)\+\d[\d ()./-]{6,}\d/g, '[phone]').replace(/(?<![\w.,])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?(?!\w)/g, '[account]').replace(/(?<![\w.,-])\d{9,}(?!\w|[.,]\d)/g, '[number]');
  return t;
}
