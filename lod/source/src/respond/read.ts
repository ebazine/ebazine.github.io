// Finds the answers in a returned form. Works on the text alone, so that it can be tested without a browser.
import { entity } from '../ai/word';
import type { Page } from '../audit/lines';
import { BY, FIELDS, fromRows, ON, PROPOSAL, REC, REF, type Key, type Reply } from './form';

/** The rows of all tables in a Word file, as a label and the text beside it. */
export function wordRows(xml: string): [string, string][] {
  const rows: string[][] = [], help: boolean[] = []; let depth = 0, row: string[] | null = null, cell = false, skip = 0, inText = false;
  const put = (s: string) => { if (row && cell && !skip && !help.includes(true)) row[row.length - 1] += s; };
  for (const [, end, tag, attrs, alone, text] of xml.matchAll(/<(\/?)([\w:]+)((?:\s[^>]*?)?)(\/?)>|([^<]+)/g)) {
    if (text !== undefined) { if (inText) put(entity(text)); continue; }
    const open = !end && !alone;
    if (tag === 'w:t') inText = open;
    else if (tag === 'w:tbl') depth += end ? -1 : alone ? 0 : 1;
    else if (tag === 'w:tr' && depth === 1) { if (open) row = []; else if (end && row) { rows.push(row); row = null; } }
    else if (tag === 'w:tc' && depth === 1) { cell = open; if (open) row?.push(''); }
    // Text that was deleted with tracked changes, and the second copy that Word keeps of a drawing.
    else if (/^(w:del|w:moveFrom|mc:Fallback)$/.test(tag)) skip += end ? -1 : alone ? 0 : 1;
    else if (tag === 'w:sdt') { if (open) help.push(false); else if (end) help.pop(); }
    else if (tag === 'w:showingPlcHdr' && !end) { if (help.length && !/w:val="(0|false|off)"/.test(attrs)) help[help.length - 1] = true; }
    else if (tag === 'w:p' && end || tag === 'w:br' && !end) put('\n'); else if (tag === 'w:tab' && alone) put(' ');
  }
  return rows.filter(r => r.length > 1).map(r => [r[0], r.slice(1).join(' ')]);
}

const LABELS = new Set([...FIELDS.map(f => f.label), BY.label, ON.label, REF, PROPOSAL, 'Priority', 'Partner', 'Project', 'Please answer by']);
const isLabel = (s: string) => LABELS.has(s) || /^Recommendation A-\d+$/.test(s);
/** How to find the answers on the page: what is a label, which text shows where the labels begin, and what ends an answer. */
export interface Marks { label: (s: string) => boolean; first: RegExp; stop: (s: string) => boolean }
const REPLY: Marks = { label: isLabel, first: /^Recommendation\b/, stop: s => /^(F-\d+|\d\. )/.test(s) };
/** The same rows from the pages of a PDF, by where the words stand. Needed when a filled form was saved or printed as an ordinary PDF. */
export function pageRows(pages: (Page & { h: number })[], k: Marks = REPLY): [string, string][] {
  const first = pages.flatMap(p => p.items).find(i => k.first.test(i.s.trim())); if (!first) return [];
  const edge = first.x + 118, out: [string, string][] = []; let cur: [string, string] | null = null, at: unknown = null;
  for (const p of pages) {
    const items = p.items.filter(i => i.y > 58 && i.y < p.h - 48).sort((a, b) => a.y - b.y || a.x - b.x), lines: { y: number; items: typeof items }[] = [];
    for (const i of items) { const l = lines.findLast(l => Math.abs(l.y - i.y) < 3); if (l) l.items.push(i); else lines.push({ y: i.y, items: [i] }); }
    const join = (l: typeof items) => { let t = '', end = 0; for (const i of l.sort((a, b) => a.x - b.x)) { t += (t && (i.x - end > 0.12 * i.h) ? ' ' : '') + i.s.trim(); end = i.x + i.w; } return t.replace(/\s+/g, ' ').trim(); };
    const parts = lines.map(l => ({ y: l.y, left: join(l.items.filter(i => i.x < edge)), right: join(l.items.filter(i => i.x >= edge)) })), marks = parts.filter(l => k.label(l.left)), stops = parts.filter(l => k.stop(l.left));
    for (const l of parts) {
      // In a filled-in field the words may stand a little higher than the label beside them.
      const mark = marks.findLast(m => m.y <= l.y + 5), stop = stops.findLast(m => m.y <= l.y); if (stop && (!mark || stop.y > mark.y)) { cur = at = null; continue; }
      if (mark && at !== mark) { at = mark; cur = [mark.left, '']; out.push(cur); }
      if (cur && l.right) cur[1] += (cur[1] ? ' ' : '') + l.right;
    }
  }
  return out;
}

export const fieldOf = (id: string, key: Key) => `${id}/${key}`;
/** A PDF that still has its fields: what is typed there counts, and the page says which recommendation it was about. */
export function fromPdf(pages: (Page & { h: number })[], fields: Record<string, string>): Reply {
  const r = fromRows(pageRows(pages)), own = Object.keys(fields).filter(k => /^A-\d+\/\w+$/.test(k)); if (!own.length) return r;
  const ids = [...new Set(own.map(k => k.split('/')[0]))], rows: [string, string][] = [[REF, fields.ref || r.ref], [BY.label, fields.by ?? ''], [ON.label, fields.on ?? '']];
  for (const id of ids) { rows.push([`${REC} ${id}`, r.answers.find(x => x.id === id)?.rec ?? '']); for (const f of FIELDS) rows.push([f.label, (fields[fieldOf(id, f.key)] ?? '').replace(/\r\n?/g, '\n')]); }
  return fromRows(rows);
}
