// Turns loose words on a page into lines, keeping the gaps between columns as tabs.
export interface Item { s: string; x: number; y: number; w: number; h: number }
export interface Page { n: number; items: Item[]; scanned?: boolean }
export interface Line { page: number; text: string; y: number; h: number; items: Item[] }

const tidy = (s: string) => s.replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ').replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/[‘’`´]/g, "'").replace(/[“”]/g, '"').replace(/[‐‑‒]/g, '-');

export function toLines(p: Page): Line[] {
  const items = p.items.map(i => ({ ...i, s: tidy(i.s) })).filter(i => i.s.trim()).sort((a, b) => a.y - b.y || a.x - b.x), rows: Item[][] = [];
  for (const i of items) { const r = rows.findLast(r => Math.abs(r[0].y - i.y) < 0.45 * Math.max(r[0].h, i.h)); if (r) r.push(i); else rows.push([i]); }
  return rows.map(r => {
    r.sort((a, b) => a.x - b.x); const h = [...r].sort((a, b) => b.s.length - a.s.length)[0].h; let text = '', end = r[0].x;
    for (const i of r) { const gap = i.x - end; text += !text ? '' : gap > 1.5 * h ? '\t' : gap > 0.12 * h || /\s$/.test(text) || /^\s/.test(i.s) ? ' ' : ''; text += i.s.trim(); end = i.x + i.w; }
    return { page: p.n, text: text.replace(/ {2,}/g, ' ').trim(), y: r[0].y, h, items: r };
  }).filter(l => l.text);
}

/** All lines of a document, without running headers, footers and page numbers. */
export function documentLines(pages: Page[]): Line[] {
  const all = pages.map(toLines), key = (t: string) => t.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' '), seen = new Map<string, number>();
  const edge = (l: Line[]) => new Set([...l.slice(0, 3), ...l.slice(-3)]);
  for (const l of all) for (const k of new Set([...edge(l)].map(x => key(x.text)))) seen.set(k, (seen.get(k) ?? 0) + 1);
  // The first copy is kept: a running header often names the partner, the firm or the year.
  const kept = new Set<string>();
  return all.flatMap(l => { const e = edge(l); return l.filter(x => { if (!e.has(x)) return true; const k = key(x.text); if (/^(page )?#( (of|\/) #)?$|^\| ?page|^[-–] ?# ?[-–]$/.test(k)) return false; if ((seen.get(k) ?? 0) < Math.max(3, pages.length * 0.4)) return true; if (kept.has(k)) return false; kept.add(k); return true; }); });
}
