// Reads manuals and guidelines in the browser: PDF, scans and pictures as for audit reports, and Word and plain text files.
import { documentLines, toLines, type Line, type Page } from '../audit/lines';
import { fromWord } from './word';

/** A page of a PDF, or a section of a Word or text file. "id" is what the AI uses to say where it found something. */
export interface Part { id: string; page?: number; section?: string; /** The number of the first row, in a spreadsheet. */ row?: number; text: string }
export interface Doc { name: string; title: string; parts: Part[]; scanned: number }
type Raw = Omit<Part, 'id'>[];
export const labelOf = (p: Omit<Part, 'id'>) => p.page ? `page ${p.page}` : p.row ? `sheet “${p.section}”, from row ${p.row}` : p.section ? `section “${p.section}”` : 'the beginning';

/** An empty line goes between paragraphs: where the space between two lines is larger than usual on the page. */
export function fromPages(pages: Page[]): Raw {
  const by = new Map<number, Line[]>(); for (const l of documentLines(pages)) by.set(l.page, [...by.get(l.page) ?? [], l]);
  return [...by].map(([page, ls]) => { const gaps = ls.slice(1).map((l, i) => l.y - ls[i].y).filter(g => g > 0).sort((a, b) => a - b), usual = gaps[Math.floor(gaps.length / 4)] ?? 0;
    return { page, text: ls.map((l, i) => (i && l.y - ls[i - 1].y > usual * 1.3 ? '\n' : '') + l.text).join('\n') }; });
}
/** The largest words on the first page are usually the title. The person can correct it. */
export function headline(pages: Page[]): string {
  const p = pages[0]; if (!p || p.scanned) return ''; const ls = toLines(p), hs = ls.map(l => l.h).sort((a, b) => a - b), top = hs.at(-1) ?? 0; if (top < 1.25 * (hs[Math.floor(hs.length / 2)] ?? 0) && ls.length > 3) return '';
  const first = ls.findIndex(l => l.h > top * 0.95), run: string[] = []; for (const l of ls.slice(first)) { if (l.h <= top * 0.95) break; run.push(l.text); }
  const t = run.join(' ').replace(/\s+/g, ' ').trim(); return t.length > 5 && t.length <= 120 && /\p{L}{3}/u.test(t) ? t : '';
}
export function fromText(s: string): Raw {
  const out: Raw = [], lines = s.split(/\r?\n/); let from = 0, size = 0;
  lines.forEach((l, i) => { size += l.length + 1; if (size > 4000 && !l.trim() || size > 9000 || i === lines.length - 1) { const text = lines.slice(from, i + 1).join('\n').trim(); if (text) out.push({ text }); from = i + 1; size = 0; } });
  return out;
}
const cell = (x: string | number | null) => x === null ? '' : typeof x === 'number' ? Math.abs(x) >= 10_000 || !Number.isInteger(x) ? x.toLocaleString('en-GB', { maximumFractionDigits: 2 }) : String(x) : x.replace(/\s+/g, ' ').trim();
/** A spreadsheet as text: one line for each row, so that a quote leads back to its row. Long numbers get commas, or they would be hidden as account numbers. */
export function fromSheets(sheets: { name: string; rows: (string | number | null)[][] }[]): Raw {
  const out: Raw = [];
  for (const s of sheets) { let from = 0, size = 0; const lines = s.rows.map(r => { const t = r.map(cell); while (t.length && !t.at(-1)) t.pop(); return t.join(' | '); }); while (lines.length && !lines.at(-1)) lines.pop();
    lines.forEach((l, i) => { size += l.length + 1; if (size > 6000 || i === lines.length - 1) { const text = lines.slice(from, i + 1).join('\n'); if (text.trim()) out.push({ section: s.name, row: from + 1, text }); from = i + 1; size = 0; } }); }
  return out;
}
export const titleOf = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_]+/g, ' ').trim() || name;

export async function readDoc(f: File, say: (t: string, share: number) => void, stopped: () => boolean): Promise<Doc | null> {
  const { readPages, Unreadable } = await import('../audit/open'); let raw: Raw, scanned = 0, title = '';
  if (/\.docx$/i.test(f.name)) {
    try { const { default: JSZip } = await import('jszip'), z = await JSZip.loadAsync(await f.arrayBuffer()); const part = async (n: string) => await z.file(`word/${n}.xml`)?.async('string') ?? ''; const w = fromWord(await z.file('word/document.xml')!.async('string'), await part('numbering'), await part('styles')); raw = w.parts; title = w.title; } catch { throw new Unreadable('This file cannot be opened as a Word document. Save it as a PDF and try again.'); }
  } else if (/\.(xlsx|xlsm|csv|tsv)$/i.test(f.name)) { const { openLedger } = await import('../spot/ledger'); try { raw = fromSheets(await openLedger(titleOf(f.name), await f.arrayBuffer())); } catch { throw new Unreadable('This file cannot be opened as a spreadsheet. Save it as .xlsx without a password and try again.'); }
  } else if (/\.(txt|md)$/i.test(f.name) || f.type === 'text/plain') raw = fromText(await f.text());
  else if (/\.(doc|odt|rtf|xls|pptx?)$/i.test(f.name)) throw new Unreadable('Lod reads PDF, Word (.docx), Excel (.xlsx), text files and pictures. Save the document as a PDF first.');
  else { const pages = await readPages(f, say, stopped); if (!pages) return null; scanned = pages.filter(p => p.scanned).length; raw = fromPages(pages); title = headline(pages); }
  if (raw.reduce((n, p) => n + p.text.length, 0) < 60) throw new Unreadable('No text could be found in this file.');
  return { name: f.name, title: title || titleOf(f.name), scanned, parts: raw.map((p, i) => ({ id: String(i + 1), ...p })) };
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
/** Takes out what must not be sent. It happens before anything leaves the computer. */
export function hide(text: string, words: string[], numbers: boolean): string {
  let t = text; const list = words.map(w => w.trim()).filter(w => w.length > 1).sort((a, b) => b.length - a.length);
  if (list.length) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])(${list.map(literal).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), '[hidden]');
  if (numbers) t = t.replace(/[\w.+-]+@[\w-]+\.[\w.-]+\w/g, '[e-mail]').replace(/(?<!\w)\+\d[\d ()./-]{6,}\d/g, '[phone]').replace(/(?<![\w.,])[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?(?!\w)/g, '[account]').replace(/(?<![\w.,-])\d{9,}(?!\w|[.,]\d)/g, '[number]');
  return t;
}
