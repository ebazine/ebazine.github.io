import type { PDFPageProxy } from 'pdfjs-dist';
import type { Page } from './lines';

/** The words of a PDF page with their places, measured from the top left. */
export async function itemsOf(p: PDFPageProxy, n: number): Promise<Page> {
  const v = p.getViewport({ scale: 1 }), t = v.transform, c = await p.getTextContent(), items = [];
  for (const i of c.items) if ('str' in i && i.str.trim()) { const m = i.transform, x = t[0] * m[4] + t[2] * m[5] + t[4], y = t[1] * m[4] + t[3] * m[5] + t[5], h = Math.hypot(m[2], m[3]) || i.height || 10; items.push({ s: i.str, x, y, w: i.width, h }); }
  return { n, items };
}
