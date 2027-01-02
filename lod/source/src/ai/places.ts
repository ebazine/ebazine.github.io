// Finds a quote in the documents again and says where it stands: paragraph and page. All of it is worked out from the document, never taken from the AI.
import type { Doc } from './docs';

/** Letters and digits only, with the place of each in the original text. */
function plain(s: string): { t: string; at: number[] } {
  let t = ''; const at: number[] = [], one = (ch: string, i: number) => { const p = ch.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); for (let k = 0; k < p.length; k++) at.push(i); t += p; };
  for (let i = 0; i < s.length;) { const ch = String.fromCodePoint(s.codePointAt(i)!); one(ch, i); i += ch.length; }
  return { t, at };
}

interface Mark { line: number; kind: 'multi' | 'single' | 'named'; no: number[]; name: string; short: boolean }
const MONEY = /^(USD|EUR|SEK|RWF|GBP|KES|UGX|TZS|CHF|NOK|DKK|US|M|K)\b/;
/** Reads a paragraph number at the start of a line. Table of contents lines do not count, and neither does an amount or a date. */
function markOf(text: string, line: number): Mark | null {
  const s = text.trim(), short = s.length < 90 && !/[.;,]$/.test(s); if (/(\.{3,}|…|\t| {2,}|_{2,})\s*\d{1,4}$/.test(s)) return null;
  let m = /^((?:[Aa]rticle|ARTICLE|[Ss]ection|SECTION|[Cc]lause|[Cc]hapter|CHAPTER|[Aa]nnexe?|ANNEXE?|[Aa]ppendix|APPENDIX|[Cc]hapitre|CHAPITRE)\s+(?:\d{1,3}(?:\.\d{1,3})*|[IVXLC]+|[A-Z]))(?=\s*$|\s*[.:–—-]|\s+\p{Lu})/u.exec(s);
  if (m) return { line, kind: 'named', no: [], name: m[1].replace(/^./, c => c.toUpperCase()), short };
  m = /^(\d{1,2}(?:\.\d{1,3}){1,4})[.)]?\s+(["“(]?\p{Lu}.*)$/u.exec(s); if (m && !MONEY.test(m[2])) return { line, kind: 'multi', no: m[1].split('.').map(Number), name: m[1], short };
  m = /^(\d{1,2})[.)]\s+(["“(]?\p{Lu}.*)$/u.exec(s); return m && !MONEY.test(m[2]) ? { line, kind: 'single', no: [Number(m[1])], name: m[1], short } : null;
}
const after = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0); return false; };
/** The number of the paragraph that each marked line begins. */
export function clauses(lines: string[]): Map<number, string> {
  const marks = lines.map(markOf).filter(m => m !== null), many = marks.some(m => m.kind !== 'single'), out = new Map<number, string>(); let cur: number[] = [], base = '', annex = '', item = 0;
  marks.forEach((m, i) => {
    if (m.kind === 'named') { if (/^ann|^app/i.test(m.name)) { annex = m.name; cur = []; } else if (/^\D+(\d+)$/.test(m.name)) cur = [Number(/\d+$/.exec(m.name)![0])]; base = m.name; item = 0; }
    else if (m.kind === 'multi') { const next = !cur.length || m.no[0] === 1 && m.no.slice(1).every(n => n <= 1) || after(m.no, cur) && m.no[0] <= cur[0] + 1; if (!next) return; cur = m.no; base = annex ? `${annex}, ${m.name}` : m.name; item = 0; }
    else {
      // In a document with numbers such as 2.1, a plain "2." opens a section only if it is the last one before 2.1.
      const n = m.no[0], next = marks.findIndex((x, k) => k > i && x.kind === 'multi'), later = next < 0 || marks.slice(i + 1, next).some(x => x.kind === 'single' && x.no[0] === n) ? undefined : marks[next], follows = n === (cur[0] ?? 0) + 1;
      const section = many ? follows && !!later && later.no[0] === n : follows && (item !== n - 1 || m.short) || !cur.length && !base;
      if (section) { cur = [n]; base = annex ? `${annex}, ${n}` : String(n); item = 0; } else { item = n; if (base) { out.set(m.line, `${base}, item ${n}`); return; } base = ''; return; }
    }
    out.set(m.line, base);
  });
  return out;
}

export interface Source { doc: string; label: string; text: string }
/** Looks up quotes. What is not in the documents word for word does not count. The text comes back as the document writes it. */
export function finder(docs: Doc[], titles = docs.map(d => d.title)) {
  const pages = docs.flatMap((d, doc) => {
    const lines = d.parts.flatMap((p, part) => p.text.split('\n').map(text => ({ text, part }))), marks = clauses(lines.map(l => l.text)); let clause = '', since = 0, count = 0, scope = '', gap = true, n = 0;
    const where: string[][] = d.parts.map(() => []);
    lines.forEach((l, i) => {
      const p = d.parts[l.part]; if (p.row) { where[l.part].push(`row ${p.row + where[l.part].length}, sheet “${p.section}”`); return; }
      const s = p.page ? `page ${p.page}` : p.section ?? ''; if (s !== scope || i && lines[i - 1].part !== l.part) gap = true; if (s !== scope) { scope = s; count = 0; }
      if (!l.text.trim()) gap = true; else if (gap || marks.has(i)) { count++; gap = false; }
      const m = marks.get(i); if (m) { clause = m; since = l.part; } n = Math.max(count, 1);
      // A number from many pages back probably does not cover this text any more.
      const known = clause && l.part - since < 8;
      const spot = /^\p{L}{3}/u.test(clause) ? clause : `paragraph ${clause}`; // "Article 5" says what it is by itself.
      where[l.part].push(p.page ? known ? `${spot}, page ${p.page}` : `paragraph ${n} on page ${p.page}` : `${known ? spot : `paragraph ${n}${p.section ? ` under “${p.section}”` : ''}`} (the file has no page numbers)`);
    });
    return d.parts.map((p, i) => ({ doc, id: `${doc + 1}.${p.id}`, text: p.text, where: where[i], ...plain(p.text) }));
  });
  type Page = typeof pages[number];
  const place = (p: Page, i: number) => p.where[p.text.slice(0, p.at[i]).split('\n').length - 1];
  const words = (p: Page, a: number, b: number) => { const from = p.at[a], to = p.at[b - 1] + 1; return (/(?<=^|\s)[(“"]$/.exec(p.text.slice(0, from))?.[0] ?? '') + p.text.slice(from, to) + (/^(?:[%)\].!?’”"']+)(?=\s|$)/.exec(p.text.slice(to))?.[0] ?? ''); };
  return (page: string, quote: string): Source | null => {
    const bits = quote.split(/\s*(?:\[?…\]?|\[?\.{3,}\]?)\s*/).map(b => plain(b).t).filter(Boolean); if (bits.join('').length < 10) return null;
    const at = (t: string) => { let from = 0; const out: number[] = []; for (const b of bits) { const i = t.indexOf(b, from); if (i < 0) return null; out.push(i); from = i + b.length; } return out; };
    const said = pages.findIndex(p => p.id === page.trim()), order = said < 0 ? pages.map((_, i) => i) : [said, ...pages.map((_, i) => i).filter(i => i !== said)], tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
    for (const i of order) { const p = pages[i], hit = at(p.t); if (hit) return { doc: titles[p.doc], label: place(p, hit[0]), text: tidy(hit.map((a, k) => words(p, a, a + bits[k].length)).join(' … ')) }; }
    // A sentence may run over to the next page.
    for (const i of order) { const p = pages[i], q = pages[i + 1]; if (q?.doc !== p.doc) continue; const hit = at(p.t + q.t); if (!hit) continue; const cut = p.t.length;
      const text = hit.map((a, k) => { const b = a + bits[k].length; return [a < cut && words(p, a, Math.min(b, cut)), b > cut && words(q, Math.max(a, cut) - cut, b - cut)].filter(Boolean).join(' '); }).join(' … ');
      return { doc: titles[p.doc], label: hit[0] < cut ? place(p, hit[0]) : place(q, hit[0] - cut), text: tidy(text) }; }
    return null;
  };
}
